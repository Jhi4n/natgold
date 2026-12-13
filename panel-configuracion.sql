-- Apply after panel-operaciones.sql.
begin;

create table if not exists public.mvp_business_settings (
  id boolean primary key default true check (id),
  revision integer not null default 0,
  name text not null default 'NATGOLD BARBERSHOP' check (length(btrim(name)) between 1 and 100),
  address text not null default '' check (length(address) <= 220),
  hours text not null default '' check (length(hours) <= 240),
  phone text not null default '' check (phone = '' or phone ~ '^\+[0-9]{7,15}$'),
  whatsapp text not null default '' check (whatsapp = '' or whatsapp ~ '^[0-9]{7,15}$'),
  instagram text not null default '' check (instagram = '' or instagram ~ '^https://(www[.])?instagram[.]com/[a-zA-Z0-9_.]+/?$'),
  maps text not null default '' check (maps = '' or (maps ~ '^https://(maps[.]app[.]goo[.]gl/|maps[.]google[.]com/|www[.]google[.]com/maps([/?]|$))' and maps !~ '[[:space:]\\]'))
);
insert into public.mvp_business_settings(id,maps)
values (true,'https://maps.app.goo.gl/PLEYcXFnQ9wxSECZA') on conflict do nothing;
alter table public.mvp_business_settings enable row level security;
revoke all on public.mvp_business_settings from public, anon, authenticated;

create or replace function public.get_mvp_business_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) - array['id'] from public.mvp_business_settings b where b.id;
$$;

create or replace function public.save_mvp_business_settings(p_revision integer,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.mvp_business_settings%rowtype;
begin
  perform public.require_mvp_owner();
  update public.mvp_business_settings b set revision=b.revision+1,
    name=btrim(p_data->>'name'), address=coalesce(btrim(p_data->>'address'),''),
    hours=coalesce(btrim(p_data->>'hours'),''), phone=coalesce(btrim(p_data->>'phone'),''),
    whatsapp=coalesce(btrim(p_data->>'whatsapp'),''), instagram=coalesce(btrim(p_data->>'instagram'),''),
    maps=coalesce(btrim(p_data->>'maps'),'')
  where b.id and b.revision=p_revision returning b.* into saved;
  if not found then raise exception 'Business information changed' using errcode='40001'; end if;
  return to_jsonb(saved) - array['id'];
end;
$$;

create or replace function public.get_mvp_team()
returns table (id uuid,email text,team_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  return query select u.id,u.email::text,case when o.user_id is not null then 'owner' else 'reception' end
    from auth.users u left join public.campaign_owners o on o.user_id=u.id
    left join public.reception_staff r on r.user_id=u.id
    where o.user_id is not null or r.user_id is not null order by o.user_id is null,u.email;
end;
$$;

create or replace function public.save_mvp_team_member(p_email text,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare member uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('natgold-team',0));
  perform public.require_mvp_owner();
  select u.id into member from auth.users u where lower(u.email)=lower(btrim(p_email)) limit 1;
  if member is null then raise exception 'Account not found' using errcode='P0002'; end if;
  if p_role is null or p_role not in ('owner','reception','none') or (member=auth.uid() and p_role<>'owner') then
    raise exception 'Invalid role change' using errcode='22023';
  end if;
  if p_role='owner' then
    insert into public.campaign_owners(user_id) values (member) on conflict do nothing;
  else
    delete from public.campaign_owners where user_id=member;
  end if;
  if p_role='reception' then
    insert into public.reception_staff(user_id) values (member) on conflict do nothing;
  elsif p_role='none' then
    delete from public.reception_staff where user_id=member;
  end if;
end;
$$;

create or replace function public.get_mvp_client_metrics()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare month_start timestamptz := date_trunc('month',now() at time zone 'America/Guayaquil') at time zone 'America/Guayaquil';
begin
  perform public.require_mvp_owner();
  return (select jsonb_build_object(
    'registered',count(*),'new_this_month',count(*) filter (where c.created_at>=month_start),
    'web_clients',count(*) filter (where c.acquisition_channel='web'),
    'returning',(select count(*) from (
      select s.client_id from public.mvp_sales s where s.client_id is not null and s.voided_at is null
      group by s.client_id having count(distinct coalesce(s.order_id,s.id))>1
    ) frequent)
  ) from public.mvp_clients c);
end;
$$;

revoke all on function public.get_mvp_business_settings(),public.save_mvp_business_settings(integer,jsonb),
  public.get_mvp_team(),public.save_mvp_team_member(text,text),public.get_mvp_client_metrics() from public,anon,authenticated;
grant execute on function public.get_mvp_business_settings() to anon,authenticated;
grant execute on function public.save_mvp_business_settings(integer,jsonb),public.get_mvp_team(),
  public.save_mvp_team_member(text,text),public.get_mvp_client_metrics() to authenticated;

commit;
