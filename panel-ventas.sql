-- Apply LAST, after panel-administracion.sql. Additive and safe to reapply.
begin;

insert into public.panel_modules(key,enabled) values ('extended_sales_analysis',false) on conflict do nothing;
-- Preserve every existing permission; only this new entitlement is configurable.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.panel_can(text)'::regprocedure);
  if strpos(definition,'extended_sales_analysis')=0 then
    definition:=replace(definition,'when ''admin'' then p_module in',
      'when ''admin'' then (p_module=''extended_sales_analysis'' and exists(select from public.panel_modules where key=p_module and enabled)) or p_module in');
    execute definition;
  end if;
end;
$migration$;

alter table public.mvp_services add column if not exists item_kind text not null default 'service' check(item_kind in ('service','product'));
alter table public.mvp_services add column if not exists product_commission_percent numeric(5,2) not null default 0 check(product_commission_percent between 0 and 100);
alter table public.mvp_services drop constraint if exists mvp_services_duration_minutes_check;
alter table public.mvp_services add constraint mvp_services_duration_minutes_check check(duration_minutes>=0 and (item_kind='product' or duration_minutes>0));
alter table public.mvp_sales add column if not exists item_kind text not null default 'service' check(item_kind in ('service','product'));
alter table public.mvp_sales add column if not exists time_recorded boolean not null default true;
-- NULL means the historical checkout did not record tips; it does not mean zero.
alter table public.mvp_orders add column if not exists tip numeric(12,2) check(tip between 0 and 9999999999.99);
-- Reception can read service metadata, but not the new commission rule.
revoke select on public.mvp_services from public,anon,authenticated;
revoke select(product_commission_percent) on public.mvp_services from public,anon,authenticated;
grant select(id,slug,name,duration_minutes,active,price,item_kind) on public.mvp_services to authenticated;

create or replace function public.require_sales_period(p_from date,p_to date)
returns void language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_panel_module(array['advanced_sales']);
  perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_to>(now() at time zone 'America/Guayaquil')::date then
    raise exception 'Choose a valid sales date' using errcode='22023';
  end if;
  if p_from<>p_to and not public.panel_can('extended_sales_analysis') then
    raise exception 'Daily sales access only' using errcode='42501',detail='SALES_DAILY_ONLY';
  end if;
end;
$$;

create or replace function public.save_mvp_catalog_item(
  p_id integer,p_slug text,p_name text,p_duration integer,p_active boolean,p_price numeric,
  p_kind text,p_product_commission numeric
) returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; item_id integer;
begin
  perform public.require_panel_module(array['configuration']);
  perform public.require_mvp_owner();
  if p_kind is null or p_kind not in ('service','product') or p_product_commission is null
    or not p_product_commission between 0 and 100 or p_product_commission<>round(p_product_commission,2)
    or (p_kind='service' and (p_duration is null or p_duration not between 1 and 600)) then
    raise exception 'Invalid catalog item' using errcode='22023';
  end if;
  if p_id is not null then
    perform 1 from public.mvp_services where id=p_id for update;
    if exists(select from public.mvp_sales s join public.mvp_services c on c.id=s.service_id
      where s.service_id=p_id and c.item_kind<>p_kind) then
      raise exception 'Create a new item to change its type after a sale' using errcode='22023';
    end if;
  end if;
  saved:=public.save_mvp_catalog_service(p_id,p_slug,p_name,case when p_kind='product' then 1 else p_duration end,p_active,p_price);
  item_id:=(saved->>'id')::integer;
  update public.mvp_services set item_kind=p_kind,product_commission_percent=case when p_kind='product' then p_product_commission else 0 end,
    duration_minutes=case when p_kind='product' then 0 else p_duration end where id=item_id;
  return (select to_jsonb(s) from public.mvp_services s where s.id=item_id);
end;
$$;

-- Keep the existing checkout's prices, permissions, campaign rules and retries.
-- Product commissions are snapshots too; they join the same payout ledger.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)'::regprocedure);
  if strpos(definition,'item_kind')=0 then
    definition:=replace(definition,'p_client_id,line.promotion_id,gold and line.amount>0);',
      'p_client_id,line.promotion_id,gold and line.amount>0 and (select item_kind=''service'' from public.mvp_services where id=line.service_id));');
    definition:=replace(definition,'if line.amount>0 then gold := false; end if;',
      'if line.amount>0 and (select item_kind=''service'' from public.mvp_services where id=line.service_id) then gold := false; end if;');
    definition:=replace(definition,'list_price = subtotal, discount_amount = subtotal - line.amount',
      'item_kind = c.item_kind, commission_percent = case when c.item_kind=''product'' then c.product_commission_percent else s.commission_percent end,
       commission_amount = case when c.item_kind=''product'' then round(s.amount*c.product_commission_percent/100,2) else s.commission_amount end,
       list_price = subtotal, discount_amount = subtotal - line.amount from public.mvp_services c');
    definition:=replace(definition,'where s.id = line_id;', 'where s.id = line_id and c.id=line.service_id;');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.mvp_order_summary(uuid,boolean)'::regprocedure);
  if strpos(definition,'''time_recorded''')=0 then
    definition:=replace(definition,'''lines'', (select', '''time_recorded'', (select bool_and(s.time_recorded) from lines s), ''lines'', (select');
    execute definition;
  end if;
  if strpos(definition,'''tip''')=0 then
    definition:=replace(definition,'''amount'', (select sum(s.amount) from lines s),',
      '''tip'', (select o.tip from public.mvp_orders o where o.id=p_id),
       ''amount'', (select sum(s.amount) from lines s),');
    execute definition;
  end if;
  -- Mask the product commission rule for reception, like barber commissions.
  definition:=pg_get_functiondef('public.get_mvp_checkout_catalog()'::regprocedure);
  if strpos(definition,'product_commission_percent')=0 then
    definition:=replace(definition,'jsonb_agg(s order by s.active desc, s.id)',
      'jsonb_agg((to_jsonb(s)-''product_commission_percent'') || jsonb_build_object(''product_commission_percent'',case when owner_access then s.product_commission_percent end) order by s.active desc,s.id)');
    execute definition;
  end if;
  -- Legacy exports cannot be used to bypass the daily package restriction.
  definition:=pg_get_functiondef('public.get_mvp_orders(date,date,uuid,integer,text,text,integer,integer)'::regprocedure);
  if strpos(definition,'require_sales_period')=0 then
    definition:=replace(definition,'perform public.require_mvp_date_range(p_from,p_to);','perform public.require_sales_period(p_from,p_to);');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_daily_operation(date)'::regprocedure);
  if strpos(definition,'item_kind')=0 then
    definition:=replace(definition,'count(*) as services,coalesce(sum(s.amount),0)',
      'count(*) filter(where s.item_kind=''service'') as services,coalesce(sum(s.amount),0)');
    definition:=replace(definition,'''services'',count(*)', '''services'',count(*) filter(where s.item_kind=''service'')');
    execute definition;
  end if;
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'s.payment_method,sum(s.amount) as amount',
      's.payment_method,bool_and(s.time_recorded) as time_recorded,sum(s.amount) as amount');
    execute definition;
  end if;
end;
$migration$;

-- The team performance report and legacy sales reads share the same limit.
-- Employee payouts and individual customer history retain their own scopes.
do $migration$
declare signature text; definition text;
begin
  foreach signature in array array['public.get_mvp_dashboard(date,date)',
    'public.get_mvp_sales(date,date,uuid,uuid,boolean,integer,integer)'] loop
    if to_regprocedure(signature) is null then
      raise exception 'Missing prerequisite: %',signature;
    end if;
    definition:=pg_get_functiondef(signature::regprocedure);
    if strpos(definition,'require_sales_period')=0 then
      if signature like 'public.get_mvp_sales(%' then
        definition:=replace(definition,'perform public.require_mvp_date_range(p_from,p_to);',
          'if p_client_id is null then perform public.require_sales_period(p_from,p_to); else perform public.require_mvp_date_range(p_from,p_to); end if;');
      else
        definition:=regexp_replace(definition,'\mbegin\M','begin'||chr(10)||'  perform public.require_sales_period(p_from,p_to);','i');
      end if;
      if strpos(definition,'require_sales_period')=0 then raise exception 'Could not guard %',signature; end if;
      execute definition;
    end if;
  end loop;
end;
$migration$;

create or replace function public.record_mvp_checkout(
  p_id uuid,p_client_id uuid,p_payment_method text,p_channel text,p_gold_eligible boolean,p_lines jsonb,p_tip numeric
) returns jsonb language plpgsql security definer set search_path='' as $$
declare existed boolean; old_tip numeric; result jsonb;
begin
  perform public.require_mvp_staff();
  perform public.require_panel_module(array['advanced_sales','staff_checkout']);
  if p_tip is null or not p_tip between 0 and 9999999999.99 or p_tip<>round(p_tip,2) then
    raise exception 'Invalid tip' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id::text,0));
  select true,tip into existed,old_tip from public.mvp_orders where id=p_id;
  -- The inner endpoint validates identity, payload and the registering employee.
  result:=public.record_mvp_order(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines);
  if existed and old_tip is distinct from p_tip then
    raise exception 'Sale ID already used with a different tip' using errcode='40001';
  end if;
  if not coalesce(existed,false) then update public.mvp_orders set tip=p_tip where id=p_id; end if;
  return public.mvp_order_summary(p_id,public.is_mvp_owner());
end;
$$;

-- Filters select complete checkouts. An extra does not become a second visit.
-- One shared selection powers totals, charts, register and exports.
create or replace function public.sales_filtered_lines(
  p_from date,p_to date,p_barber_id uuid,p_service_id integer,p_payment_method text,p_query text
) returns setof public.mvp_sales language sql stable security definer set search_path='' as $$
  with ids as (
    select distinct coalesce(s.order_id,s.id) as id
    from public.mvp_sales s left join public.mvp_clients c on c.id=s.client_id
    where s.created_at>=(p_from::timestamp at time zone 'America/Guayaquil')
      and s.created_at<((p_to+1)::timestamp at time zone 'America/Guayaquil')
      and (p_barber_id is null or s.barber_id=p_barber_id)
      and (p_service_id is null or s.service_id=p_service_id)
      and (p_payment_method is null or s.payment_method=p_payment_method)
      and (nullif(btrim(p_query),'') is null or strpos(lower(coalesce(c.name,'')),lower(btrim(p_query)))>0
        or strpos(lower(s.service_name),lower(btrim(p_query)))>0 or strpos(lower(coalesce(s.barber_name,'')),lower(btrim(p_query)))>0)
  ) select s.* from public.mvp_sales s join ids i on i.id=coalesce(s.order_id,s.id);
$$;

create or replace function public.sales_analysis_range(
  p_from date,p_to date,p_barber_id uuid,p_service_id integer,p_payment_method text,p_query text
) returns jsonb language sql stable security definer set search_path='' as $$
  with valid as materialized (
    select * from public.sales_filtered_lines(p_from,p_to,p_barber_id,p_service_id,p_payment_method,p_query) where voided_at is null
  ), orders as materialized (
    select coalesce(s.order_id,s.id) as id,min(s.created_at) as created_at,max(s.client_id::text) as client_id,
      min(s.payment_method) as payment_method,sum(s.amount) as revenue,sum(coalesce(s.commission_amount,0)) as commissions,
      o.tip,bool_and(s.time_recorded) as time_recorded from valid s left join public.mvp_orders o on o.id=s.order_id group by coalesce(s.order_id,s.id),o.tip
  ), services as (
    select s.service_id,max(s.service_name) as name,s.item_kind,count(*) as quantity,sum(s.amount) as revenue
    from valid s group by s.service_id,s.item_kind
  ), barbers as (
    select s.barber_id,coalesce(max(s.barber_name),'Sin barbero registrado') as name,max(b.photo_url) as photo_url,
      count(distinct coalesce(s.order_id,s.id)) as visits,sum(s.amount) as revenue,sum(coalesce(s.commission_amount,0)) as commissions
    from valid s left join public.mvp_barbers b on b.id=s.barber_id group by s.barber_id
  ), payment as (
    select payment_method,count(*) as visits,sum(revenue) as revenue,sum(coalesce(tip,0)) as tips,
      count(*) filter(where tip is null) as missing_tips from orders group by payment_method
  ), buckets as (
    select case when p_from=p_to then to_char(created_at at time zone 'America/Guayaquil','HH24:00')
      else to_char(created_at at time zone 'America/Guayaquil','YYYY-MM-DD') end as label,
      sum(revenue) as revenue,sum(commissions) as commissions,sum(revenue-commissions) as balance,count(*) as visits
    from orders where p_from<>p_to or time_recorded group by 1
  ) select jsonb_build_object(
    'revenue',coalesce(sum(s.amount),0),'commissions',coalesce(sum(s.commission_amount),0),
    'service_commissions',coalesce(sum(s.commission_amount) filter(where s.item_kind='service'),0),
    'product_commissions',coalesce(sum(s.commission_amount) filter(where s.item_kind='product'),0),
    'balance',coalesce(sum(s.amount),0)-coalesce(sum(s.commission_amount),0),
    'service_revenue',coalesce(sum(s.amount) filter(where s.item_kind='service'),0),
    'product_revenue',coalesce(sum(s.amount) filter(where s.item_kind='product'),0),
    'discounts',coalesce(sum(s.discount_amount),0),'services',count(*) filter(where s.item_kind='service'),
    'missing_commissions',count(*) filter(where s.commission_amount is null),
    'visits',(select count(*) from orders),'unique_clients',(select count(distinct client_id) from orders),
    'unidentified_visits',(select count(*) filter(where client_id is null) from orders),
    'average_ticket',coalesce(round(sum(s.amount)/nullif((select count(*) from orders),0),2),0),
    'tips',(select coalesce(sum(tip),0) from orders),'missing_tips',(select count(*) filter(where tip is null) from orders),
    'untimed_visits',(select count(*) filter(where not time_recorded) from orders),
    'series',coalesce((select jsonb_agg(b order by b.label) from buckets b),'[]'::jsonb),
    'by_service',coalesce((select jsonb_agg(c order by c.revenue desc,c.service_id) from services c),'[]'::jsonb),
    'by_barber',coalesce((select jsonb_agg(b order by b.revenue desc,b.barber_id) from barbers b),'[]'::jsonb),
    'by_payment',coalesce((select jsonb_agg(p order by p.revenue desc,p.payment_method) from payment p),'[]'::jsonb)
  ) from valid s;
$$;

create or replace function public.get_sales_dashboard(
  p_from date,p_to date,p_barber_id uuid default null,p_service_id integer default null,
  p_payment_method text default null,p_query text default null,p_offset integer default 0,p_limit integer default 20,p_sort text default 'newest'
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare stats jsonb; register jsonb; span integer;
begin
  perform public.require_sales_period(p_from,p_to);
  if p_sort is null or p_sort not in ('newest','oldest','highest','lowest') then raise exception 'Invalid sales sort' using errcode='22023'; end if;
  span:=p_to-p_from+1;
  stats:=public.sales_analysis_range(p_from,p_to,p_barber_id,p_service_id,p_payment_method,p_query);
  with selected as materialized (
    select coalesce(s.order_id,s.id) as id,min(s.created_at) as created_at,sum(s.amount) as amount
    from public.sales_filtered_lines(p_from,p_to,p_barber_id,p_service_id,p_payment_method,p_query) s group by 1
  ), numbered as (
    select i.*,row_number() over(order by case when p_sort='oldest' then i.created_at end,
      case when p_sort='highest' then i.amount end desc,case when p_sort='lowest' then i.amount end,
      i.created_at desc,i.id) as position from selected i
  ), page as (
    select * from numbered order by position limit least(greatest(coalesce(p_limit,20),1),250) offset greatest(coalesce(p_offset,0),0)
  ) select jsonb_build_object('total',(select count(*) from selected),'orders',
    coalesce((select jsonb_agg(public.mvp_order_summary(p.id,true) order by p.position) from page p),'[]'::jsonb)) into register;
  return jsonb_build_object('current',stats,'previous',public.sales_analysis_range(p_from-span,p_from-1,p_barber_id,p_service_id,p_payment_method,p_query),
    'register',register);
end;
$$;

revoke all on function public.require_sales_period(date,date),
  public.sales_filtered_lines(date,date,uuid,integer,text,text),public.sales_analysis_range(date,date,uuid,integer,text,text)
  from public,anon,authenticated;
revoke all on function public.save_mvp_catalog_item(integer,text,text,integer,boolean,numeric,text,numeric),
  public.record_mvp_checkout(uuid,uuid,text,text,boolean,jsonb,numeric),
  public.get_sales_dashboard(date,date,uuid,integer,text,text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.save_mvp_catalog_item(integer,text,text,integer,boolean,numeric,text,numeric),
  public.record_mvp_checkout(uuid,uuid,text,text,boolean,jsonb,numeric),
  public.get_sales_dashboard(date,date,uuid,integer,text,text,integer,integer,text) to authenticated;
notify pgrst,'reload schema';
commit;
