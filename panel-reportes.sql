-- Apply after panel-operaciones.sql, panel-fidelidad.sql and panel-campanas.sql.
begin;

alter table public.mvp_digital_daily drop constraint if exists mvp_digital_daily_event_check;
alter table public.mvp_digital_daily add constraint mvp_digital_daily_event_check
  check (event in ('page_view', 'whatsapp_click', 'maps_click', 'mirror_qr', 'promotion_click'));

create or replace function public.record_mvp_digital_event(p_event text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event is null or p_event not in ('page_view', 'whatsapp_click', 'maps_click', 'mirror_qr', 'promotion_click') then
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
  perform public.require_mvp_owner();
  perform public.require_mvp_date_range(p_from, p_to);
  if p_from is null or p_to is null then raise exception 'Both dates are required' using errcode = '22023'; end if;
  return (
    with interactions as (
      select coalesce(sum(quantity) filter (where event = 'page_view'), 0) as page_views,
        coalesce(sum(quantity) filter (where event = 'whatsapp_click'), 0) as whatsapp_clicks,
        coalesce(sum(quantity) filter (where event = 'maps_click'), 0) as maps_clicks,
        coalesce(sum(quantity) filter (where event = 'mirror_qr'), 0) as mirror_qr_opens,
        coalesce(sum(quantity) filter (where event = 'promotion_click'), 0) as promotion_clicks
      from public.mvp_digital_daily where day between p_from and p_to
    ), physical as (
      select count(distinct coalesce(s.order_id, s.id)) as confirmed_visits,
        count(distinct coalesce(s.order_id, s.id)) filter (where c.acquisition_channel = 'web') as web_visits,
        count(distinct coalesce(s.order_id, s.id)) filter (where s.channel = 'web') as arrivals_from_web,
        coalesce(sum(s.amount) filter (where c.acquisition_channel = 'web'), 0) as web_revenue,
        coalesce(sum(s.commission_amount) filter (where c.acquisition_channel = 'web'), 0) as web_commissions,
        coalesce(sum(s.discount_amount) filter (where c.acquisition_channel = 'web'), 0) as web_discounts
      from public.mvp_sales s left join public.mvp_clients c on c.id = s.client_id
      where s.voided_at is null and s.created_at >= v_from and s.created_at < v_to
    )
    select to_jsonb(i) || to_jsonb(p) || jsonb_build_object(
      'web_clients', (select count(*) from public.mvp_clients c where c.acquisition_channel = 'web'
        and c.created_at >= v_from and c.created_at < v_to),
      'qr_registrations', (select count(*) from public.mvp_loyalty_cards c
        where c.qr_activated_at >= v_from and c.qr_activated_at < v_to),
      'loyalty_rewards', (select count(*) from public.mvp_loyalty_rewards r
        where r.redeemed_at >= v_from and r.redeemed_at < v_to),
      'campaign_rewards', (select count(*) from (
        select rewarded_at from public.gold_campaign
        union all
        select rewarded_at from public.gold_campaign_archive
      ) c where c.rewarded_at >= v_from and c.rewarded_at < v_to)
    ) from interactions i cross join physical p
  );
end;
$$;

-- The older analytics endpoint still serves the team and commissions screens.
do $$
begin
  if to_regprocedure('public.mvp_dashboard_previous(date,date)') is null then
    alter function public.get_mvp_dashboard(date, date) rename to mvp_dashboard_previous;
  end if;
end;
$$;
revoke all on function public.mvp_dashboard_previous(date, date) from public, anon, authenticated;

create or replace function public.get_mvp_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_mvp_owner();
  return public.mvp_dashboard_previous(p_from, p_to);
end;
$$;
revoke all on function public.get_mvp_dashboard(date, date) from public, anon, authenticated;
grant execute on function public.get_mvp_dashboard(date, date) to authenticated;

create or replace function public.get_panel_dashboard(
  p_from date, p_to date, p_compare_from date, p_compare_to date
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_access boolean := public.is_mvp_owner();
  actor_id uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'America/Guayaquil')::date;
  period_start timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  period_end timestamptz := (p_to + 1)::timestamp at time zone 'America/Guayaquil';
  prior_start timestamptz := p_compare_from::timestamp at time zone 'America/Guayaquil';
  prior_end timestamptz := (p_compare_to + 1)::timestamp at time zone 'America/Guayaquil';
  recent_start timestamptz := (today - 6)::timestamp at time zone 'America/Guayaquil';
  month_start timestamptz := (today - (extract(day from today)::integer - 1))::timestamp at time zone 'America/Guayaquil';
  today_start timestamptz := today::timestamp at time zone 'America/Guayaquil';
  tomorrow_start timestamptz := (today + 1)::timestamp at time zone 'America/Guayaquil';
  result jsonb;
begin
  perform public.require_mvp_staff();
  perform public.require_mvp_date_range(p_from, p_to);
  perform public.require_mvp_date_range(p_compare_from, p_compare_to);
  if p_from is null or p_to is null or p_compare_from is null or p_compare_to is null
      or p_to > today or p_compare_to >= p_from
      or p_to - p_from > 365 or p_compare_to - p_compare_from > 365 then
    raise exception 'Invalid reporting period' using errcode = '22023';
  end if;

  with sales as materialized (
    select s.*, coalesce(s.order_id, s.id) as sale_id, s.created_at at time zone 'America/Guayaquil' as local_time
    from public.mvp_sales s
    where s.voided_at is null and (owner_access or s.registered_by = actor_id)
      and s.created_at >= period_start and s.created_at < period_end
  ), prior as materialized (
    select s.* from public.mvp_sales s
    where s.voided_at is null and (owner_access or s.registered_by = actor_id)
      and s.created_at >= prior_start and s.created_at < prior_end
  ), handled_clients as (
    select s.client_id from sales s where s.client_id is not null
    union
    select s.client_id from prior s where s.client_id is not null
  ), first_visits as (
    select c.client_id, min(s.created_at) as first_at from handled_clients c
    join public.mvp_sales s on s.client_id = c.client_id and s.voided_at is null
      and (owner_access or s.registered_by = actor_id)
    group by c.client_id
  ), activity_today_month as (
    select coalesce(sum(s.amount) filter (where s.created_at >= today_start), 0) as today_revenue,
      coalesce(sum(s.amount), 0) as month_revenue
    from public.mvp_sales s
    where owner_access and s.voided_at is null and s.created_at >= month_start and s.created_at < tomorrow_start
  ), by_day as (
    select s.local_time::date as day, sum(s.amount) as revenue, count(*) as services
    from sales s where owner_access group by 1
  ), by_recent_day as (
    select (s.created_at at time zone 'America/Guayaquil')::date as day,
      sum(s.amount) as revenue, count(*) as services
    from public.mvp_sales s
    where owner_access and p_from = today and p_to = today and s.voided_at is null
      and s.created_at >= recent_start and s.created_at < tomorrow_start
    group by 1
  ), by_service as (
    select s.service_id as id, max(s.service_name) as name, count(*) as count from sales s group by s.service_id
  ), by_payment as (
    select s.payment_method as name, count(distinct s.sale_id) as count from sales s group by s.payment_method
  ), by_barber as (
    select s.barber_id as id, max(s.barber_name) as name, count(*) as count, sum(s.amount) as revenue
    from sales s where owner_access group by s.barber_id
  ), by_weekday as (
    select extract(isodow from s.local_time)::integer as key, count(*) as count,
      sum(s.amount) as revenue, count(distinct s.local_time::date) as active_days
    from sales s where owner_access group by 1
  ), by_hour as (
    select extract(hour from s.local_time)::integer as key, count(*) as count
    from sales s where owner_access group by 1
  ), by_channel as (
    select c.acquisition_channel as name, count(*) as count from public.mvp_clients c
    where owner_access and c.created_at >= period_start and c.created_at < period_end group by 1
  ), recent_orders as (
    select s.sale_id as id, max(s.created_at) as created_at,
      max(c.name) as client_name, string_agg(distinct s.service_name, ', ' order by s.service_name) as service_name,
      string_agg(distinct s.barber_name, ', ' order by s.barber_name) as barber_name, sum(s.amount) as amount
    from sales s left join public.mvp_clients c on c.id = s.client_id
    group by s.sale_id order by created_at desc, s.sale_id limit 5
  )
  select jsonb_build_object(
    'revenue', case when owner_access then coalesce(sum(s.amount), 0) end,
    'commissions', case when owner_access then coalesce(sum(s.commission_amount), 0) end,
    'discounts', case when owner_access then coalesce(sum(s.discount_amount), 0) end,
    'today_revenue', case when owner_access then (select today_revenue from activity_today_month) end,
    'month_revenue', case when owner_access then (select month_revenue from activity_today_month) end,
    'services', count(*), 'sales', count(distinct s.sale_id), 'clients', count(distinct s.client_id),
    'new_clients', count(distinct s.client_id) filter (where f.first_at >= period_start),
    'returning_clients', count(distinct s.client_id) filter (where f.first_at < period_start),
    'repeat_visits', count(distinct s.sale_id) filter (where f.first_at < s.created_at),
    'prior_revenue', case when owner_access then (select coalesce(sum(amount), 0) from prior) end,
    'prior_services', (select count(*) from prior),
    'prior_returning_clients', (select count(distinct q.client_id)
      from prior q join first_visits v on v.client_id = q.client_id where v.first_at < prior_start),
    'qr_clients', case when owner_access then (select count(*) from public.mvp_loyalty_cards c where c.qr_activated_at is not null) end,
    'qr_clients_in_period', case when owner_access then (select count(*) from public.mvp_loyalty_cards c
      where c.qr_activated_at >= period_start and c.qr_activated_at < period_end) end,
    'by_day', (select coalesce(jsonb_agg(d order by d.day), '[]') from by_day d),
    'by_recent_day', (select coalesce(jsonb_agg(d order by d.day), '[]') from by_recent_day d),
    'by_service', (select coalesce(jsonb_agg(a order by a.count desc, a.name, a.id), '[]') from by_service a),
    'by_payment', (select coalesce(jsonb_agg(a order by a.count desc, a.name), '[]') from by_payment a),
    'by_barber', (select coalesce(jsonb_agg(a order by a.revenue desc, a.name, a.id), '[]') from by_barber a),
    'by_weekday', (select coalesce(jsonb_agg(a order by a.key), '[]') from by_weekday a),
    'by_hour', (select coalesce(jsonb_agg(a order by a.key), '[]') from by_hour a),
    'by_channel', (select coalesce(jsonb_agg(a order by a.count desc, a.name), '[]') from by_channel a),
    'recent_orders', (select coalesce(jsonb_agg(a order by a.created_at desc, a.id), '[]') from recent_orders a)
  ) into result
  from sales s left join first_visits f on f.client_id = s.client_id;
  return result;
end;
$$;

revoke all on function public.get_panel_dashboard(date, date, date, date) from public, anon, authenticated;
grant execute on function public.get_panel_dashboard(date, date, date, date) to authenticated;
commit;
