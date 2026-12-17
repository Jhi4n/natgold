-- Apply LAST, after panel-equipo.sql. Upgrade this shop to the operational panel.
-- Existing owner accounts become Administrador. All commercial history is kept.
begin;

update public.panel_members set role='admin' where role='owner';
insert into public.panel_modules(key,enabled) values ('daily_operation',true) on conflict do nothing;

create or replace function public.panel_can(p_module text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case public.panel_role()
    when 'superadmin' then p_module is not null and p_module<>'my_barber_activity'
    when 'admin' then p_module in ('daily_operation','visit_registration','advanced_sales',
      'basic_customer_history','barber_management','commission_management','configuration',
      'golden_customer_campaign','my_checkout_activity','staff_checkout')
    when 'barber' then p_module is not distinct from 'my_barber_activity'
    when 'reception' then p_module='my_checkout_activity' or
      (p_module in ('visit_registration','basic_customer_history','golden_customer_campaign','staff_checkout')
       and exists(select from public.panel_modules where key=p_module and enabled))
    else false end;
$$;
create or replace function public.is_mvp_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role() in ('superadmin','admin'),false);
$$;
create or replace function public.is_mvp_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role() in ('superadmin','admin','reception'),false);
$$;

create or replace function public.require_operational_gold_campaign()
returns void language plpgsql security definer set search_path = '' as $$
declare campaign public.gold_campaign%rowtype;
begin
  perform public.require_panel_module(array['golden_customer_campaign']);
  select * into campaign from public.gold_campaign where id=1 for update;
  if campaign.approved_at is null or campaign.ended_at is not null
    or (select valid_visits from public.gold_campaign_progress(campaign.target))>=campaign.target then
    raise exception 'Campaign is not accepting entries' using errcode='22023';
  end if;
end;
$$;
revoke all on function public.require_operational_gold_campaign() from public,anon,authenticated;

-- Retain old endpoints for historical data and developer support, but stop
-- creating new services without a barber/commission through the retired form.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.record_basic_visit(uuid,integer,numeric,text,text,text,uuid,text,text,boolean)'::regprocedure);
  if strpos(definition,'perform public.require_panel_superadmin();')=0 then
    execute regexp_replace(definition,'\mbegin\M','begin' || chr(10) || '  perform public.require_panel_superadmin();','i');
  end if;
  definition:=pg_get_functiondef('public.save_panel_team_member(text,text,uuid)'::regprocedure);
  definition:=replace(definition,'''admin'',''barber'',''reception'',''superadmin'',''owner'',''none''',
    '''admin'',''barber'',''reception'',''superadmin'',''none''');
  execute definition;
  -- Preserve the any-channel campaign rule when using the shared checkout.
  definition:=pg_get_functiondef('public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean)'::regprocedure);
  definition:=replace(definition,'p_channel is distinct from ''web'' or p_client_id is null','p_client_id is null or p_amount<=0');
  definition:=replace(definition,'Gold campaign requires a web visit with a customer','Gold campaign requires an identified paid visit');
  execute definition;
  definition:=pg_get_functiondef('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)'::regprocedure);
  if strpos(definition,'perform public.require_operational_gold_campaign();')=0 then
    definition:=replace(definition,'insert into public.mvp_orders (id,request,registered_by) values (p_id,payload,auth.uid());',
      'if p_gold_eligible then perform public.require_operational_gold_campaign(); end if;' || chr(10) ||
      '  insert into public.mvp_orders (id,request,registered_by) values (p_id,payload,auth.uid());');
  end if;
  definition:=replace(definition,'p_client_id,line.promotion_id,gold);','p_client_id,line.promotion_id,gold and line.amount>0);');
  if strpos(definition,'if line.amount>0 then gold := false; end if;')=0 then
    definition:=replace(definition,'gold := false;','if line.amount>0 then gold := false; end if;');
  end if;
  execute definition;
end;
$migration$;

-- The history uses order IDs; checkout service lines have their own IDs.
-- Resolve either ID so staff can validate the same real visit from its history.
create or replace function public.confirm_basic_gold_visit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare sale public.mvp_sales%rowtype; campaign public.gold_campaign%rowtype;
begin
  perform public.require_panel_module(array['staff_checkout']);
  perform public.require_panel_module(array['golden_customer_campaign']);
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select s.* into sale from public.mvp_sales s where (s.id=p_id or s.order_id=p_id) and s.voided_at is null
    order by s.gold_eligible desc,(s.amount>0) desc,s.line_number,s.id limit 1 for update;
  if not found or sale.client_id is null or sale.amount<=0 then
    raise exception 'An identified paid visit is required' using errcode='22023',detail='GOLD_VISIT_NOT_ELIGIBLE';
  end if;
  select * into campaign from public.gold_campaign where id=1 for update;
  if exists(select from public.gold_campaign_entries where sale_id=sale.id and cycle_id=campaign.cycle_id) then return; end if;
  if exists(select from public.gold_campaign_entries where sale_id=sale.id) then
    raise exception 'Visit already belongs to a previous campaign' using errcode='22023',detail='GOLD_VISIT_PREVIOUS_CAMPAIGN';
  end if;
  if campaign.approved_at is null then
    raise exception 'Campaign is not published' using errcode='22023',detail='GOLD_CAMPAIGN_NOT_PUBLISHED';
  end if;
  if campaign.ended_at is not null then
    raise exception 'Campaign is closed' using errcode='22023',detail='GOLD_CAMPAIGN_CLOSED';
  end if;
  if sale.created_at<campaign.approved_at then
    raise exception 'Visit predates campaign publication' using errcode='22023',detail='GOLD_VISIT_BEFORE_CAMPAIGN';
  end if;
  if exists(select from public.gold_campaign_entries e join public.mvp_sales s on s.id=e.sale_id
    where e.cycle_id=campaign.cycle_id and e.client_id=sale.client_id and s.voided_at is null) then
    raise exception 'Customer already participates' using errcode='22023',detail='GOLD_CUSTOMER_ALREADY_PARTICIPATING';
  end if;
  if (select valid_visits from public.gold_campaign_progress(campaign.target))>=campaign.target then
    raise exception 'Campaign goal reached' using errcode='22023',detail='GOLD_CAMPAIGN_GOAL_REACHED';
  end if;
  update public.mvp_sales set gold_eligible=true where id=sale.id;
end;
$$;

create or replace function public.get_daily_operation(p_day date default (now() at time zone 'America/Guayaquil')::date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  day_start timestamptz:=p_day::timestamp at time zone 'America/Guayaquil';
  day_end timestamptz:=(p_day+1)::timestamp at time zone 'America/Guayaquil';
begin
  if public.panel_role() is null or public.panel_role() not in ('admin','superadmin') then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_day is null or not isfinite(p_day) or p_day>(now() at time zone 'America/Guayaquil')::date then
    raise exception 'Invalid operation date' using errcode='22023';
  end if;
  return (with sales as materialized (
    select s.*,coalesce(s.order_id,s.id) as checkout_id from public.mvp_sales s
    where s.voided_at is null and s.created_at>=day_start and s.created_at<day_end
  ), pending as (
    select coalesce(sum(s.commission_amount),0) as amount from public.mvp_sales s
    where s.voided_at is null and s.commission_amount>0
      and not exists(select from public.mvp_settlement_lines l where l.sale_id=s.id)
  ), team_payments as (
    select coalesce(sum(p.amount),0) as amount from public.mvp_settlements p where p.paid_at>=day_start and p.paid_at<day_end
  ), barbers as (
    select s.barber_id as id,coalesce(max(s.barber_name),'Sin barbero registrado') as name,
      count(*) as services,coalesce(sum(s.amount),0) as revenue,coalesce(sum(s.commission_amount),0) as commissions
    from sales s group by s.barber_id
  ), methods as (
    select payment_method,count(distinct checkout_id) as visits,sum(amount) as amount from sales group by payment_method
  ), recent as (
    select s.checkout_id as id,min(s.created_at) as created_at,coalesce(max(c.name),max(c.phone)) as client_name,
      string_agg(s.service_name,', ' order by s.line_number,s.id) as services,
      s.payment_method,sum(s.amount) as amount
    from sales s left join public.mvp_clients c on c.id=s.client_id
    group by s.checkout_id,s.payment_method order by created_at desc,s.checkout_id limit 5
  ) select jsonb_build_object('day',p_day,'revenue',coalesce(sum(s.amount),0),
    'commissions',coalesce(sum(s.commission_amount),0),
    'after_commissions',coalesce(sum(s.amount),0)-coalesce(sum(s.commission_amount),0),
    'services',count(*),'visits',count(distinct s.checkout_id),'identified_clients',count(distinct s.client_id),
    'unassigned_services',count(*) filter(where s.barber_id is null),
    'paid_to_team',(select amount from team_payments),'pending_commissions',(select amount from pending),
    'by_barber',(select coalesce(jsonb_agg(to_jsonb(b) order by b.revenue desc,b.name),'[]') from barbers b),
    'by_payment',(select coalesce(jsonb_agg(to_jsonb(m) order by m.amount desc,m.payment_method),'[]') from methods m),
    'recent_orders',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id),'[]') from recent r)
  ) from sales s);
end;
$$;
revoke all on function public.get_daily_operation(date) from public,anon,authenticated;
grant execute on function public.get_daily_operation(date) to authenticated;
notify pgrst,'reload schema';
commit;
