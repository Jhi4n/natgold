-- Apply after panel-operaciones.sql.
begin;

alter table public.mvp_loyalty_cards add column if not exists qr_activated_at timestamptz;

create or replace function public.claim_mvp_loyalty_card(p_code text,p_token text,p_mirror_qr boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare code_value text:=lower(regexp_replace(p_code,'[[:space:]-]','','g'));
  client_key uuid;
begin
  if code_value is null or p_token is null or code_value !~ '^[a-f0-9]{32}$' or p_token !~ '^[a-f0-9]{64}$' then
    return false;
  end if;
  delete from public.mvp_loyalty_codes
    where code_hash=sha256(convert_to(code_value,'UTF8')) and expires_at>statement_timestamp()
    returning client_id into client_key;
  if not found then return false; end if;
  insert into public.mvp_loyalty_cards as card(client_id,token_hash,qr_activated_at)
  values(client_key,sha256(convert_to(p_token,'UTF8')),case when p_mirror_qr then statement_timestamp() end)
  on conflict(client_id) do update set token_hash=excluded.token_hash,
    qr_activated_at=coalesce(card.qr_activated_at,excluded.qr_activated_at);
  return true;
end;
$$;

create or replace function public.claim_mvp_loyalty_card(p_code text,p_token text)
returns boolean language sql security definer set search_path = '' as $$
  select public.claim_mvp_loyalty_card(p_code,p_token,false);
$$;

revoke all on function public.claim_mvp_loyalty_card(text,text,boolean) from public,anon,authenticated;
grant execute on function public.claim_mvp_loyalty_card(text,text,boolean) to anon,authenticated;

create table if not exists public.mvp_loyalty_reward_settings (
  id boolean primary key default true check (id),
  revision integer not null default 0,
  enabled boolean not null default false,
  paid_services integer not null default 7 check (paid_services between 1 and 20),
  reward_label text check (char_length(btrim(reward_label)) between 1 and 160),
  service_id integer references public.mvp_services(id),
  cycle_id uuid not null default gen_random_uuid(),
  started_at timestamptz,
  check (not enabled or (reward_label is not null and started_at is not null))
);
insert into public.mvp_loyalty_reward_settings(id) values (true) on conflict do nothing;

create table if not exists public.mvp_loyalty_rewards (
  id uuid primary key,
  client_id uuid not null references public.mvp_clients(id),
  cycle_id uuid not null,
  redeemed_at timestamptz not null default statement_timestamp(),
  paid_services integer not null check (paid_services > 0),
  ordinal integer not null check (ordinal > 0),
  reward_label text not null,
  redeemed_by uuid references auth.users(id) on delete set null,
  unique (client_id,cycle_id,ordinal)
);
create index if not exists mvp_loyalty_rewards_period_idx on public.mvp_loyalty_rewards(redeemed_at);
alter table public.mvp_loyalty_reward_settings enable row level security;
alter table public.mvp_loyalty_rewards enable row level security;
revoke all on public.mvp_loyalty_reward_settings,public.mvp_loyalty_rewards from public,anon,authenticated;

create or replace function public.get_mvp_loyalty_reward_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  return (select to_jsonb(s)-array['id','cycle_id'] from public.mvp_loyalty_reward_settings s where s.id);
end;
$$;

create or replace function public.save_mvp_loyalty_reward_settings(
  p_revision integer,p_enabled boolean,p_paid integer,p_label text,p_service integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  if p_enabled is null or p_paid is null or p_paid not between 1 and 20
    or (p_enabled and nullif(btrim(p_label),'') is null)
    or (p_service is not null and not exists(select 1 from public.mvp_services s where s.id=p_service))
  then raise exception 'Invalid reward settings' using errcode='22023'; end if;
  update public.mvp_loyalty_reward_settings s set revision=s.revision+1,enabled=p_enabled,
    paid_services=p_paid,reward_label=nullif(btrim(p_label),''),service_id=p_service,
    cycle_id=case when (p_paid,p_service) is distinct from (s.paid_services,s.service_id) then gen_random_uuid() else s.cycle_id end,
    started_at=case when s.started_at is null and p_enabled then statement_timestamp()
      when (p_paid,p_service) is distinct from (s.paid_services,s.service_id) and s.started_at is not null then statement_timestamp()
      else s.started_at end
  where s.id and s.revision=p_revision;
  if not found then raise exception 'Reward settings changed' using errcode='40001'; end if;
  return public.get_mvp_loyalty_reward_settings();
end;
$$;

create or replace function public.mvp_loyalty_progress(p_client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with program as (
    select s.*, (
      select count(distinct coalesce(v.order_id,v.id)) from public.mvp_sales v
      where v.client_id=p_client and v.voided_at is null and v.amount>0
        and v.created_at>=s.started_at and (s.service_id is null or v.service_id=s.service_id)
    ) as paid, (
      select count(*) from public.mvp_loyalty_rewards r where r.client_id=p_client and r.cycle_id=s.cycle_id
    ) as redeemed
    from public.mvp_loyalty_reward_settings s where s.id
  )
  select jsonb_build_object(
    'enabled',p.enabled,'reward_label',p.reward_label,'paid_services',p.paid_services,
    'stamps',least(p.paid_services,greatest(p.paid-p.redeemed*p.paid_services,0)),
    'available',case when p.enabled then greatest((p.paid/p.paid_services)-p.redeemed,0) else 0 end,
    'redemptions',coalesce((select jsonb_agg(jsonb_build_object('date',r.redeemed_at,'reward',r.reward_label) order by r.redeemed_at desc)
      from (select redeemed_at,reward_label from public.mvp_loyalty_rewards
        where client_id=p_client order by redeemed_at desc,id limit 30) r),'[]')
  ) from program p;
$$;

create or replace function public.get_mvp_client_rewards(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_staff();
  return public.mvp_loyalty_progress(p_client);
end;
$$;

create or replace function public.redeem_mvp_loyalty_reward(p_id uuid,p_client uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare program public.mvp_loyalty_reward_settings%rowtype;
  existing public.mvp_loyalty_rewards%rowtype;
  progress jsonb;
begin
  perform public.require_mvp_staff();
  if p_id is null or p_client is null or not exists(select 1 from public.mvp_clients c where c.id=p_client) then
    raise exception 'Client and redemption ID required' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-loyalty:' || p_client::text,0));
  select r.* into existing from public.mvp_loyalty_rewards r where r.id=p_id;
  if found then
    if existing.client_id<>p_client then raise exception 'Redemption ID already used' using errcode='40001'; end if;
    return public.mvp_loyalty_progress(p_client);
  end if;
  select * into program from public.mvp_loyalty_reward_settings s where s.id for share;
  -- Wait for a concurrent cancellation of a sale before checking the available reward.
  perform 1 from public.mvp_sales s where s.client_id=p_client and s.created_at>=program.started_at
    and (program.service_id is null or s.service_id=program.service_id) for share;
  progress:=public.mvp_loyalty_progress(p_client);
  if coalesce((progress->>'available')::integer,0)<1 then
    raise exception 'No loyalty reward available' using errcode='22023';
  end if;
  insert into public.mvp_loyalty_rewards(id,client_id,cycle_id,paid_services,ordinal,reward_label,redeemed_by)
  values(p_id,p_client,program.cycle_id,program.paid_services,
    (select count(*)+1 from public.mvp_loyalty_rewards r where r.client_id=p_client and r.cycle_id=program.cycle_id),
    program.reward_label,auth.uid());
  return public.mvp_loyalty_progress(p_client);
end;
$$;

create or replace function public.get_mvp_loyalty_card(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare client_key uuid;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select c.client_id into client_key from public.mvp_loyalty_cards c where c.token_hash=sha256(convert_to(p_token,'UTF8'));
  if not found then return null; end if;
  return (
    with visits as materialized (
      select coalesce(s.order_id,s.id) as id,min(s.created_at) as created_at,
        string_agg(s.service_name,' + ' order by s.line_number,s.id) as service
      from public.mvp_sales s where s.client_id=client_key and s.voided_at is null
      group by coalesce(s.order_id,s.id)
    ), recent as (
      select * from visits v order by v.created_at desc,v.id limit 30
    ) select jsonb_build_object('total',(select count(*) from visits),
      'visits',(select coalesce(jsonb_agg(jsonb_build_object('date',v.created_at,'service',v.service)
        order by v.created_at desc,v.id),'[]') from recent v),
      'reward_progress',public.mvp_loyalty_progress(client_key))
  );
end;
$$;

revoke all on function public.get_mvp_loyalty_reward_settings(),public.save_mvp_loyalty_reward_settings(integer,boolean,integer,text,integer),
  public.mvp_loyalty_progress(uuid),public.get_mvp_client_rewards(uuid),public.redeem_mvp_loyalty_reward(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_mvp_loyalty_reward_settings(),public.save_mvp_loyalty_reward_settings(integer,boolean,integer,text,integer),
  public.get_mvp_client_rewards(uuid),public.redeem_mvp_loyalty_reward(uuid,uuid) to authenticated;

commit;
