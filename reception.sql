-- Run in the Supabase SQL editor. Create the staff account in Authentication first.
begin;

create table if not exists public.reception_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.reception_staff enable row level security;
revoke all on public.reception_staff from public, anon, authenticated;
grant select on public.reception_staff to authenticated;
drop policy if exists "Reception staff can check their membership" on public.reception_staff;
create policy "Reception staff can check their membership" on public.reception_staff
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.reception_visits (
  id uuid primary key,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  name text check (char_length(name) between 1 and 120),
  phone text check (phone ~ '^\+?[0-9]{7,15}$'),
  age integer check (age between 1 and 120),
  service text check (char_length(service) between 1 and 80),
  interest text check (char_length(interest) between 1 and 120),
  channel text check (char_length(channel) between 1 and 80),
  campaign text check (char_length(campaign) between 1 and 120),
  visit_type text check (char_length(visit_type) between 1 and 80),
  contact_opt_in boolean,
  check (contact_opt_in is not true or phone is not null)
);

create index if not exists reception_visits_created_at_idx on public.reception_visits (created_at desc);
alter table public.reception_visits enable row level security;
revoke all on public.reception_visits from public, anon, authenticated;
grant select on public.reception_visits to authenticated;
drop policy if exists "Reception staff can read visits" on public.reception_visits;
create policy "Reception staff can read visits" on public.reception_visits
  for select to authenticated using (
    exists (select 1 from public.reception_staff where user_id = (select auth.uid()))
  );

create or replace function public.require_reception_staff()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.reception_staff where user_id = (select auth.uid())) then
    raise exception 'Reception access required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.save_reception_visit(
  p_id uuid,
  p_name text default null,
  p_phone text default null,
  p_age integer default null,
  p_service text default null,
  p_interest text default null,
  p_channel text default null,
  p_campaign text default null,
  p_visit_type text default null,
  p_contact_opt_in boolean default null,
  p_expected_updated_at timestamptz default null
) returns setof public.reception_visits language plpgsql security definer set search_path = '' as $$
declare
  draft public.reception_visits%rowtype;
  saved public.reception_visits%rowtype;
begin
  perform public.require_reception_staff();

  draft.id := p_id;
  draft.name := nullif(btrim(p_name), '');
  draft.phone := nullif(regexp_replace(p_phone, '[[:space:]().-]', '', 'g'), '');
  draft.age := p_age;
  draft.service := nullif(btrim(p_service), '');
  draft.interest := nullif(btrim(p_interest), '');
  draft.channel := nullif(btrim(p_channel), '');
  draft.campaign := nullif(btrim(p_campaign), '');
  draft.visit_type := nullif(btrim(p_visit_type), '');
  draft.contact_opt_in := p_contact_opt_in;

  if p_expected_updated_at is null then
    insert into public.reception_visits as v (id, name, phone, age, service, interest, channel, campaign, visit_type, contact_opt_in)
      values (draft.id, draft.name, draft.phone, draft.age, draft.service, draft.interest,
        draft.channel, draft.campaign, draft.visit_type, draft.contact_opt_in)
      on conflict (id) do nothing
      returning v.* into saved;
  else
    update public.reception_visits as v
      set name = draft.name, phone = draft.phone, age = draft.age, service = draft.service,
          interest = draft.interest, channel = draft.channel, campaign = draft.campaign,
          visit_type = draft.visit_type, contact_opt_in = draft.contact_opt_in,
          updated_at = greatest(clock_timestamp(), v.updated_at + interval '1 microsecond')
      where v.id = draft.id and v.updated_at = p_expected_updated_at
      returning v.* into saved;
  end if;

  if saved.id is null then
    -- The previous write may have succeeded even if its response was lost.
    select v.* into saved from public.reception_visits v where v.id = draft.id and
      (v.name, v.phone, v.age, v.service, v.interest, v.channel, v.campaign, v.visit_type, v.contact_opt_in)
      is not distinct from
      (draft.name, draft.phone, draft.age, draft.service, draft.interest, draft.channel,
        draft.campaign, draft.visit_type, draft.contact_opt_in);
  end if;

  if saved.id is null then
    raise exception 'Reception visit changed' using errcode = '40001';
  end if;
  return next saved;
end;
$$;

create or replace function public.get_reception_metrics(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  summary jsonb;
begin
  perform public.require_reception_staff();

  if p_to < p_from or not isfinite(p_from) or not isfinite(p_to) then
    raise exception 'Invalid reception date range' using errcode = '22023';
  end if;

  with visits as materialized (
    select v.* from public.reception_visits v
    where (p_from is null or v.created_at >= (p_from::timestamp at time zone 'America/Guayaquil'))
      and (p_to is null or v.created_at < ((p_to + 1)::timestamp at time zone 'America/Guayaquil'))
  ), totals as (
    select count(*) as total, count(phone) as with_phone, count(*) filter (where contact_opt_in) as contact_opt_in
    from visits
  ), segments as (
    select segment.dimension, segment.label, count(*) as total
    from visits v
    cross join lateral (values
      ('by_age', case
        when v.age <= 17 then '1–17'
        when v.age <= 24 then '18–24'
        when v.age <= 34 then '25–34'
        when v.age <= 44 then '35–44'
        when v.age <= 54 then '45–54'
        when v.age <= 64 then '55–64'
        when v.age is not null then '65+'
      end),
      ('by_service', v.service), ('by_interest', v.interest), ('by_channel', v.channel),
      ('by_campaign', v.campaign), ('by_visit_type', v.visit_type)
    ) segment(dimension, label)
    where segment.label is not null
    group by segment.dimension, segment.label
  ), metrics_by_dimension as (
    select dimension, jsonb_agg(jsonb_build_object('label', label, 'count', total) order by total desc, label) as entries
    from segments group by dimension
  )
  select jsonb_build_object(
    'total', t.total, 'with_phone', t.with_phone, 'contact_opt_in', t.contact_opt_in,
    'by_age', '[]'::jsonb, 'by_service', '[]'::jsonb, 'by_interest', '[]'::jsonb,
    'by_channel', '[]'::jsonb, 'by_campaign', '[]'::jsonb, 'by_visit_type', '[]'::jsonb
  ) || coalesce((select jsonb_object_agg(d.dimension, d.entries) from metrics_by_dimension d), '{}'::jsonb)
  into summary from totals t;

  return summary;
end;
$$;

revoke all on function public.require_reception_staff() from public, anon, authenticated;
revoke all on function public.save_reception_visit(uuid, text, text, integer, text, text, text, text, text, boolean, timestamptz)
  from public, anon, authenticated;
revoke all on function public.get_reception_metrics(date, date) from public, anon, authenticated;
grant execute on function public.save_reception_visit(uuid, text, text, integer, text, text, text, text, text, boolean, timestamptz)
  to authenticated;
grant execute on function public.get_reception_metrics(date, date) to authenticated;

commit;

-- Authorize each receptionist with their UUID from Authentication.
-- insert into public.reception_staff (user_id) values ('RECEPTION_USER_UUID') on conflict do nothing;
