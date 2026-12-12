begin;

-- Requiere la migración de operación del MVP y usa sus permisos de propietario y recepción.
create table if not exists public.mvp_loyalty_program (
  id boolean primary key default true check (id),
  benefits text check (char_length(benefits) <= 1800),
  published boolean not null default false,
  review_url text check (char_length(review_url) <= 500),
  check (not published or benefits is not null)
);

insert into public.mvp_loyalty_program (id) values (true) on conflict do nothing;

create table if not exists public.mvp_loyalty_codes (
  client_id uuid primary key references public.mvp_clients(id) on delete cascade,
  code_hash bytea not null unique,
  expires_at timestamptz not null
);

create table if not exists public.mvp_loyalty_cards (
  client_id uuid primary key references public.mvp_clients(id) on delete cascade,
  token_hash bytea not null unique
);

create table if not exists public.mvp_digital_daily (
  day date not null,
  event text not null check (event in ('page_view', 'whatsapp_click', 'maps_click', 'mirror_qr')),
  quantity bigint not null check (quantity > 0),
  primary key (day, event)
);

alter table public.mvp_loyalty_program enable row level security;
alter table public.mvp_loyalty_codes enable row level security;
alter table public.mvp_loyalty_cards enable row level security;
alter table public.mvp_digital_daily enable row level security;
revoke all on public.mvp_loyalty_program, public.mvp_loyalty_codes, public.mvp_loyalty_cards,
  public.mvp_digital_daily from public, anon, authenticated;

create or replace function public.get_mvp_loyalty_program()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('benefits', case when p.published then p.benefits end, 'review_url', p.review_url)
  from public.mvp_loyalty_program p where p.id;
$$;

create or replace function public.get_mvp_loyalty_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_mvp_owner() then raise exception 'Owner access required' using errcode = '42501'; end if;
  return (select jsonb_build_object('benefits', p.benefits, 'published', p.published, 'review_url', p.review_url)
    from public.mvp_loyalty_program p where p.id);
end;
$$;

create or replace function public.save_mvp_loyalty_settings(p_benefits text, p_published boolean, p_review_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_benefits text := nullif(btrim(p_benefits), '');
  v_url text := nullif(btrim(p_review_url), '');
begin
  if not public.is_mvp_owner() then raise exception 'Owner access required' using errcode = '42501'; end if;
  if p_published and v_benefits is null then
    raise exception 'Published benefits required' using errcode = '22023';
  end if;
  if v_url is not null and (v_url !~* '^https://(g[.]page/r/|maps[.]app[.]goo[.]gl/|search[.]google[.]com/local/writereview[?]|www[.]google[.]com/maps([/?]|$))'
      or v_url ~ '[[:space:][:cntrl:]\\]') then
    raise exception 'Valid Google review link required' using errcode = '22023';
  end if;
  update public.mvp_loyalty_program set benefits = v_benefits, published = coalesce(p_published, false), review_url = v_url where id;
  return public.get_mvp_loyalty_settings();
end;
$$;

create or replace function public.issue_mvp_loyalty_code(p_client_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_mvp_staff() then raise exception 'Staff access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.mvp_clients where id = p_client_id) then
    raise exception 'Client not found' using errcode = '22023';
  end if;
  insert into public.mvp_loyalty_codes (client_id, code_hash, expires_at)
    values (p_client_id, sha256(convert_to(v_code, 'UTF8')), statement_timestamp() + interval '15 minutes')
    on conflict (client_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return v_code;
end;
$$;

create or replace function public.claim_mvp_loyalty_card(p_code text, p_token text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_code text := lower(regexp_replace(p_code, '[[:space:]-]', '', 'g'));
  v_client_id uuid;
begin
  if v_code is null or p_token is null or v_code !~ '^[a-f0-9]{32}$' or p_token !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from public.mvp_loyalty_codes
    where code_hash = sha256(convert_to(v_code, 'UTF8')) and expires_at > statement_timestamp()
    returning client_id into v_client_id;
  if not found then return false; end if;
  insert into public.mvp_loyalty_cards (client_id, token_hash)
    values (v_client_id, sha256(convert_to(p_token, 'UTF8')))
    on conflict (client_id) do update set token_hash = excluded.token_hash;
  return true;
end;
$$;

create or replace function public.get_mvp_loyalty_card(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_client_id uuid;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select client_id into v_client_id from public.mvp_loyalty_cards where token_hash = sha256(convert_to(p_token, 'UTF8'));
  if not found then return null; end if;

  return jsonb_build_object(
    'total', (select count(*) from public.mvp_sales where client_id = v_client_id and voided_at is null),
    'visits', (select coalesce(jsonb_agg(jsonb_build_object('date', v.created_at, 'service', v.service_name)
      order by v.created_at desc, v.id desc), '[]'::jsonb)
      from (select id, created_at, service_name from public.mvp_sales where client_id = v_client_id and voided_at is null
        order by created_at desc, id desc limit 30) v)
  );
end;
$$;

create or replace function public.record_mvp_digital_event(p_event text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event is null or p_event not in ('page_view', 'whatsapp_click', 'maps_click', 'mirror_qr') then
    raise exception 'Unknown digital event' using errcode = '22023';
  end if;
  insert into public.mvp_digital_daily as d (day, event, quantity)
    values ((statement_timestamp() at time zone 'America/Guayaquil')::date, p_event, 1)
    on conflict (day, event) do update set quantity = d.quantity + 1;
end;
$$;

create or replace function public.get_mvp_digital_impact(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Guayaquil';
begin
  if not public.is_mvp_owner() then raise exception 'Owner access required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Invalid date range' using errcode = '22023'; end if;
  return (
    with interactions as (
      select coalesce(sum(quantity) filter (where event = 'page_view'), 0) as page_views,
        coalesce(sum(quantity) filter (where event = 'whatsapp_click'), 0) as whatsapp_clicks,
        coalesce(sum(quantity) filter (where event = 'maps_click'), 0) as maps_clicks,
        coalesce(sum(quantity) filter (where event = 'mirror_qr'), 0) as mirror_qr_opens
      from public.mvp_digital_daily where day between p_from and p_to
    ), physical as (
      select count(*) as confirmed_visits,
        count(*) filter (where c.acquisition_channel = 'web') as web_visits,
        coalesce(sum(s.amount) filter (where c.acquisition_channel = 'web'), 0) as web_revenue
      from public.mvp_sales s left join public.mvp_clients c on c.id = s.client_id
      where s.voided_at is null and s.created_at >= v_from and s.created_at < v_to
    )
    select to_jsonb(i) || to_jsonb(p) || jsonb_build_object('web_clients', (
      select count(*) from public.mvp_clients c where c.acquisition_channel = 'web' and c.created_at >= v_from and c.created_at < v_to
    )) from interactions i cross join physical p
  );
end;
$$;

revoke all on function public.get_mvp_loyalty_program(), public.get_mvp_loyalty_settings(),
  public.save_mvp_loyalty_settings(text, boolean, text), public.issue_mvp_loyalty_code(uuid),
  public.claim_mvp_loyalty_card(text, text), public.get_mvp_loyalty_card(text),
  public.record_mvp_digital_event(text), public.get_mvp_digital_impact(date, date) from public, anon, authenticated;

grant execute on function public.get_mvp_loyalty_program(), public.claim_mvp_loyalty_card(text, text),
  public.get_mvp_loyalty_card(text), public.record_mvp_digital_event(text) to anon, authenticated;
grant execute on function public.get_mvp_loyalty_settings(), public.save_mvp_loyalty_settings(text, boolean, text),
  public.issue_mvp_loyalty_code(uuid), public.get_mvp_digital_impact(date, date) to authenticated;

commit;
