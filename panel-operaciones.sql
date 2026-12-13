-- Apply after mvp.sql, fidelidad.sql and cliente-oro.sql.
begin;

alter table public.mvp_services add column if not exists price numeric(12,2) check (price between 0 and 9999999999.99);
alter table public.mvp_barbers add column if not exists photo_url text check (char_length(photo_url) <= 500);

alter table public.mvp_clients drop constraint if exists mvp_clients_acquisition_channel_check;
alter table public.mvp_clients add constraint mvp_clients_acquisition_channel_check check
  (acquisition_channel in ('walk_in','web','google','whatsapp','instagram','tiktok','referral','regular','qr','other','unknown'));
alter table public.mvp_sales drop constraint if exists mvp_sales_channel_check;
alter table public.mvp_sales add constraint mvp_sales_channel_check check
  (channel in ('walk_in','web','google','whatsapp','instagram','tiktok','referral','regular','qr','other','unknown'));

create table if not exists public.mvp_barber_prices (
  barber_id uuid not null references public.mvp_barbers(id),
  service_id integer not null references public.mvp_services(id),
  price numeric(12,2) not null check (price between 0 and 9999999999.99),
  primary key (barber_id, service_id)
);

create table if not exists public.mvp_payment_settings (
  id boolean primary key default true check (id),
  methods text[] not null check (cardinality(methods) between 1 and 4
    and methods <@ array['cash','transfer','card','other']::text[]
    and array_position(methods,null) is null)
);
insert into public.mvp_payment_settings (id, methods)
values (true, array['cash','transfer','card','other']) on conflict do nothing;

-- One order is one checkout. The existing sales rows store its service and commission snapshots.
create table if not exists public.mvp_orders (
  id uuid primary key,
  request jsonb not null,
  created_at timestamptz not null default statement_timestamp(),
  registered_by uuid references auth.users(id) on delete set null
);

alter table public.mvp_sales add column if not exists order_id uuid references public.mvp_orders(id);
alter table public.mvp_sales add column if not exists line_number smallint check (line_number between 1 and 20);
alter table public.mvp_sales add column if not exists list_price numeric(12,2) check (list_price >= amount);
alter table public.mvp_sales add column if not exists discount_amount numeric(12,2) check (discount_amount = list_price - amount);
create index if not exists mvp_sales_checkout_idx on public.mvp_sales (coalesce(order_id, id));

create table if not exists public.mvp_settlements (
  id uuid primary key,
  barber_id uuid not null references public.mvp_barbers(id),
  barber_name text not null,
  amount numeric(15,2) not null check (amount > 0),
  notes text check (char_length(notes) <= 240),
  paid_at timestamptz not null default statement_timestamp(),
  paid_by uuid references auth.users(id) on delete set null
);

create table if not exists public.mvp_settlement_lines (
  sale_id uuid primary key references public.mvp_sales(id),
  settlement_id uuid not null references public.mvp_settlements(id)
);
create index if not exists mvp_settlement_lines_settlement_idx on public.mvp_settlement_lines (settlement_id);

alter table public.mvp_barber_prices enable row level security;
alter table public.mvp_payment_settings enable row level security;
alter table public.mvp_orders enable row level security;
alter table public.mvp_settlements enable row level security;
alter table public.mvp_settlement_lines enable row level security;
revoke all on public.mvp_barber_prices, public.mvp_payment_settings, public.mvp_orders,
  public.mvp_settlements, public.mvp_settlement_lines from public, anon, authenticated;

create or replace function public.mvp_barber_profile(b public.mvp_barbers, owner_access boolean)
returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(b) || jsonb_build_object(
    'commission_percent', case when owner_access then b.commission_percent end,
    'service_prices', coalesce((select jsonb_object_agg(p.service_id, p.price)
      from public.mvp_barber_prices p where p.barber_id = b.id), '{}'::jsonb)
  );
$$;

create or replace function public.get_mvp_checkout_catalog()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
begin
  perform public.require_mvp_staff();
  return jsonb_build_object(
    'services', (select coalesce(jsonb_agg(s order by s.active desc, s.id), '[]'::jsonb)
      from public.mvp_services s where s.active or owner_access),
    'barbers', (select coalesce(jsonb_agg(public.mvp_barber_profile(b, owner_access) order by b.active desc, lower(b.name), b.id), '[]'::jsonb)
      from public.mvp_barbers b where b.active or owner_access),
    'payment_methods', (select p.methods from public.mvp_payment_settings p where p.id)
  );
end;
$$;

create or replace function public.save_mvp_payment_methods(p_methods text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  configured text[];
begin
  perform public.require_mvp_owner();
  select array_agg(m.method order by m.position) into configured from
    unnest(array['cash','transfer','card','other']) with ordinality as m(method, position)
    where m.method = any(p_methods);
  if configured is null or cardinality(configured) <> cardinality(p_methods) then
    raise exception 'Select valid payment methods' using errcode = '22023';
  end if;
  update public.mvp_payment_settings set methods = configured where id;
  return configured;
end;
$$;

create or replace function public.save_mvp_catalog_service(
  p_id integer, p_slug text, p_name text, p_duration integer, p_active boolean, p_price numeric
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  service public.mvp_services%rowtype;
  draft_slug text := lower(btrim(p_slug));
  draft_name text := btrim(p_name);
  service_id integer := p_id;
begin
  perform public.require_mvp_owner();
  if draft_slug is null or draft_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(draft_slug) > 80
    or draft_name is null or not char_length(draft_name) between 1 and 120
    or p_duration is null or not p_duration between 1 and 600 or p_active is null
    or (p_price is not null and (not p_price between 0 and 9999999999.99 or p_price <> round(p_price, 2))) then
    raise exception 'Invalid service' using errcode = '22023';
  end if;
  if service_id is null then
    perform pg_advisory_xact_lock(hashtextextended('natgold-catalog-service',0));
    select coalesce(max(s.id),-1) + 1 into service_id from public.mvp_services s;
    insert into public.mvp_services as s (id, slug, name, duration_minutes, active, price)
    values (service_id, draft_slug, draft_name, p_duration, p_active, p_price) returning s.* into service;
  else
    update public.mvp_services as s set slug = draft_slug, name = draft_name,
      duration_minutes = p_duration, active = p_active, price = p_price where s.id = service_id returning s.* into service;
    if not found then raise exception 'Service not found' using errcode = 'P0002'; end if;
  end if;
  return to_jsonb(service);
end;
$$;

create or replace function public.save_mvp_barber_profile(
  p_id uuid, p_name text, p_active boolean, p_commission_percent numeric, p_photo_url text, p_service_prices jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  barber public.mvp_barbers%rowtype;
  photo text := nullif(btrim(p_photo_url),'');
  prices jsonb := coalesce(p_service_prices,'{}'::jsonb);
begin
  perform public.require_mvp_owner();
  if p_id is null or p_active is null
    or (photo is not null and (char_length(photo) > 500 or photo !~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|$)'
      or photo ~ '[[:space:][:cntrl:]\\]'))
    or jsonb_typeof(prices) <> 'object' then
    raise exception 'Invalid barber profile' using errcode = '22023';
  end if;
  if exists (select from jsonb_each(prices) item where jsonb_typeof(item.value) <> 'number'
    or item.key !~ '^(0|[1-9][0-9]{0,8})$') then
    raise exception 'Invalid barber prices' using errcode = '22023';
  end if;
  if exists (select from jsonb_each_text(prices) item left join public.mvp_services s on s.id = item.key::integer
    where s.id is null or not item.value::numeric between 0 and 9999999999.99
    or item.value::numeric <> round(item.value::numeric, 2)) then
    raise exception 'Invalid barber prices' using errcode = '22023';
  end if;
  select b.* into barber from public.save_mvp_barber(p_id,p_name,p_active,p_commission_percent) b;
  update public.mvp_barbers as b set photo_url = photo where b.id = p_id returning b.* into barber;
  delete from public.mvp_barber_prices p where p.barber_id = p_id and not prices ? p.service_id::text;
  insert into public.mvp_barber_prices as p (barber_id,service_id,price)
    select p_id, item.key::integer, item.value::numeric from jsonb_each_text(prices) item
    on conflict (barber_id,service_id) do update set price = excluded.price;
  return public.mvp_barber_profile(barber,true);
end;
$$;

create or replace function public.mvp_order_summary(p_id uuid, owner_access boolean)
returns jsonb language sql stable set search_path = '' as $$
  with lines as materialized (
    select s.* from public.mvp_sales s where coalesce(s.order_id,s.id) = p_id
  )
  select jsonb_build_object(
    'id', p_id, 'client_id', head.client_id, 'client_name', c.name,
    'payment_method', head.payment_method, 'channel', head.channel, 'created_at', head.created_at,
    'voided_at', head.voided_at, 'void_reason', head.void_reason,
    'amount', (select sum(s.amount) from lines s),
    'subtotal', (select sum(coalesce(s.list_price,s.amount)) from lines s),
    'discount', (select sum(coalesce(s.discount_amount,0)) from lines s),
    'commission_amount', case when owner_access then (select sum(s.commission_amount) from lines s) end,
    'lines', (select jsonb_agg(public.mvp_sale_summary(s, owner_access) order by s.line_number, s.id) from lines s)
  )
  from (select * from lines order by created_at, id limit 1) head
  left join public.mvp_clients c on c.id = head.client_id;
$$;

create or replace function public.record_mvp_order(
  p_id uuid, p_client_id uuid, p_payment_method text, p_channel text, p_gold_eligible boolean, p_lines jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
  payload jsonb := jsonb_build_object('client_id',p_client_id,'payment_method',p_payment_method,
    'channel',p_channel,'gold_eligible',coalesce(p_gold_eligible,false),'lines',p_lines);
  original jsonb;
  original_staff uuid;
  payment_settings text[];
  line record;
  configured numeric;
  subtotal numeric;
  line_id uuid;
  checkout_position smallint := 0;
  gold boolean := coalesce(p_gold_eligible,false);
begin
  perform public.require_mvp_staff();
  if p_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Sale and lines required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'One to twenty service lines required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select o.request,o.registered_by into original,original_staff from public.mvp_orders o where o.id = p_id;
  if found then
    if not owner_access and original_staff is distinct from auth.uid() then
      raise exception 'Sale access required' using errcode = '42501';
    end if;
    if original is distinct from payload then raise exception 'Sale ID already used' using errcode = '40001'; end if;
    return public.mvp_order_summary(p_id,owner_access);
  end if;
  if exists (select from public.mvp_sales s where s.id = p_id) then
    raise exception 'Sale ID already used' using errcode = '40001';
  end if;
  select s.methods into payment_settings from public.mvp_payment_settings s where s.id for share;
  if p_payment_method is null or not (p_payment_method = any(payment_settings)) then
    raise exception 'Payment method not configured' using errcode = '22023';
  end if;
  insert into public.mvp_orders (id,request,registered_by) values (p_id,payload,auth.uid());
  for line in select * from jsonb_to_recordset(p_lines) l(service_id integer, barber_id uuid, amount numeric, promotion_id text) loop
    if line.amount is null or not line.amount between 0 and 9999999999.99 or line.amount <> round(line.amount,2) then
      raise exception 'Invalid sale amount' using errcode = '22023';
    end if;
    perform 1 from public.mvp_barbers b where b.id = line.barber_id and b.active for share;
    if not found then raise exception 'Barber must be active' using errcode = '22023'; end if;
    select s.price into configured from public.mvp_services s where s.id = line.service_id and s.active for share;
    if not found then raise exception 'Service must be active' using errcode = '22023'; end if;
    configured := coalesce((select p.price from public.mvp_barber_prices p
      where p.barber_id = line.barber_id and p.service_id = line.service_id), configured);
    line.promotion_id := nullif(btrim(line.promotion_id),'');
    if line.promotion_id is null and not owner_access and configured is distinct from line.amount then
      raise exception 'Use the configured price' using errcode = '42501';
    end if;
    if line.promotion_id is not null and line.amount > configured then
      raise exception 'Promotion exceeds the configured price' using errcode = '22023';
    end if;
    subtotal := greatest(configured, line.amount);
    line_id := gen_random_uuid();
    checkout_position := checkout_position + 1;
    perform public.record_mvp_sale(line_id,line.service_id,line.barber_id,line.amount,p_payment_method,p_channel,
      p_client_id,line.promotion_id,gold);
    update public.mvp_sales s set order_id = p_id, line_number = checkout_position,
      list_price = subtotal, discount_amount = subtotal - line.amount
      where s.id = line_id;
    gold := false;
  end loop;
  return public.mvp_order_summary(p_id,owner_access);
end;
$$;

create or replace function public.get_mvp_orders(
  p_from date, p_to date, p_barber_id uuid default null, p_service_id integer default null,
  p_payment_method text default null, p_query text default null, p_offset integer default 0, p_limit integer default 50
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
  search text := lower(nullif(btrim(p_query),''));
  search_phone text := public.mvp_phone(p_query);
  result jsonb;
begin
  perform public.require_mvp_staff();
  perform public.require_mvp_date_range(p_from,p_to);
  with ids as materialized (
    select coalesce(s.order_id,s.id) as id, min(s.created_at) as created_at
    from public.mvp_sales s left join public.mvp_clients c on c.id = s.client_id
    where (p_from is null or s.created_at >= (p_from::timestamp at time zone 'America/Guayaquil'))
      and (p_to is null or s.created_at < ((p_to + 1)::timestamp at time zone 'America/Guayaquil'))
      and (owner_access or s.registered_by = auth.uid())
      and (p_barber_id is null or s.barber_id = p_barber_id)
      and (p_service_id is null or s.service_id = p_service_id)
      and (p_payment_method is null or s.payment_method = p_payment_method)
      and (search is null or strpos(lower(c.name),search) > 0 or strpos(lower(s.service_name),search) > 0
        or strpos(lower(s.barber_name),search) > 0 or strpos(coalesce(s.order_id,s.id)::text,search) > 0
        or (search_phone ~ '^\+?[0-9]{1,15}$' and strpos(c.phone,btrim(search_phone,'+')) > 0)
        or (search_phone ~ '^0[0-9]{1,9}$' and c.phone like '+593' || substr(search_phone,2) || '%'))
    group by coalesce(s.order_id,s.id)
  ), page as (
    select * from ids order by created_at desc, id
    limit least(greatest(coalesce(p_limit,50),1),250) offset greatest(coalesce(p_offset,0),0)
  ), valid as (
    select s.* from ids i join public.mvp_sales s on coalesce(s.order_id,s.id) = i.id where s.voided_at is null
  )
  select jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(public.mvp_order_summary(p.id,owner_access) order by p.created_at desc,p.id), '[]') from page p),
    'total', (select count(*) from ids), 'revenue', coalesce(sum(s.amount),0),
    'discounts', coalesce(sum(s.discount_amount),0),
    'commissions', case when owner_access then coalesce(sum(s.commission_amount),0) end,
    'valid_orders', count(distinct coalesce(s.order_id,s.id)),
    'average_ticket', coalesce(round(sum(s.amount) / nullif(count(distinct coalesce(s.order_id,s.id)),0),2),0)
  ) into result from valid s;
  return result;
end;
$$;

create or replace function public.void_mvp_order(p_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  line public.mvp_sales%rowtype;
  reason text := nullif(btrim(p_reason),'');
  voided timestamptz := clock_timestamp();
begin
  perform public.require_mvp_owner();
  if reason is null or not char_length(reason) between 3 and 240 then
    raise exception 'Void reason required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
  select s.* into line from public.mvp_sales s where coalesce(s.order_id,s.id) = p_id order by s.id limit 1 for update;
  if not found then raise exception 'Sale not found' using errcode = 'P0002'; end if;
  if line.voided_at is null then
    update public.mvp_sales s set voided_at = voided, void_reason = reason, voided_by = auth.uid()
      where coalesce(s.order_id,s.id) = p_id and s.voided_at is null;
  elsif line.void_reason is distinct from reason then
    raise exception 'Sale already voided' using errcode = '40001';
  end if;
  return public.mvp_order_summary(p_id,true);
end;
$$;

create or replace function public.void_mvp_sale(p_id uuid,p_reason text)
returns setof jsonb language plpgsql security definer set search_path = '' as $$
declare
  order_key uuid;
begin
  perform public.require_mvp_owner();
  select coalesce(s.order_id,s.id) into order_key from public.mvp_sales s where s.id = p_id;
  if order_key is null then raise exception 'Sale not found' using errcode = 'P0002'; end if;
  perform public.void_mvp_order(order_key,p_reason);
  return query select public.mvp_sale_summary(s,true) from public.mvp_sales s where s.id = p_id;
end;
$$;

create or replace function public.mvp_settlement_summary(p_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(p) - 'paid_by' || jsonb_build_object('line_count', (
    select count(*) from public.mvp_settlement_lines l where l.settlement_id = p.id
  )) from public.mvp_settlements p where p.id = p_id;
$$;

create or replace function public.record_mvp_settlement(p_id uuid,p_barber_id uuid,p_line_ids uuid[],p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  draft_ids uuid[];
  current_payment public.mvp_settlements%rowtype;
  notes text := nullif(btrim(p_notes),'');
  matched bigint;
  amount numeric;
  name text;
begin
  perform public.require_mvp_owner();
  if p_id is null or p_barber_id is null or p_line_ids is null or array_position(p_line_ids,null) is not null
    or cardinality(p_line_ids) not between 1 and 1000 or char_length(notes) > 240 then
    raise exception 'Invalid settlement' using errcode = '22023';
  end if;
  select array_agg(distinct id order by id) into draft_ids from unnest(p_line_ids) as row(id);
  if cardinality(draft_ids) <> cardinality(p_line_ids) then
    raise exception 'Duplicate service line' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
  select p.* into current_payment from public.mvp_settlements p where p.id = p_id;
  if found then
    if current_payment.barber_id is distinct from p_barber_id or current_payment.notes is distinct from notes
      or draft_ids is distinct from (select array_agg(l.sale_id order by l.sale_id)
          from public.mvp_settlement_lines l where l.settlement_id = p_id) then
      raise exception 'Settlement ID already used' using errcode = '40001';
    end if;
    return public.mvp_settlement_summary(p_id);
  end if;
  select b.name into name from public.mvp_barbers b where b.id = p_barber_id;
  select count(*),sum(s.commission_amount) into matched,amount from public.mvp_sales s
    where s.id = any(draft_ids) and s.barber_id = p_barber_id and s.voided_at is null and s.commission_amount > 0
      and not exists (select from public.mvp_settlement_lines l where l.sale_id = s.id);
  if name is null or matched <> cardinality(draft_ids) then
    raise exception 'Some services are already settled, canceled or belong to another barber' using errcode = '40001';
  end if;
  insert into public.mvp_settlements (id,barber_id,barber_name,amount,notes,paid_by)
    values (p_id,p_barber_id,name,amount,notes,auth.uid());
  insert into public.mvp_settlement_lines (sale_id,settlement_id)
    select id,p_id from unnest(draft_ids) as row(id);
  return public.mvp_settlement_summary(p_id);
end;
$$;

create or replace function public.get_mvp_commission_ledger(p_from date,p_to date,p_barber_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  period_start timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  period_end timestamptz := (p_to + 1)::timestamp at time zone 'America/Guayaquil';
  result jsonb;
begin
  perform public.require_mvp_owner();
  perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null then raise exception 'Period required' using errcode = '22023'; end if;
  with lines as materialized (
    select s, l.settlement_id from public.mvp_sales s left join public.mvp_settlement_lines l on l.sale_id = s.id
    where s.created_at >= period_start and s.created_at < period_end and s.commission_amount > 0
      and (p_barber_id is null or s.barber_id = p_barber_id)
  ), recent as (
    select * from lines l order by (l.s).created_at desc,(l.s).id limit 1000
  )
  select jsonb_build_object(
    'generated', coalesce(sum((l.s).commission_amount) filter (where (l.s).voided_at is null),0),
    'paid', coalesce(sum((l.s).commission_amount) filter (where l.settlement_id is not null and (l.s).voided_at is null),0),
    'voided_paid', coalesce(sum((l.s).commission_amount) filter (where l.settlement_id is not null and (l.s).voided_at is not null),0),
    'pending', coalesce(sum((l.s).commission_amount) filter (where l.settlement_id is null and (l.s).voided_at is null),0),
    'lines', (select coalesce(jsonb_agg(public.mvp_sale_summary(r.s,true) || jsonb_build_object(
      'settlement_id',r.settlement_id) order by (r.s).created_at desc,(r.s).id),'[]') from recent r),
    'settlements', (select coalesce(jsonb_agg(public.mvp_settlement_summary(p.id) order by p.paid_at desc,p.id),'[]')
      from public.mvp_settlements p where p.paid_at >= period_start and p.paid_at < period_end
      and (p_barber_id is null or p.barber_id = p_barber_id))
  ) into result from lines l;
  return result;
end;
$$;

create or replace function public.get_mvp_sales(
  p_from date default null, p_to date default null, p_barber_id uuid default null, p_client_id uuid default null,
  p_include_voided boolean default true, p_limit integer default 100, p_offset integer default 0
) returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
begin
  perform public.require_mvp_staff();
  perform public.require_mvp_date_range(p_from,p_to);
  return query select public.mvp_sale_summary(s,owner_access) from public.mvp_sales s
    where (p_from is null or s.created_at >= (p_from::timestamp at time zone 'America/Guayaquil'))
      and (p_to is null or s.created_at < ((p_to + 1)::timestamp at time zone 'America/Guayaquil'))
      and (owner_access or p_client_id is not null or s.registered_by = auth.uid())
      and (p_barber_id is null or s.barber_id = p_barber_id) and (p_client_id is null or s.client_id = p_client_id)
      and (coalesce(p_include_voided,true) or s.voided_at is null)
    order by s.created_at desc,s.id
    limit least(greatest(coalesce(p_limit,100),1),250) offset greatest(coalesce(p_offset,0),0);
end;
$$;

create or replace function public.get_mvp_client_history(p_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform public.require_mvp_staff();
  if not exists (select from public.mvp_clients c where c.id = p_client_id) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  with valid_sales as materialized (
    select s.* from public.mvp_sales s where s.client_id = p_client_id and s.voided_at is null
  ), usual as (
    select s.barber_id, coalesce(max(b.name),max(s.barber_name)) as barber_name
    from valid_sales s left join public.mvp_barbers b on b.id = s.barber_id
    group by s.barber_id order by count(*) desc,max(s.created_at) desc,s.barber_id limit 1
  )
  select jsonb_build_object(
    'visits', count(distinct coalesce(v.order_id,v.id)), 'last_visit', max(v.created_at), 'total_spent',coalesce(sum(v.amount),0),
    'visits_last_30_days', count(distinct coalesce(v.order_id,v.id)) filter (
      where v.created_at >= (((now() at time zone 'America/Guayaquil')::date - 29)::timestamp at time zone 'America/Guayaquil')
    ),
    'usual_barber_id', (select barber_id from usual), 'usual_barber', (select barber_name from usual),
    'services', (select coalesce(jsonb_agg(sale order by sale->>'created_at' desc,sale->>'id'),'[]'::jsonb)
      from public.get_mvp_sales(p_client_id => p_client_id) as history(sale))
  ) into result from valid_sales v;
  return result;
end;
$$;

create or replace function public.get_mvp_loyalty_card(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  client_key uuid;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select c.client_id into client_key from public.mvp_loyalty_cards c where c.token_hash = sha256(convert_to(p_token,'UTF8'));
  if not found then return null; end if;
  return (
    with visits as materialized (
      select coalesce(s.order_id,s.id) as id, min(s.created_at) as created_at,
        string_agg(s.service_name,' + ' order by s.line_number,s.id) as service
      from public.mvp_sales s where s.client_id = client_key and s.voided_at is null
      group by coalesce(s.order_id,s.id)
    ), recent as (
      select * from visits v order by v.created_at desc,v.id limit 30
    ) select jsonb_build_object(
      'total', (select count(*) from visits),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object('date',v.created_at,'service',v.service)
        order by v.created_at desc,v.id),'[]') from recent v)
    )
  );
end;
$$;

-- An unchecked legacy write would bypass the catalog prices and enabled payment methods.
revoke all on function public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean) from public, anon, authenticated;
revoke all on function public.mvp_barber_profile(public.mvp_barbers,boolean), public.mvp_order_summary(uuid,boolean),
  public.mvp_settlement_summary(uuid)
  from public, anon, authenticated;
revoke all on function public.get_mvp_checkout_catalog(), public.save_mvp_payment_methods(text[]),
  public.save_mvp_catalog_service(integer,text,text,integer,boolean,numeric),
  public.save_mvp_barber_profile(uuid,text,boolean,numeric,text,jsonb),
  public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb), public.get_mvp_orders(date,date,uuid,integer,text,text,integer,integer),
  public.void_mvp_order(uuid,text), public.record_mvp_settlement(uuid,uuid,uuid[],text),
  public.get_mvp_commission_ledger(date,date,uuid)
  from public, anon, authenticated;
grant execute on function public.get_mvp_checkout_catalog(), public.save_mvp_payment_methods(text[]),
  public.save_mvp_catalog_service(integer,text,text,integer,boolean,numeric),
  public.save_mvp_barber_profile(uuid,text,boolean,numeric,text,jsonb),
  public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb), public.get_mvp_orders(date,date,uuid,integer,text,text,integer,integer),
  public.void_mvp_order(uuid,text), public.record_mvp_settlement(uuid,uuid,uuid[],text),
  public.get_mvp_commission_ledger(date,date,uuid)
  to authenticated;

commit;
