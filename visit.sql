-- Run in the Supabase SQL editor after content.sql.
begin;

create table if not exists public.campaign_owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.campaign_owners enable row level security;
revoke all on public.campaign_owners from public, anon, authenticated;
grant select on public.campaign_owners to authenticated;
drop policy if exists "Owners can check campaign access" on public.campaign_owners;
create policy "Owners can check campaign access" on public.campaign_owners
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.visit_campaign (
  id integer primary key check (id = 1),
  campaign_id uuid not null default gen_random_uuid(),
  revision integer not null default 0,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 500),
  starts_at timestamptz,
  ends_at timestamptz,
  approved_at timestamptz,
  published_at timestamptz,
  check (starts_at is null or isfinite(starts_at)),
  check (ends_at is null or isfinite(ends_at)),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);

insert into public.visit_campaign (id, title, description) values (
  1,
  '¿No sabes qué corte te queda mejor?',
  'Menciona que vienes desde nuestra página web y recibe una asesoría personalizada de estilo gratuita.'
) on conflict (id) do nothing;

alter table public.visit_campaign enable row level security;
revoke all on public.visit_campaign from public, anon, authenticated;
grant select on public.visit_campaign to authenticated;
drop policy if exists "Owners can read the draft" on public.visit_campaign;
create policy "Owners can read the draft" on public.visit_campaign
  for select to authenticated using (
    exists (select 1 from public.campaign_owners where user_id = (select auth.uid()))
  );

create table if not exists public.visit_campaign_events (
  campaign_id uuid not null,
  event text not null check (event in ('view', 'directions', 'whatsapp', 'redemption')),
  event_id uuid not null,
  primary key (campaign_id, event, event_id)
);

alter table public.visit_campaign_events enable row level security;
revoke all on public.visit_campaign_events from public, anon, authenticated;

create or replace function public.require_campaign_owner()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.campaign_owners where user_id = (select auth.uid())) then
    raise exception 'Campaign owner required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.get_active_visit_campaign()
returns table (campaign_id uuid, title text, description text)
language sql stable security definer set search_path = '' as $$
  select c.campaign_id, c.title, c.description
  from public.visit_campaign c
  where c.id = 1
    and c.approved_at is not null
    and (c.starts_at is null or c.starts_at <= now())
    and (c.ends_at is null or c.ends_at > now());
$$;

create or replace function public.save_visit_campaign(
  p_revision integer, p_title text, p_description text, p_starts_at timestamptz, p_ends_at timestamptz
) returns setof public.visit_campaign language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_campaign_owner();
  return query update public.visit_campaign as c
    set title = btrim(p_title), description = btrim(p_description),
        starts_at = p_starts_at, ends_at = p_ends_at, approved_at = null, published_at = null,
        campaign_id = gen_random_uuid(), revision = c.revision + 1
    where c.id = 1 and c.revision = p_revision
    returning c.*;
end;
$$;

create or replace function public.set_visit_campaign_approval(p_revision integer, p_approved boolean)
returns setof public.visit_campaign language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_campaign_owner();
  return query update public.visit_campaign as c
    set approved_at = case when p_approved then now() end,
        published_at = case when p_approved then coalesce(c.published_at, now()) else c.published_at end,
        revision = c.revision + 1
    where c.id = 1 and c.revision = p_revision
      and (not p_approved or c.ends_at is null or c.ends_at > now())
    returning c.*;
end;
$$;

create or replace function public.record_visit_campaign_event(p_campaign_id uuid, p_event text, p_event_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_event is null or p_event not in ('view', 'directions', 'whatsapp') or p_event_id is null
     or not exists (select 1 from public.get_active_visit_campaign() c where c.campaign_id = p_campaign_id) then
    return false;
  end if;
  insert into public.visit_campaign_events (campaign_id, event, event_id)
    values (p_campaign_id, p_event, p_event_id) on conflict do nothing;
  return true;
end;
$$;

create or replace function public.record_visit_redemption(p_campaign_id uuid, p_event_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_campaign_owner();
  if p_event_id is null or not exists (
    select 1 from public.visit_campaign c where c.campaign_id = p_campaign_id and c.published_at is not null
      and (c.starts_at is null or c.starts_at <= now())
  ) then
    return false;
  end if;
  insert into public.visit_campaign_events (campaign_id, event, event_id)
    values (p_campaign_id, 'redemption', p_event_id) on conflict do nothing;
  return true;
end;
$$;

create or replace function public.get_visit_campaign_metrics(p_campaign_id uuid)
returns table (event text, total bigint) language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_campaign_owner();
  return query select e.event, count(*) from public.visit_campaign_events e
    where p_campaign_id is null or e.campaign_id = p_campaign_id group by e.event;
end;
$$;

revoke all on function public.require_campaign_owner() from public, anon, authenticated;
revoke all on function public.get_active_visit_campaign() from public, anon, authenticated;
revoke all on function public.save_visit_campaign(integer, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.set_visit_campaign_approval(integer, boolean) from public, anon, authenticated;
revoke all on function public.record_visit_campaign_event(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.record_visit_redemption(uuid, uuid) from public, anon, authenticated;
revoke all on function public.get_visit_campaign_metrics(uuid) from public, anon, authenticated;

grant execute on function public.get_active_visit_campaign() to anon, authenticated;
grant execute on function public.record_visit_campaign_event(uuid, text, uuid) to anon, authenticated;
grant execute on function public.save_visit_campaign(integer, text, text, timestamptz, timestamptz) to authenticated;
grant execute on function public.set_visit_campaign_approval(integer, boolean) to authenticated;
grant execute on function public.record_visit_redemption(uuid, uuid) to authenticated;
grant execute on function public.get_visit_campaign_metrics(uuid) to authenticated;

commit;

-- Assign the owner explicitly using their UUID from Authentication.
-- insert into public.campaign_owners (user_id) values ('OWNER_USER_UUID');
