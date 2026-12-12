-- Run after mvp.sql. The campaign starts empty and is only published by its owner.
begin;

create table if not exists public.gold_campaign (
  id integer primary key check (id = 1),
  revision integer not null default 0,
  target integer check (target > 0),
  prize text check (char_length(btrim(prize)) between 1 and 160),
  terms text check (char_length(btrim(terms)) between 1 and 1600),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  rewarded_at timestamptz,
  rewarded_by uuid references auth.users(id) on delete set null,
  winner_sale_id uuid references public.mvp_sales(id),
  check (approved_at is null or (target is not null and prize is not null and terms is not null)),
  check ((rewarded_at is null) = (winner_sale_id is null)),
  check (rewarded_at is null or approved_at is not null)
);

insert into public.gold_campaign (id) values (1) on conflict (id) do nothing;

create table if not exists public.gold_campaign_entries (
  position bigint generated always as identity primary key,
  sale_id uuid not null unique references public.mvp_sales(id)
);

alter table public.gold_campaign enable row level security;
alter table public.gold_campaign_entries enable row level security;
revoke all on public.gold_campaign, public.gold_campaign_entries from public, anon, authenticated;

-- Ordinal is assigned under the campaign lock, when a physical service is validated.
create or replace function public.gold_campaign_progress(p_target integer)
returns table (valid_visits integer, winning_sale_id uuid)
language sql stable security definer set search_path = '' as $$
  with eligible as materialized (
    select e.position, e.sale_id
    from public.gold_campaign_entries e
    join public.mvp_sales s on s.id = e.sale_id
    where s.voided_at is null and s.gold_eligible and s.channel = 'web' and s.client_id is not null
  )
  select (select count(*)::integer from eligible),
         (select e.sale_id from eligible e where p_target is not null
          order by e.position offset (p_target - 1) limit 1);
$$;

create or replace function public.capture_gold_campaign_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  campaign public.gold_campaign%rowtype;
begin
  if not new.gold_eligible or new.channel <> 'web' or new.client_id is null then
    return new;
  end if;

  select * into campaign from public.gold_campaign c where c.id = 1 for update;
  if campaign.approved_at is null or campaign.rewarded_at is not null or new.created_at < campaign.approved_at then
    return new;
  end if;

  if (select p.valid_visits from public.gold_campaign_progress(campaign.target) p) < campaign.target then
    insert into public.gold_campaign_entries (sale_id) values (new.id);
  end if;
  return new;
end;
$$;

create or replace function public.lock_gold_campaign_on_void()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.gold_campaign_entries e where e.sale_id = new.id) then
    perform 1 from public.gold_campaign c where c.id = 1 for update;
  end if;
  return new;
end;
$$;

drop trigger if exists mvp_capture_gold_entry on public.mvp_sales;
create trigger mvp_capture_gold_entry after insert on public.mvp_sales
for each row when (new.gold_eligible) execute function public.capture_gold_campaign_entry();

drop trigger if exists mvp_lock_gold_on_void on public.mvp_sales;
create trigger mvp_lock_gold_on_void after update of voided_at on public.mvp_sales
for each row when (old.voided_at is distinct from new.voided_at) execute function public.lock_gold_campaign_on_void();

create or replace function public.get_public_gold_campaign()
returns table (status text, valid_visits integer, target integer, prize text, terms text)
language sql stable security definer set search_path = '' as $$
  select case when p.winning_sale_id is null then 'active' else 'goal_reached' end,
         p.valid_visits, c.target, c.prize, c.terms
  from public.gold_campaign c
  cross join lateral public.gold_campaign_progress(c.target) p
  where c.id = 1 and c.approved_at is not null and c.rewarded_at is null;
$$;

create or replace function public.get_gold_campaign_owner()
returns table (
  revision integer, target integer, prize text, terms text, approved_at timestamptz,
  valid_visits integer, winner_sale_id uuid, winner_client_id uuid, winner_name text, rewarded_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_mvp_owner(), false) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  return query
    select c.revision, c.target, c.prize, c.terms, c.approved_at, p.valid_visits,
           s.id, s.client_id, client.name, c.rewarded_at
    from public.gold_campaign c
    cross join lateral public.gold_campaign_progress(c.target) p
    left join public.mvp_sales s on s.id = coalesce(c.winner_sale_id, p.winning_sale_id)
    left join public.mvp_clients client on client.id = s.client_id
    where c.id = 1;
end;
$$;

create or replace function public.save_gold_campaign_draft(p_revision integer, p_target integer, p_prize text, p_terms text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_mvp_owner(), false) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  if p_target is null or p_target < 1 or coalesce(char_length(btrim(p_prize)), 0) not between 1 and 160
      or coalesce(char_length(btrim(p_terms)), 0) not between 1 and 1600 then
    raise exception 'Invalid gold campaign settings' using errcode = '22023';
  end if;

  update public.gold_campaign c set target = p_target, prize = btrim(p_prize), terms = btrim(p_terms), revision = c.revision + 1
  where c.id = 1 and c.revision = p_revision and c.approved_at is null;
  return found;
end;
$$;

create or replace function public.approve_gold_campaign(p_revision integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_mvp_owner(), false) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  update public.gold_campaign c set approved_at = clock_timestamp(), approved_by = (select auth.uid()), revision = c.revision + 1
  where c.id = 1 and c.revision = p_revision and c.approved_at is null
    and c.target is not null and c.prize is not null and c.terms is not null;
  return found;
end;
$$;

create or replace function public.record_gold_campaign_reward(p_winner_sale_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  campaign public.gold_campaign%rowtype;
  winner uuid;
begin
  if not coalesce(public.is_mvp_owner(), false) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  select * into campaign from public.gold_campaign c where c.id = 1 for update;
  if p_winner_sale_id is null or campaign.approved_at is null then return false; end if;
  if campaign.rewarded_at is not null then return campaign.winner_sale_id = p_winner_sale_id; end if;

  select p.winning_sale_id into winner from public.gold_campaign_progress(campaign.target) p;
  if winner is distinct from p_winner_sale_id then return false; end if;

  update public.gold_campaign c set winner_sale_id = winner, rewarded_at = clock_timestamp(),
    rewarded_by = (select auth.uid()), revision = c.revision + 1 where c.id = 1;
  return found;
end;
$$;

revoke all on function public.gold_campaign_progress(integer) from public, anon, authenticated;
revoke all on function public.capture_gold_campaign_entry() from public, anon, authenticated;
revoke all on function public.lock_gold_campaign_on_void() from public, anon, authenticated;
revoke all on function public.get_public_gold_campaign() from public, anon, authenticated;
revoke all on function public.get_gold_campaign_owner() from public, anon, authenticated;
revoke all on function public.save_gold_campaign_draft(integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.approve_gold_campaign(integer) from public, anon, authenticated;
revoke all on function public.record_gold_campaign_reward(uuid) from public, anon, authenticated;

grant execute on function public.get_public_gold_campaign() to anon, authenticated;
grant execute on function public.get_gold_campaign_owner() to authenticated;
grant execute on function public.save_gold_campaign_draft(integer, integer, text, text) to authenticated;
grant execute on function public.approve_gold_campaign(integer) to authenticated;
grant execute on function public.record_gold_campaign_reward(uuid) to authenticated;

commit;
