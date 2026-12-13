-- Apply AFTER panel-reportes.sql. Additive migration; existing commercial rows are retained.
begin;

create table if not exists public.panel_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','reception'))
);
create table if not exists public.panel_modules (
  key text primary key,
  enabled boolean not null default false
);
insert into public.panel_modules(key,enabled) values
  ('basic_dashboard',true),('visit_registration',true),('basic_customer_history',true),
  ('website_impact',true),('golden_customer_campaign',true),('barber_management',false),
  ('commission_management',false),('advanced_sales',false),('cash_management',false),
  ('advanced_analytics',false),('advanced_loyalty',false),('accounting',false),
  ('configuration',false),('promotions',false)
on conflict do nothing;
alter table public.panel_members enable row level security;
alter table public.panel_modules enable row level security;
revoke all on public.panel_members,public.panel_modules from public,anon,authenticated;

-- Legacy campaign_owners are the developer/superadministrator accounts. Basic owners
-- MUST be assigned in panel_members instead. Legacy reception accounts keep basic access.
create or replace function public.panel_role()
returns text language sql stable security definer set search_path = '' as $$
  select case when exists(select from public.campaign_owners where user_id=auth.uid()) then 'superadmin'
    else coalesce((select role from public.panel_members where user_id=auth.uid()),
      case when exists(select from public.reception_staff where user_id=auth.uid()) then 'reception' end) end;
$$;
create or replace function public.panel_can(p_module text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role()='superadmin' or (
    public.panel_role() is not null and
    (public.panel_role()='owner' or p_module in ('visit_registration','basic_customer_history','golden_customer_campaign'))
    and exists(select from public.panel_modules where key=p_module and enabled)
    and p_module <> 'configuration'
  ),false);
$$;
create or replace function public.require_panel_module(p_modules text[])
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select from unnest(p_modules) m where public.panel_can(m)) then
    raise exception 'Module access required' using errcode='42501';
  end if;
end;
$$;
create or replace function public.require_panel_superadmin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if public.panel_role() is distinct from 'superadmin' then
    raise exception 'Developer access required' using errcode='42501';
  end if;
end;
$$;
create or replace function public.is_mvp_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role() in ('superadmin','owner'),false);
$$;
create or replace function public.is_mvp_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.panel_role() is not null;
$$;
create or replace function public.require_campaign_owner()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['promotions']);
  perform public.require_mvp_owner();
end;
$$;
create or replace function public.get_panel_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role',public.panel_role(),'modules',
    (select jsonb_object_agg(key,public.panel_can(key)) from public.panel_modules));
$$;
create or replace function public.get_panel_modules()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_superadmin();
  return (select jsonb_object_agg(key,enabled) from public.panel_modules);
end;
$$;
create or replace function public.save_panel_module(p_key text,p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_panel_superadmin();
  if p_enabled is null then raise exception 'Enabled required' using errcode='22023'; end if;
  update public.panel_modules set enabled=p_enabled where key=p_key;
  if not found then raise exception 'Unknown module' using errcode='22023'; end if;
end;
$$;
create or replace function public.get_mvp_team()
returns table(id uuid,email text,team_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_superadmin();
  return query select u.id,u.email::text,
    case when o.user_id is not null then 'superadmin' else coalesce(m.role,'reception') end
    from auth.users u left join public.campaign_owners o on o.user_id=u.id
    left join public.panel_members m on m.user_id=u.id
    left join public.reception_staff r on r.user_id=u.id
    where o.user_id is not null or m.user_id is not null or r.user_id is not null order by u.email;
end;
$$;
create or replace function public.save_mvp_team_member(p_email text,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare member uuid;
begin
  perform public.require_panel_superadmin();
  perform pg_advisory_xact_lock(hashtextextended('natgold-team',0));
  select id into member from auth.users where lower(email)=lower(btrim(p_email));
  if member is null then raise exception 'Account not found' using errcode='P0002'; end if;
  if p_role is null or p_role not in ('superadmin','owner','reception','none')
    or (member=auth.uid() and p_role<>'superadmin') then
    raise exception 'Invalid role change' using errcode='22023';
  end if;
  if p_role='superadmin' then
    insert into public.campaign_owners(user_id) values(member) on conflict do nothing;
  else
    delete from public.campaign_owners where user_id=member;
  end if;
  delete from public.reception_staff where user_id=member;
  if p_role in ('owner','reception') then
    insert into public.panel_members(user_id,role) values(member,p_role)
      on conflict(user_id) do update set role=excluded.role;
  else
    delete from public.panel_members where user_id=member;
  end if;
end;
$$;

-- Guard every legacy administrative RPC in place. Keep signatures, OIDs, bodies,
-- grants and advanced business logic; also guard calls made through nested RPCs.
-- This manifest is the central mapping for existing endpoints. Reapplying is safe.
do $migration$
declare item record; fn regprocedure; definition text; guard text;
begin
  for item in select * from (values
    ('get_mvp_checkout_catalog','advanced_sales,configuration,barber_management'),
    ('record_mvp_order','advanced_sales'),('record_mvp_sale','advanced_sales'),
    ('get_mvp_orders','advanced_sales'),('get_mvp_sales','advanced_sales'),
    ('void_mvp_order','advanced_sales'),('void_mvp_sale','advanced_sales'),
    ('save_mvp_client','advanced_sales'),('search_mvp_clients','advanced_sales'),
    ('get_mvp_client_history','advanced_sales'),('get_mvp_client_metrics','advanced_sales'),
    ('get_mvp_barbers','barber_management'),('save_mvp_barber','barber_management'),
    ('save_mvp_barber_profile','barber_management'),
    ('get_mvp_commission_ledger','commission_management'),('record_mvp_settlement','commission_management'),
    ('get_mvp_dashboard','advanced_analytics,barber_management,commission_management'),
    ('get_panel_dashboard','advanced_analytics'),('get_mvp_digital_impact','advanced_analytics'),
    ('save_mvp_business_settings','configuration'),('save_mvp_payment_methods','configuration'),
    ('save_mvp_catalog_service','configuration'),
    ('get_mvp_loyalty_settings','configuration'),('save_mvp_loyalty_settings','configuration'),
    ('get_mvp_loyalty_reward_settings','configuration,advanced_loyalty'),
    ('save_mvp_loyalty_reward_settings','configuration'),('issue_mvp_loyalty_code','advanced_loyalty'),
    ('get_mvp_client_rewards','advanced_loyalty'),('redeem_mvp_loyalty_reward','advanced_loyalty'),
    ('get_gold_campaign_console','golden_customer_campaign'),('get_gold_campaign_owner','golden_customer_campaign'),
    ('get_gold_campaign_history','golden_customer_campaign'),('record_gold_campaign_reward','golden_customer_campaign'),
    ('save_gold_campaign_draft','configuration'),('approve_gold_campaign','configuration'),
    ('end_gold_campaign','configuration'),('restart_gold_campaign','configuration'),
    ('save_visit_campaign','promotions'),('set_visit_campaign_approval','promotions'),
    ('record_visit_redemption','promotions'),('get_visit_campaign_metrics','promotions'),
    ('save_reception_visit','configuration'),('get_reception_metrics','configuration')
  ) as manifest(name,modules) loop
    for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname=item.name loop
      definition:=pg_get_functiondef(fn);
      guard:=format('perform public.require_panel_module(%L::text[]);',string_to_array(item.modules,','));
      if strpos(definition,guard)=0 then
        if (select l.lanname from pg_proc p join pg_language l on l.oid=p.prolang where p.oid=fn)<>'plpgsql' then
          raise exception 'Expected plpgsql RPC: %',fn;
        end if;
        execute regexp_replace(definition,'\mbegin\M','begin' || chr(10) || '  ' || guard,'i');
      end if;
    end loop;
  end loop;
end;
$migration$;

-- Existing reports now also receive visits without a barber/commission. Keep
-- their totals complete and render an explicit label instead of a blank row.
do $migration$
declare fn regprocedure; definition text;
begin
  for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
    and proname in ('mvp_dashboard_previous','get_panel_dashboard') loop
    definition:=pg_get_functiondef(fn);
    definition:=replace(definition,'sum(s.amount - s.commission_amount)','sum(s.amount - coalesce(s.commission_amount,0))');
    definition:=replace(definition,'coalesce(max(b.name), max(s.barber_name)) as name',
      'coalesce(max(b.name), max(s.barber_name), ''Sin barbero registrado'') as name');
    definition:=replace(definition,'max(s.barber_name) as name','coalesce(max(s.barber_name), ''Sin barbero registrado'') as name');
    execute definition;
  end loop;
end;
$migration$;

-- Direct table access must respect the same module boundary.
alter policy "Owner can publish content" on public.site_content
  using (public.panel_can('promotions')) with check (public.panel_can('promotions'));
alter policy "Reception staff can read visits" on public.reception_visits
  using (public.panel_can('configuration'));
alter policy "Owners can read the draft" on public.visit_campaign
  using (public.panel_can('promotions'));
alter policy "Staff can see services" on public.mvp_services
  using ((public.panel_can('visit_registration') or public.panel_can('advanced_sales') or public.panel_can('configuration'))
    and (active or public.panel_can('configuration')));

-- Basic visits are ordinary orders/sales without a barber or commission. Existing
-- non-null snapshots, prices, settlements and historical sales remain untouched.
alter table public.mvp_sales alter column barber_id drop not null;
alter table public.mvp_sales alter column barber_name drop not null;
alter table public.mvp_sales alter column commission_percent drop not null;
alter table public.mvp_sales alter column commission_amount drop not null;
alter table public.mvp_orders add column if not exists basic_visit boolean not null default false;
alter table public.mvp_orders add column if not exists visit_type text check (visit_type in ('new','returning'));
alter table public.mvp_orders add column if not exists updated_at timestamptz not null default statement_timestamp();
create table if not exists public.panel_visit_corrections (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.mvp_orders(id),
  corrected_by uuid references auth.users(id) on delete set null,
  corrected_at timestamptz not null default clock_timestamp(),
  reason text not null check(length(btrim(reason)) between 3 and 240),
  before_data jsonb not null,
  after_data jsonb not null
);
alter table public.panel_visit_corrections enable row level security;
revoke all on public.panel_visit_corrections from public,anon,authenticated;

create or replace view public.basic_visit_records as
select coalesce(s.order_id,s.id) as id,s.client_id,c.name as client_name,c.phone,
  min(s.created_at) as created_at,string_agg(s.service_name,', ' order by s.line_number,s.id) as service_name,
  sum(s.amount) as amount,s.channel,s.payment_method,
  coalesce(o.visit_type,case when s.client_id is null then 'unknown'
    when exists(select from public.mvp_sales prior where prior.client_id=s.client_id and prior.voided_at is null
      and prior.created_at<min(s.created_at)) then 'returning' else 'new' end) as visit_type,
  coalesce(o.basic_visit,false) as editable,o.updated_at,
  bool_or(s.gold_eligible) as gold_eligible,min(s.service_id) as service_id
from public.mvp_sales s left join public.mvp_clients c on c.id=s.client_id
left join public.mvp_orders o on o.id=s.order_id where s.voided_at is null
group by coalesce(s.order_id,s.id),s.client_id,c.name,c.phone,s.channel,s.payment_method,o.visit_type,o.basic_visit,o.updated_at;
revoke all on public.basic_visit_records from public,anon,authenticated;

create or replace function public.get_basic_catalog()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['visit_registration']);
  return jsonb_build_object('services',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'price',price) order by id),'[]') from public.mvp_services where active),
    'payment_methods',(select methods from public.mvp_payment_settings where id));
end;
$$;
create or replace function public.search_basic_clients(p_query text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['visit_registration','basic_customer_history']);
  return (select coalesce(jsonb_agg(to_jsonb(c)),'[]') from (
    select id,name,phone from public.mvp_clients
    where strpos(lower(coalesce(name,'')),lower(btrim(coalesce(p_query,''))))>0
      or strpos(coalesce(phone,''),coalesce(public.mvp_phone(p_query),'!'))>0
    order by created_at desc,id limit 30) c);
end;
$$;
create or replace function public.record_basic_visit(
  p_id uuid,p_service_id integer,p_amount numeric,p_payment text,p_channel text,p_type text,
  p_client_id uuid default null,p_name text default null,p_phone text default null,p_gold boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare payload jsonb; original public.mvp_orders%rowtype; client_key uuid:=p_client_id;
  client_name text:=nullif(btrim(p_name),''); phone_value text:=public.mvp_phone(p_phone);
  service public.mvp_services%rowtype; result jsonb;
begin
  perform public.require_panel_module(array['visit_registration']);
  if p_gold then perform public.require_panel_module(array['golden_customer_campaign']); end if;
  if p_id is null or p_service_id is null or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity')
    or p_amount not between 0 and 9999999999.99 or p_amount<>round(p_amount,2)
    or p_type is null or p_type not in ('new','returning')
    or p_channel is null or p_channel not in ('web','google','instagram','tiktok','referral','regular','other','unknown')
    or p_payment is null or not exists(select from public.mvp_payment_settings where id and p_payment=any(methods)) then
    raise exception 'Invalid visit' using errcode='22023';
  end if;
  payload:=jsonb_build_object('service_id',p_service_id,'amount',p_amount,'payment',p_payment,
    'channel',p_channel,'type',p_type,'client_id',p_client_id,'name',client_name,'phone',phone_value,'gold',coalesce(p_gold,false));
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select * into original from public.mvp_orders where id=p_id;
  if found then
    if not original.basic_visit or original.request is distinct from payload then
      raise exception 'Visit ID already used' using errcode='40001';
    end if;
    if original.registered_by is distinct from auth.uid() and not public.is_mvp_owner() then
      raise exception 'Visit access required' using errcode='42501';
    end if;
    return (select to_jsonb(v) from public.basic_visit_records v where id=p_id);
  end if;
  select * into service from public.mvp_services where id=p_service_id and active;
  if not found then raise exception 'Inactive service' using errcode='22023'; end if;
  if client_key is not null then
    if not exists(select from public.mvp_clients where id=client_key) then
      raise exception 'Client not found' using errcode='22023';
    end if;
  elsif client_name is not null or phone_value is not null then
    if phone_value is not null then
      perform pg_advisory_xact_lock(hashtextextended('natgold-phone:' || phone_value,0));
      select id into client_key from public.mvp_clients where phone=phone_value;
    end if;
    if client_key is null then
      client_key:=gen_random_uuid();
      insert into public.mvp_clients(id,name,phone,acquisition_channel)
      values(client_key,client_name,phone_value,p_channel);
    end if;
  end if;
  if p_gold and (p_channel<>'web' or client_key is null or p_amount<=0) then
    raise exception 'Identify an eligible paid web visit' using errcode='22023';
  end if;
  if p_gold and not exists(select from public.gold_campaign c cross join lateral public.gold_campaign_progress(c.target) p
    where c.id=1 and c.approved_at is not null and c.ended_at is null and p.valid_visits<c.target) then
    raise exception 'Campaign is not accepting entries' using errcode='22023';
  end if;
  insert into public.mvp_orders(id,request,registered_by,basic_visit,visit_type)
    values(p_id,payload,auth.uid(),true,p_type);
  insert into public.mvp_sales(id,order_id,line_number,client_id,service_id,service_name,amount,list_price,
    discount_amount,payment_method,channel,gold_eligible,registered_by)
    values(p_id,p_id,1,client_key,service.id,service.name,p_amount,p_amount,0,p_payment,p_channel,coalesce(p_gold,false),auth.uid());
  return (select to_jsonb(v) from public.basic_visit_records v where id=p_id);
end;
$$;
create or replace function public.get_basic_visits(
  p_from date default null,p_to date default null,p_query text default '',p_channel text default null,
  p_client_id uuid default null,p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['basic_customer_history']);
  perform public.require_mvp_date_range(p_from,p_to);
  return (with filtered as materialized (
    select * from public.basic_visit_records v
    where (p_from is null or v.created_at>=p_from::timestamp at time zone 'America/Guayaquil')
      and (p_to is null or v.created_at<(p_to+1)::timestamp at time zone 'America/Guayaquil')
      and (p_channel is null or v.channel=p_channel) and (p_client_id is null or v.client_id=p_client_id)
      and (coalesce(p_query,'')='' or strpos(lower(coalesce(v.client_name,'')),lower(btrim(p_query)))>0
        or strpos(coalesce(v.phone,''),coalesce(public.mvp_phone(p_query),'!'))>0)
  ), page as (select * from filtered order by created_at desc,id limit 30 offset greatest(coalesce(p_offset,0),0))
  select jsonb_build_object('total',(select count(*) from filtered),'entries',
    (select coalesce(jsonb_agg(to_jsonb(v) order by created_at desc,id),'[]') from page v)));
end;
$$;
create or replace function public.correct_basic_visit(
  p_id uuid,p_updated_at timestamptz,p_service_id integer,p_amount numeric,p_channel text,p_type text,p_payment text,p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare old_data jsonb; new_data jsonb; order_row public.mvp_orders%rowtype; corrected_service_name text;
begin
  perform public.require_panel_module(array['visit_registration']);
  perform public.require_mvp_owner();
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select * into order_row from public.mvp_orders where id=p_id for update;
  if not found or not order_row.basic_visit then raise exception 'Basic visit required' using errcode='22023'; end if;
  if order_row.updated_at is distinct from p_updated_at then raise exception 'Visit changed' using errcode='40001'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount not between 0 and 9999999999.99
    or p_amount<>round(p_amount,2) or p_type is null or p_type not in ('new','returning')
    or p_channel is null or p_channel not in ('web','google','instagram','tiktok','referral','regular','other','unknown')
    or p_payment is null or not exists(select from public.mvp_payment_settings where id and p_payment=any(methods))
    or p_reason is null or length(btrim(p_reason)) not between 3 and 240 then
    raise exception 'Invalid correction' using errcode='22023';
  end if;
  select name into corrected_service_name from public.mvp_services where id=p_service_id and active;
  if not found then raise exception 'Inactive service' using errcode='22023'; end if;
  perform 1 from public.gold_campaign where id=1 for update;
  if exists(select from public.gold_campaign_entries e join public.mvp_sales s on s.id=e.sale_id where s.order_id=p_id)
    and (p_channel<>'web' or p_amount<=0) then
    raise exception 'Campaign participation must remain valid; contact developer' using errcode='22023';
  end if;
  select to_jsonb(v) into old_data from public.basic_visit_records v where id=p_id;
  update public.mvp_sales set service_id=p_service_id,service_name=corrected_service_name,
    amount=p_amount,list_price=p_amount,discount_amount=0,channel=p_channel,payment_method=p_payment where order_id=p_id and voided_at is null;
  update public.mvp_orders set visit_type=p_type,updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where id=p_id;
  select to_jsonb(v) into new_data from public.basic_visit_records v where id=p_id;
  insert into public.panel_visit_corrections(order_id,corrected_by,reason,before_data,after_data)
    values(p_id,auth.uid(),btrim(p_reason),old_data,new_data);
end;
$$;

create or replace function public.get_basic_impact(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['basic_dashboard']);
  perform public.require_panel_module(array['website_impact']);
  perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null then raise exception 'Dates required' using errcode='22023'; end if;
  if p_to-p_from>365 then raise exception 'Reporting period too long' using errcode='22023'; end if;
  return (with visits as materialized (
    select * from public.basic_visit_records where created_at>=p_from::timestamp at time zone 'America/Guayaquil'
      and created_at<(p_to+1)::timestamp at time zone 'America/Guayaquil'
  ), days as (select generate_series(p_from::timestamp,p_to::timestamp,interval '1 day')::date as day)
  select jsonb_build_object('visits',count(*),'revenue',coalesce(sum(amount),0),
    'new_clients',count(distinct coalesce(client_id,id)) filter(where visit_type='new'),
    'returning_visits',count(*) filter(where visit_type='returning'),
    'unknown_type',count(*) filter(where visit_type='unknown'),
    'web_visits',count(*) filter(where channel='web'),
    'web_revenue',coalesce(sum(amount) filter(where channel='web'),0),
    'web_percentage',case when count(*)=0 then 0 else round(100.0*count(*) filter(where channel='web')/count(*),1) end,
    'by_day',(select jsonb_agg(jsonb_build_object('day',d.day,'revenue',coalesce(a.revenue,0),'web_visits',coalesce(a.web_visits,0)) order by d.day)
      from days d left join (select (created_at at time zone 'America/Guayaquil')::date as day,sum(amount) as revenue,
        count(*) filter(where channel='web') as web_visits from visits group by 1) a using(day)),
    'by_channel',(select coalesce(jsonb_agg(to_jsonb(c) order by c.visits desc),'[]') from
      (select channel,count(*) as visits from visits group by channel) c),
    'digital',(select jsonb_build_object('page_views',coalesce(sum(quantity) filter(where event='page_view'),0),
      'whatsapp_clicks',coalesce(sum(quantity) filter(where event='whatsapp_click'),0),
      'maps_clicks',coalesce(sum(quantity) filter(where event='maps_click'),0)) from public.mvp_digital_daily where day between p_from and p_to)
  ) from visits);
end;
$$;
create or replace function public.get_basic_gold_campaign()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_module(array['golden_customer_campaign']);
  return (select jsonb_build_object('cycle_id',c.cycle_id,'target',c.target,'prize',c.prize,'terms',c.terms,
    'approved_at',c.approved_at,'ended_at',c.ended_at,'rewarded_at',c.rewarded_at,
    'valid_visits',coalesce(c.closing_count,p.valid_visits),'winner_sale_id',s.id,
    'winner_name',coalesce(cl.name,cl.phone)) from public.gold_campaign c
    cross join lateral public.gold_campaign_progress(c.target) p
    left join public.mvp_sales s on s.id=coalesce(c.winner_sale_id,case when c.ended_at is null then p.winning_sale_id end)
    left join public.mvp_clients cl on cl.id=s.client_id where c.id=1);
end;
$$;
create or replace function public.confirm_basic_gold_visit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare sale public.mvp_sales%rowtype; campaign public.gold_campaign%rowtype;
begin
  perform public.require_panel_module(array['visit_registration']);
  perform public.require_panel_module(array['golden_customer_campaign']);
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select * into sale from public.mvp_sales where id=p_id and voided_at is null for update;
  if not found or sale.channel<>'web' or sale.client_id is null or sale.amount<=0 then
    raise exception 'Eligible paid web visit required' using errcode='22023';
  end if;
  select * into campaign from public.gold_campaign where id=1 for update;
  if exists(select from public.gold_campaign_entries where sale_id=p_id) then return; end if;
  if campaign.approved_at is null or campaign.ended_at is not null or sale.created_at<campaign.approved_at
    or (select valid_visits from public.gold_campaign_progress(campaign.target))>=campaign.target then
    raise exception 'Campaign is not accepting this visit' using errcode='22023';
  end if;
  update public.mvp_sales set gold_eligible=true where id=p_id;
end;
$$;
-- Same transaction, lock and duplicate protection as the existing insert trigger.
drop trigger if exists mvp_confirm_gold_entry on public.mvp_sales;
create trigger mvp_confirm_gold_entry after update of gold_eligible on public.mvp_sales
  for each row when (new.gold_eligible and not old.gold_eligible) execute function public.capture_gold_campaign_entry();

-- Public QR capabilities reveal no customer data. Existing advanced loyalty stays
-- available for the developer, and for the public only when commercially enabled.
create or replace function public.get_public_panel_features()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('advanced_loyalty',coalesce(public.panel_role()='superadmin',false)
    or coalesce((select enabled from public.panel_modules where key='advanced_loyalty'),false));
$$;
do $migration$
declare fn regprocedure; definition text;
begin
  for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
    and proname in ('claim_mvp_loyalty_card','get_mvp_loyalty_card') and prolang=(select oid from pg_language where lanname='plpgsql') loop
    definition:=pg_get_functiondef(fn);
    if strpos(definition,'-- panel-public-loyalty-guard')=0 then
      execute regexp_replace(definition,'\mbegin\M', 'begin' || chr(10) ||
        '  -- panel-public-loyalty-guard' || chr(10) ||
        '  if public.panel_role() is distinct from ''superadmin'' and not exists(select from public.panel_modules where key=''advanced_loyalty'' and enabled) then raise exception ''Module disabled'' using errcode=''42501''; end if;', 'i');
    end if;
  end loop;
end;
$migration$;

-- Explicit grants: PostgreSQL defaults otherwise expose new RPCs to PUBLIC.
revoke all on function public.panel_role(),public.panel_can(text),public.require_panel_module(text[]),
  public.require_panel_superadmin(),public.get_panel_access(),public.get_panel_modules(),public.save_panel_module(text,boolean),
  public.get_basic_catalog(),public.search_basic_clients(text),
  public.record_basic_visit(uuid,integer,numeric,text,text,text,uuid,text,text,boolean),
  public.get_basic_visits(date,date,text,text,uuid,integer),
  public.correct_basic_visit(uuid,timestamptz,integer,numeric,text,text,text,text),
  public.get_basic_impact(date,date),public.get_basic_gold_campaign(),public.confirm_basic_gold_visit(uuid),
  public.get_public_panel_features() from public,anon,authenticated;
grant execute on function public.panel_can(text),public.get_panel_access(),public.get_panel_modules(),public.save_panel_module(text,boolean),
  public.get_basic_catalog(),public.search_basic_clients(text),
  public.record_basic_visit(uuid,integer,numeric,text,text,text,uuid,text,text,boolean),
  public.get_basic_visits(date,date,text,text,uuid,integer),
  public.correct_basic_visit(uuid,timestamptz,integer,numeric,text,text,text,text),
  public.get_basic_impact(date,date),public.get_basic_gold_campaign(),public.confirm_basic_gold_visit(uuid) to authenticated;
grant execute on function public.get_public_panel_features() to anon,authenticated;
notify pgrst,'reload schema';
commit;
