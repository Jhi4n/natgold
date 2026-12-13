-- Apply after content.sql, reception.sql and visit.sql.
begin;

create or replace function public.is_mvp_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.campaign_owners where user_id = (select auth.uid()));
$$;

create or replace function public.is_mvp_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_mvp_owner() or
    exists (select 1 from public.reception_staff where user_id = (select auth.uid()));
$$;

revoke all on function public.is_mvp_owner() from public, anon, authenticated;
revoke all on function public.is_mvp_staff() from public, anon, authenticated;
grant execute on function public.is_mvp_owner(), public.is_mvp_staff() to authenticated;

drop policy if exists "Staff can publish content" on public.site_content;
drop policy if exists "Owner can publish content" on public.site_content;
create policy "Owner can publish content" on public.site_content
  for update to authenticated using ((select public.is_mvp_owner())) with check ((select public.is_mvp_owner()));

create or replace function public.mvp_phone(input text)
returns text language sql immutable set search_path = '' as $$
  select case
    when cleaned ~ '^0[0-9]{9}$' then '+593' || substr(cleaned, 2)
    when cleaned ~ '^593[0-9]{9}$' then '+' || cleaned
    else cleaned
  end from (select nullif(regexp_replace(input, '[[:space:]().-]', '', 'g'), '') as cleaned) normalized;
$$;

create table if not exists public.mvp_clients (
  id uuid primary key,
  name text check (char_length(name) between 1 and 120),
  phone text unique check (phone ~ '^\+?[0-9]{7,15}$' and phone = public.mvp_phone(phone)),
  contact_opt_in boolean,
  acquisition_channel text not null default 'unknown'
    check (acquisition_channel in ('walk_in','web','google','whatsapp','instagram','referral','qr','other','unknown')),
  age integer check (age between 1 and 120),
  interest text check (char_length(interest) between 1 and 120),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  check (name is not null or phone is not null),
  check (not contact_opt_in or phone is not null)
);

alter table public.mvp_clients alter column contact_opt_in drop not null, alter column contact_opt_in drop default;

create table if not exists public.mvp_services (
  id integer primary key,
  slug text unique not null,
  name text not null,
  duration_minutes smallint not null check (duration_minutes > 0),
  active boolean not null default true
);

insert into public.mvp_services (id, slug, name, duration_minutes) values
  (0, 'corte', 'Corte de cabello', 35), (1, 'fade', 'Fade especializado', 45),
  (2, 'taper', 'Taper', 30), (3, 'barba', 'Arreglo de barba', 25),
  (4, 'corte-y-barba', 'Corte + barba', 60), (5, 'afeitado', 'Afeitado clásico', 30)
on conflict (id) do nothing;

create table if not exists public.mvp_barbers (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 120),
  active boolean not null default true,
  commission_percent numeric(5,2) not null check (commission_percent between 0 and 100),
  created_at timestamptz not null default statement_timestamp()
);

create table if not exists public.mvp_sales (
  id uuid primary key,
  client_id uuid references public.mvp_clients(id),
  service_id integer not null references public.mvp_services(id),
  barber_id uuid not null references public.mvp_barbers(id),
  service_name text not null,
  barber_name text not null,
  amount numeric(12,2) not null check (amount >= 0),
  payment_method text not null check (payment_method in ('cash','transfer','card','other')),
  channel text not null check (channel in ('walk_in','web','google','whatsapp','instagram','referral','qr','other','unknown')),
  commission_percent numeric(5,2) not null check (commission_percent between 0 and 100),
  commission_amount numeric(12,2) not null check (commission_amount = round(amount * commission_percent / 100, 2)),
  promotion_id text,
  promotion_title text,
  gold_eligible boolean not null default false,
  created_at timestamptz not null default statement_timestamp(),
  registered_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text check (char_length(void_reason) between 3 and 240),
  check ((promotion_id is null) = (promotion_title is null)),
  check (not gold_eligible or (channel = 'web' and client_id is not null)),
  check ((voided_at is null) = (void_reason is null))
);

create index if not exists mvp_sales_created_at_idx on public.mvp_sales (created_at desc, id);
create index if not exists mvp_sales_client_idx on public.mvp_sales (client_id, created_at desc);
create index if not exists mvp_sales_barber_idx on public.mvp_sales (barber_id, created_at desc);
create index if not exists mvp_clients_created_at_idx on public.mvp_clients (created_at desc);

alter table public.mvp_clients enable row level security;
alter table public.mvp_services enable row level security;
alter table public.mvp_barbers enable row level security;
alter table public.mvp_sales enable row level security;
revoke all on public.mvp_clients, public.mvp_services, public.mvp_barbers, public.mvp_sales from public, anon, authenticated;
grant select on public.mvp_services to authenticated;
drop policy if exists "Staff can see services" on public.mvp_services;
create policy "Staff can see services" on public.mvp_services for select to authenticated
  using ((select public.is_mvp_staff()) and (active or (select public.is_mvp_owner())));

create or replace function public.require_mvp_staff()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_mvp_staff() then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.require_mvp_owner()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_mvp_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.save_mvp_client(
  p_id uuid, p_name text, p_phone text, p_contact_opt_in boolean, p_acquisition_channel text,
  p_age integer default null, p_interest text default null, p_expected_updated_at timestamptz default null
) returns setof public.mvp_clients language plpgsql security definer set search_path = '' as $$
declare
  draft public.mvp_clients%rowtype;
  saved public.mvp_clients%rowtype;
begin
  perform public.require_mvp_staff();
  draft.name := nullif(btrim(p_name), '');
  draft.phone := public.mvp_phone(p_phone);
  draft.contact_opt_in := p_contact_opt_in;
  draft.acquisition_channel := coalesce(nullif(btrim(p_acquisition_channel), ''), 'unknown');
  draft.age := p_age;
  draft.interest := nullif(btrim(p_interest), '');

  if p_expected_updated_at is null then
    insert into public.mvp_clients as c (id, name, phone, contact_opt_in, acquisition_channel, age, interest)
      values (p_id, draft.name, draft.phone, draft.contact_opt_in, draft.acquisition_channel, draft.age, draft.interest)
      on conflict (id) do nothing returning c.* into saved;
  else
    update public.mvp_clients as c
      set name = draft.name, phone = draft.phone, contact_opt_in = draft.contact_opt_in,
          acquisition_channel = draft.acquisition_channel, age = draft.age, interest = draft.interest,
          updated_at = greatest(clock_timestamp(), c.updated_at + interval '1 microsecond')
      where c.id = p_id and c.updated_at = p_expected_updated_at
      returning c.* into saved;
  end if;

  if saved.id is null then
    select c.* into saved from public.mvp_clients c where c.id = p_id and
      (c.name, c.phone, c.contact_opt_in, c.acquisition_channel, c.age, c.interest) is not distinct from
      (draft.name, draft.phone, draft.contact_opt_in, draft.acquisition_channel, draft.age, draft.interest);
  end if;
  if saved.id is null then
    raise exception 'Client record changed' using errcode = '40001';
  end if;
  return next saved;
end;
$$;

create or replace function public.search_mvp_clients(p_query text default '', p_limit integer default 30)
returns setof public.mvp_clients language plpgsql stable security definer set search_path = '' as $$
declare
  search text := lower(btrim(coalesce(p_query, '')));
  clean_phone text := public.mvp_phone(p_query);
begin
  perform public.require_mvp_staff();
  return query select c.* from public.mvp_clients c
    where search = '' or strpos(lower(c.name), search) > 0
      or (clean_phone ~ '^\+?[0-9]{1,15}$' and strpos(c.phone, trim(leading '+' from clean_phone)) > 0)
      or (clean_phone ~ '^0[0-9]{1,9}$' and c.phone like '+593' || substr(clean_phone, 2) || '%')
    order by c.created_at desc, c.id
    limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;

create or replace function public.mvp_sale_summary(s public.mvp_sales, owner_access boolean)
returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(s) - array['registered_by', 'voided_by'] || jsonb_build_object(
    'client_name', (select c.name from public.mvp_clients c where c.id = s.client_id),
    'commission_percent', case when owner_access then s.commission_percent end,
    'commission_amount', case when owner_access then s.commission_amount end
  );
$$;

create or replace function public.record_mvp_sale(
  p_id uuid, p_service_id integer, p_barber_id uuid, p_amount numeric, p_payment_method text, p_channel text,
  p_client_id uuid default null, p_promotion_id text default null, p_gold_eligible boolean default false
) returns setof jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.mvp_sales%rowtype;
  service public.mvp_services%rowtype;
  barber public.mvp_barbers%rowtype;
  promotion jsonb;
  promotion_id text := nullif(btrim(p_promotion_id), '');
  promotion_starts timestamptz;
  promotion_ends timestamptz;
  promotion_price numeric;
  gold_eligible boolean := coalesce(p_gold_eligible, false);
  sold_at timestamptz := statement_timestamp();
begin
  perform public.require_mvp_staff();
  if p_id is null then raise exception 'Sale ID required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text, 0));

  select s.* into saved from public.mvp_sales s where s.id = p_id;
  if saved.id is not null then
    if (saved.service_id, saved.barber_id, saved.amount, saved.payment_method, saved.channel,
        saved.client_id, saved.promotion_id, saved.gold_eligible) is distinct from
       (p_service_id, p_barber_id, p_amount, p_payment_method, p_channel,
        p_client_id, promotion_id, gold_eligible) then
      raise exception 'Sale ID already used' using errcode = '40001';
    end if;
    return next public.mvp_sale_summary(saved, public.is_mvp_owner());
    return;
  end if;

  if p_amount is null or p_amount < 0 or p_amount > 9999999999.99 or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid sale amount' using errcode = '22023';
  end if;
  if gold_eligible and (p_channel is distinct from 'web' or p_client_id is null) then
    raise exception 'Gold campaign requires a web visit with a customer' using errcode = '22023';
  end if;

  select s.* into service from public.mvp_services s where s.id = p_service_id and s.active for share;
  select b.* into barber from public.mvp_barbers b where b.id = p_barber_id and b.active for share;
  if service.id is null or barber.id is null then
    raise exception 'Service and barber must be active' using errcode = '22023';
  end if;

  if promotion_id is not null then
    select offer.value into promotion from public.site_content sc
      cross join lateral jsonb_array_elements(case when jsonb_typeof(sc.data->'offers') = 'array'
        then sc.data->'offers' else '[]'::jsonb end) offer(value)
      where sc.id = 1 and offer.value->>'id' = promotion_id
        and coalesce(offer.value->>'kind', 'promotion') = 'promotion'
        and offer.value->>'service' = p_service_id::text
      limit 1 for share of sc;
    begin
      promotion_starts := ((promotion->>'starts') || '-05:00')::timestamptz;
      promotion_ends := ((promotion->>'ends') || '-05:00')::timestamptz;
      promotion_price := (promotion->>'price')::numeric;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
      raise exception 'Invalid promotion' using errcode = '22023';
    end;
    if promotion_starts is null or promotion_ends is null or sold_at < promotion_starts or sold_at >= promotion_ends
      or promotion_price is distinct from p_amount or nullif(btrim(promotion->>'title'), '') is null then
      raise exception 'Promotion must be active for this service and amount' using errcode = '22023';
    end if;
  end if;

  insert into public.mvp_sales as s (
    id, client_id, service_id, barber_id, service_name, barber_name, amount, payment_method, channel,
    commission_percent, commission_amount, promotion_id, promotion_title, gold_eligible, created_at, registered_by
  ) values (
    p_id, p_client_id, service.id, barber.id, service.name, barber.name, p_amount, p_payment_method, p_channel,
    barber.commission_percent, round(p_amount * barber.commission_percent / 100, 2), promotion_id,
    promotion->>'title', gold_eligible, sold_at, auth.uid()
  ) returning s.* into saved;
  return next public.mvp_sale_summary(saved, public.is_mvp_owner());
end;
$$;

create or replace function public.void_mvp_sale(p_id uuid, p_reason text)
returns setof jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.mvp_sales%rowtype;
  reason text := nullif(btrim(p_reason), '');
begin
  perform public.require_mvp_owner();
  if reason is null or not char_length(reason) between 3 and 240 then
    raise exception 'Void reason required' using errcode = '22023';
  end if;

  select s.* into saved from public.mvp_sales s where s.id = p_id for update;
  if saved.id is null then raise exception 'Sale not found' using errcode = 'P0002'; end if;
  if saved.voided_at is null then
    update public.mvp_sales as s set voided_at = clock_timestamp(), void_reason = reason, voided_by = auth.uid()
      where s.id = p_id returning s.* into saved;
  elsif saved.void_reason is distinct from reason then
    raise exception 'Sale already voided' using errcode = '40001';
  end if;
  return next public.mvp_sale_summary(saved, true);
end;
$$;

create or replace function public.require_mvp_date_range(p_from date, p_to date)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_from > p_to or not isfinite(p_from) or not isfinite(p_to) then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;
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
  perform public.require_mvp_date_range(p_from, p_to);
  return query select public.mvp_sale_summary(s, owner_access) from public.mvp_sales s
    where (p_from is null or s.created_at >= (p_from::timestamp at time zone 'America/Guayaquil'))
      and (p_to is null or s.created_at < ((p_to + 1)::timestamp at time zone 'America/Guayaquil'))
      and (p_barber_id is null or s.barber_id = p_barber_id) and (p_client_id is null or s.client_id = p_client_id)
      and (coalesce(p_include_voided, true) or s.voided_at is null)
    order by s.created_at desc, s.id
    limit least(greatest(coalesce(p_limit, 100), 1), 250) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.get_mvp_client_history(p_client_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform public.require_mvp_staff();
  if not exists (select 1 from public.mvp_clients c where c.id = p_client_id) then
    raise exception 'Client not found' using errcode = 'P0002';
  end if;
  with valid_sales as materialized (
    select s.* from public.mvp_sales s where s.client_id = p_client_id and s.voided_at is null
  ), usual as (
    select s.barber_id, coalesce(max(b.name), max(s.barber_name)) as barber_name
    from valid_sales s left join public.mvp_barbers b on b.id = s.barber_id
    group by s.barber_id order by count(*) desc, max(s.created_at) desc, s.barber_id limit 1
  )
  select jsonb_build_object(
    'visits', count(*), 'last_visit', max(v.created_at), 'total_spent', coalesce(sum(v.amount), 0),
    'usual_barber_id', (select barber_id from usual), 'usual_barber', (select barber_name from usual),
    'services', (select coalesce(jsonb_agg(sale order by sale->>'created_at' desc, sale->>'id'), '[]'::jsonb)
      from public.get_mvp_sales(p_client_id => p_client_id) as history(sale))
  ) into result from valid_sales v;
  return result;
end;
$$;

create or replace function public.get_mvp_barbers()
returns table (id uuid, name text, active boolean, commission_percent numeric, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
begin
  perform public.require_mvp_staff();
  return query select b.id, b.name, b.active, case when owner_access then b.commission_percent end, b.created_at
    from public.mvp_barbers b where b.active or owner_access order by b.active desc, b.name, b.id;
end;
$$;

create or replace function public.save_mvp_barber(p_id uuid, p_name text, p_active boolean, p_commission_percent numeric)
returns setof public.mvp_barbers language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  if p_commission_percent is null or not p_commission_percent between 0 and 100
    or p_commission_percent <> round(p_commission_percent, 2) then
    raise exception 'Invalid commission' using errcode = '22023';
  end if;
  return query insert into public.mvp_barbers as b (id, name, active, commission_percent)
    values (p_id, nullif(btrim(p_name), ''), coalesce(p_active, true), p_commission_percent)
    on conflict (id) do update set name = excluded.name, active = excluded.active,
      commission_percent = excluded.commission_percent returning b.*;
end;
$$;

create or replace function public.get_mvp_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
  period_start timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  period_end timestamptz := (p_to + 1)::timestamp at time zone 'America/Guayaquil';
  result jsonb;
begin
  perform public.require_mvp_staff();
  perform public.require_mvp_date_range(p_from, p_to);
  if p_from is null or p_to is null then
    raise exception 'Both dates are required' using errcode = '22023';
  end if;

  with sales as materialized (
    select s.* from public.mvp_sales s
    where s.voided_at is null and s.created_at >= period_start and s.created_at < period_end
  ), client_activity as (
    select c.client_id, exists (
      select 1 from public.mvp_sales prior
      where prior.client_id = c.client_id and prior.voided_at is null and prior.created_at < period_start
    ) as returning
    from (select distinct s.client_id from sales s where s.client_id is not null) c
  ), by_day as (
    select (s.created_at at time zone 'America/Guayaquil')::date as date,
      sum(s.amount) as revenue, count(*) as services from sales s group by 1
  ), by_service as (
    select s.service_id, max(s.service_name) as name, count(*) as services, sum(s.amount) as revenue
    from sales s group by s.service_id
  ), by_barber as (
    select s.barber_id, coalesce(max(b.name), max(s.barber_name)) as name, count(*) as services,
      sum(s.amount) as revenue, case when owner_access then sum(s.commission_amount) end as commissions
    from sales s left join public.mvp_barbers b on b.id = s.barber_id group by s.barber_id
  ), by_channel as (
    select s.channel, count(*) as services, sum(s.amount) as revenue from sales s group by s.channel
  ), segments as (
    select c.interest, c.contact_opt_in, case
      when c.age is null then null when c.age < 18 then 'Menores de 18'
      when c.age < 25 then '18–24' when c.age < 35 then '25–34'
      when c.age < 45 then '35–44' when c.age < 55 then '45–54' else '55+'
    end as age_group
    from client_activity a join public.mvp_clients c on c.id = a.client_id
    where owner_access
  ), by_age as (
    select s.age_group as name, count(*) as clients from segments s where s.age_group is not null group by 1
  ), by_interest as (
    select lower(s.interest) as name, count(*) as clients from segments s where s.interest is not null
    group by 1 order by 2 desc, 1 limit 15
  ), by_promotion as (
    select s.promotion_title as name, count(*) as services from sales s
    where owner_access and s.promotion_id is not null group by 1
  )
  select jsonb_build_object(
    'revenue', coalesce(sum(s.amount), 0), 'services', count(*),
    'new_clients', (select count(*) from client_activity c where not c.returning),
    'returning_clients', (select count(*) from client_activity c where c.returning),
    'average_ticket', coalesce(round(avg(s.amount), 2), 0),
    'commissions', case when owner_access then coalesce(sum(s.commission_amount), 0) end,
    'after_commission', case when owner_access then coalesce(sum(s.amount - s.commission_amount), 0) end,
    'by_day', (select coalesce(jsonb_agg(d order by d.date), '[]') from by_day d),
    'by_service', (select coalesce(jsonb_agg(v order by v.services desc, v.name, v.service_id), '[]') from by_service v),
    'by_barber', (select coalesce(jsonb_agg(b order by b.revenue desc, b.name, b.barber_id), '[]') from by_barber b),
    'by_channel', (select coalesce(jsonb_agg(c order by c.services desc, c.channel), '[]') from by_channel c),
    'contactable_clients', case when owner_access then (select count(*) from segments s where s.contact_opt_in) end,
    'by_age', (select coalesce(jsonb_agg(a order by a.name), '[]') from by_age a),
    'by_interest', (select coalesce(jsonb_agg(i order by i.clients desc, i.name), '[]') from by_interest i),
    'by_promotion', (select coalesce(jsonb_agg(p order by p.services desc, p.name), '[]') from by_promotion p)
  ) into result from sales s;
  return result;
end;
$$;

revoke all on function
  public.require_mvp_staff(), public.require_mvp_owner(), public.require_mvp_date_range(date,date),
  public.mvp_sale_summary(public.mvp_sales,boolean)
from public, anon, authenticated;

revoke all on function
  public.save_mvp_client(uuid,text,text,boolean,text,integer,text,timestamptz), public.search_mvp_clients(text,integer),
  public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean), public.void_mvp_sale(uuid,text),
  public.get_mvp_sales(date,date,uuid,uuid,boolean,integer,integer), public.get_mvp_client_history(uuid),
  public.get_mvp_barbers(), public.save_mvp_barber(uuid,text,boolean,numeric), public.get_mvp_dashboard(date,date)
from public, anon, authenticated;

grant execute on function
  public.save_mvp_client(uuid,text,text,boolean,text,integer,text,timestamptz), public.search_mvp_clients(text,integer),
  public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean), public.void_mvp_sale(uuid,text),
  public.get_mvp_sales(date,date,uuid,uuid,boolean,integer,integer), public.get_mvp_client_history(uuid),
  public.get_mvp_barbers(), public.save_mvp_barber(uuid,text,boolean,numeric), public.get_mvp_dashboard(date,date)
to authenticated;

commit;
