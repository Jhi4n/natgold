-- Apply after panel-operaciones.sql. Keep the current public campaign URL and prior participation records.
begin;

alter table public.gold_campaign add column if not exists cycle_id uuid not null default gen_random_uuid();
alter table public.gold_campaign add column if not exists ended_at timestamptz;
alter table public.gold_campaign add column if not exists ended_by uuid references auth.users(id) on delete set null;
alter table public.gold_campaign add column if not exists closing_count integer check (closing_count >= 0);

update public.gold_campaign
set ended_at = rewarded_at, ended_by = rewarded_by, closing_count = target
where rewarded_at is not null and ended_at is null;

alter table public.gold_campaign_entries add column if not exists cycle_id uuid;
alter table public.gold_campaign_entries add column if not exists client_id uuid references public.mvp_clients(id);

update public.gold_campaign_entries e set cycle_id = c.cycle_id, client_id = s.client_id
from public.gold_campaign c cross join public.mvp_sales s
where c.id = 1 and s.id = e.sale_id and (e.cycle_id is null or e.client_id is null);

alter table public.gold_campaign_entries alter column cycle_id set not null;
alter table public.gold_campaign_entries alter column client_id set not null;
create index if not exists gold_campaign_entries_cycle_idx on public.gold_campaign_entries (cycle_id, position);
create index if not exists gold_campaign_entries_client_idx on public.gold_campaign_entries (cycle_id, client_id);

create table if not exists public.gold_campaign_archive (
  cycle_id uuid primary key,
  target integer not null check (target > 0),
  prize text not null,
  terms text not null,
  approved_at timestamptz not null,
  approved_by uuid references auth.users(id) on delete set null,
  ended_at timestamptz not null,
  ended_by uuid references auth.users(id) on delete set null,
  valid_visits integer not null check (valid_visits >= 0),
  rewarded_at timestamptz,
  rewarded_by uuid references auth.users(id) on delete set null,
  winner_sale_id uuid references public.mvp_sales(id),
  check ((rewarded_at is null) = (winner_sale_id is null))
);

alter table public.gold_campaign_archive enable row level security;
revoke all on public.gold_campaign_archive from public, anon, authenticated;

create or replace function public.gold_campaign_progress(p_target integer)
returns table (valid_visits integer, winning_sale_id uuid)
language sql stable security definer set search_path = '' as $$
  with eligible as materialized (
    select distinct on (e.client_id) e.position,e.sale_id
    from public.gold_campaign c join public.gold_campaign_entries e on e.cycle_id = c.cycle_id
    join public.mvp_sales s on s.id = e.sale_id
    where c.id = 1 and s.voided_at is null and s.gold_eligible and s.channel = 'web' and s.client_id = e.client_id
    order by e.client_id,e.position
  )
  select (select count(*)::integer from eligible),
    (select e.sale_id from eligible e where p_target is not null order by e.position offset (p_target - 1) limit 1);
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
  if campaign.approved_at is null or campaign.ended_at is not null or new.created_at < campaign.approved_at then
    return new;
  end if;
  if exists (
    select from public.gold_campaign_entries e join public.mvp_sales s on s.id = e.sale_id
    where e.cycle_id = campaign.cycle_id and e.client_id = new.client_id and s.voided_at is null
  ) then
    return new;
  end if;
  if (select p.valid_visits from public.gold_campaign_progress(campaign.target) p) < campaign.target then
    insert into public.gold_campaign_entries (cycle_id,client_id,sale_id) values (campaign.cycle_id,new.client_id,new.id);
  end if;
  return new;
end;
$$;

create or replace function public.lock_gold_campaign_on_void()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.gold_campaign c where c.id = 1 and exists (
    select from public.gold_campaign_entries e where e.sale_id = new.id and e.cycle_id = c.cycle_id
  ) for update;
  return new;
end;
$$;

create or replace function public.get_public_gold_campaign()
returns table (status text, valid_visits integer, target integer, prize text, terms text)
language sql stable security definer set search_path = '' as $$
  select case when p.winning_sale_id is null then 'active' else 'goal_reached' end,
    p.valid_visits,c.target,c.prize,c.terms
  from public.gold_campaign c cross join lateral public.gold_campaign_progress(c.target) p
  where c.id = 1 and c.approved_at is not null and c.ended_at is null;
$$;

create or replace function public.record_gold_campaign_reward(p_winner_sale_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  campaign public.gold_campaign%rowtype;
  winner uuid;
  tally integer;
  closed_at timestamptz := clock_timestamp();
begin
  perform public.require_mvp_owner();
  select * into campaign from public.gold_campaign c where c.id = 1 for update;
  if p_winner_sale_id is null or campaign.approved_at is null then return false; end if;
  if campaign.rewarded_at is not null then return campaign.winner_sale_id = p_winner_sale_id; end if;
  if campaign.ended_at is not null then return false; end if;
  select p.winning_sale_id,p.valid_visits into winner,tally from public.gold_campaign_progress(campaign.target) p;
  if winner is distinct from p_winner_sale_id then return false; end if;
  update public.gold_campaign c set winner_sale_id = winner,rewarded_at = closed_at,rewarded_by = auth.uid(),
    ended_at = closed_at,ended_by = auth.uid(),closing_count = tally,revision = c.revision + 1 where c.id = 1;
  return found;
end;
$$;

create or replace function public.end_gold_campaign(p_revision integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  campaign public.gold_campaign%rowtype;
  winner uuid;
  tally integer;
begin
  perform public.require_mvp_owner();
  select * into campaign from public.gold_campaign c where c.id = 1 for update;
  if campaign.revision is distinct from p_revision or campaign.approved_at is null or campaign.ended_at is not null then
    return false;
  end if;
  select p.winning_sale_id,p.valid_visits into winner,tally from public.gold_campaign_progress(campaign.target) p;
  if winner is not null then return false; end if;
  update public.gold_campaign c set ended_at = clock_timestamp(),ended_by = auth.uid(),closing_count = tally,
    revision = c.revision + 1 where c.id = 1;
  return found;
end;
$$;

create or replace function public.restart_gold_campaign(p_revision integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  campaign public.gold_campaign%rowtype;
begin
  perform public.require_mvp_owner();
  select * into campaign from public.gold_campaign c where c.id = 1 for update;
  if campaign.revision is distinct from p_revision or campaign.ended_at is null then return false; end if;
  insert into public.gold_campaign_archive (
    cycle_id,target,prize,terms,approved_at,approved_by,ended_at,ended_by,valid_visits,rewarded_at,rewarded_by,winner_sale_id
  ) values (
    campaign.cycle_id,campaign.target,campaign.prize,campaign.terms,campaign.approved_at,campaign.approved_by,
    campaign.ended_at,campaign.ended_by,campaign.closing_count,campaign.rewarded_at,campaign.rewarded_by,campaign.winner_sale_id
  );
  update public.gold_campaign c set cycle_id = gen_random_uuid(),approved_at = null,approved_by = null,
    ended_at = null,ended_by = null,closing_count = null,rewarded_at = null,rewarded_by = null,winner_sale_id = null,
    revision = c.revision + 1 where c.id = 1;
  return found;
end;
$$;

create or replace function public.get_gold_campaign_console()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  return (
    select jsonb_build_object(
      'revision',c.revision,'cycle_id',c.cycle_id,'target',c.target,'prize',c.prize,'terms',c.terms,
      'approved_at',c.approved_at,'ended_at',c.ended_at,'rewarded_at',c.rewarded_at,
      'valid_visits',coalesce(c.closing_count,p.valid_visits),'winner_sale_id',s.id,
      'winner_client_id',s.client_id,'winner_name',cl.name,
      'archive', (select coalesce(jsonb_agg(jsonb_build_object(
        'cycle_id',a.cycle_id,'prize',a.prize,'approved_at',a.approved_at,'ended_at',a.ended_at,
        'target',a.target,'valid_visits',a.valid_visits,'rewarded_at',a.rewarded_at,'winner_name',client.name
      ) order by a.ended_at desc,a.cycle_id),'[]') from public.gold_campaign_archive a
        left join public.mvp_sales sale on sale.id = a.winner_sale_id
        left join public.mvp_clients client on client.id = sale.client_id)
    )
    from public.gold_campaign c cross join lateral public.gold_campaign_progress(c.target) p
    left join public.mvp_sales s on s.id = coalesce(c.winner_sale_id,case when c.ended_at is null then p.winning_sale_id end)
    left join public.mvp_clients cl on cl.id = s.client_id where c.id = 1
  );
end;
$$;

create or replace function public.get_gold_campaign_history(p_cycle_id uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  return (
    with entries as materialized (
      select e.position,coalesce(s.order_id,s.id) as order_id,s.created_at,s.voided_at,c.name as client_name,
        s.id = coalesce(current_cycle.winner_sale_id,archived.winner_sale_id) as rewarded,
        case when s.voided_at is null then row_number() over (partition by e.client_id,(s.voided_at is null) order by e.position) end as customer_position
      from public.gold_campaign_entries e
      join public.mvp_sales s on s.id = e.sale_id join public.mvp_clients c on c.id = e.client_id
      left join public.gold_campaign current_cycle on current_cycle.cycle_id = e.cycle_id
      left join public.gold_campaign_archive archived on archived.cycle_id = e.cycle_id
      where e.cycle_id = p_cycle_id
    ), page as (
      select * from entries order by position desc limit 30 offset greatest(coalesce(p_offset,0),0)
    )
    select jsonb_build_object('total',(select count(*) from entries),
      'entries',(select coalesce(jsonb_agg(to_jsonb(p) order by p.position desc),'[]') from page p))
  );
end;
$$;

revoke all on function public.get_gold_campaign_console(),public.get_gold_campaign_history(uuid,integer),
  public.end_gold_campaign(integer),public.restart_gold_campaign(integer) from public,anon,authenticated;
grant execute on function public.get_gold_campaign_console(),public.get_gold_campaign_history(uuid,integer),
  public.end_gold_campaign(integer),public.restart_gold_campaign(integer) to authenticated;

commit;
