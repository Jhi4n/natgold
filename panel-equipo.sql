-- Apply after panel-oro-canales.sql.
begin;

alter table public.panel_members drop constraint if exists panel_members_role_check;
alter table public.panel_members add constraint panel_members_role_check
  check (role in ('owner','admin','barber','reception'));
alter table public.panel_members add column if not exists barber_id uuid references public.mvp_barbers(id);
create unique index if not exists panel_members_barber_idx on public.panel_members(barber_id);
alter table public.panel_members drop constraint if exists panel_members_barber_role_check;
alter table public.panel_members add constraint panel_members_barber_role_check
  check ((role='barber') = (barber_id is not null));

create table if not exists public.panel_password_setup (
  user_id uuid primary key references auth.users(id) on delete cascade,
  changed_at timestamptz
);
alter table public.panel_password_setup enable row level security;
revoke all on public.panel_password_setup from public,anon,authenticated;

create or replace function public.panel_session_is_current(p_user uuid,p_session uuid,p_after timestamptz default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from auth.sessions s where s.id=p_session and s.user_id=p_user
    and (p_after is null or s.created_at>=p_after));
$$;

create or replace function public.panel_password_state()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select case when p.changed_at is null then 'change_required'
    when not public.panel_session_is_current(auth.uid(),(auth.jwt()->>'session_id')::uuid,p.changed_at) then 'sign_in_again'
    else 'ready' end from public.panel_password_setup p where p.user_id=auth.uid()),'ready');
$$;

create or replace function public.panel_role()
returns text language sql stable security definer set search_path = '' as $$
  select case when public.panel_password_state()<>'ready' then null
    when exists(select from public.campaign_owners where user_id=auth.uid()) then 'superadmin'
    else coalesce((select role from public.panel_members where user_id=auth.uid()),
      case when exists(select from public.reception_staff where user_id=auth.uid()) then 'reception' end) end;
$$;

insert into public.panel_modules(key,enabled) values ('staff_checkout',true) on conflict do nothing;

create or replace function public.panel_can(p_module text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case public.panel_role()
    when 'superadmin' then p_module is not null and p_module<>'my_barber_activity'
    when 'admin' then p_module is not null and p_module<>'my_barber_activity'
    when 'barber' then p_module is not distinct from 'my_barber_activity'
    when 'owner' then p_module not in ('configuration','staff_checkout','my_barber_activity','my_checkout_activity')
      and exists(select from public.panel_modules where key=p_module and enabled)
    when 'reception' then p_module='my_checkout_activity' or
      (p_module in ('visit_registration','basic_customer_history','golden_customer_campaign','staff_checkout')
      and exists(select from public.panel_modules where key=p_module and enabled))
    else false end;
$$;

create or replace function public.is_mvp_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role() in ('superadmin','admin','owner'),false);
$$;
create or replace function public.is_mvp_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.panel_role() in ('superadmin','admin','owner','reception'),false);
$$;

create or replace function public.get_panel_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role',public.panel_role(),'password_state',public.panel_password_state(),
    'barber_id',case when public.panel_role()='barber' then (select barber_id from public.panel_members where user_id=auth.uid()) end,'modules',
    (select jsonb_object_agg(key,public.panel_can(key)) from
      (select key from public.panel_modules union values ('my_barber_activity'),('my_checkout_activity')) modules));
$$;

create or replace function public.require_panel_team_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.panel_role() in ('admin','superadmin'),false) then
    raise exception 'Team administrator access required' using errcode='42501';
  end if;
end;
$$;

create or replace function public.authorize_panel_provisioning()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_team_admin();
  if not public.panel_session_is_current(auth.uid(),(auth.jwt()->>'session_id')::uuid) then
    raise exception 'Active session required' using errcode='42501';
  end if;
end;
$$;

-- The Auth admin API inserts the user, role, and first-login requirement in a single transaction.
create or replace function public.provision_panel_employee()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  employee jsonb := new.raw_app_meta_data->'natgold_employee';
  employee_role text := employee->>'role';
begin
  if employee is null then return new; end if;
  if tg_op='UPDATE' then
    if old.raw_app_meta_data ? 'natgold_employee' then return new; end if;
  end if;
  if employee_role is null or employee_role not in ('admin','barber','reception')
    or coalesce(new.encrypted_password,'')='' then
    raise exception 'Invalid employee account' using errcode='22023';
  end if;
  insert into public.panel_members(user_id,role,barber_id) values (new.id,employee_role,(employee->>'barber_id')::uuid);
  insert into public.panel_password_setup(user_id) values (new.id);
  return new;
end;
$$;

create or replace function public.record_panel_password_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.panel_password_setup set changed_at=clock_timestamp() where user_id=new.id;
  return new;
end;
$$;

drop trigger if exists natgold_provision_employee on auth.users;
create trigger natgold_provision_employee after insert or update of raw_app_meta_data on auth.users
  for each row execute function public.provision_panel_employee();
drop trigger if exists natgold_employee_password_change on auth.users;
-- Auth clears the recovery token when it changes a password. Re-encryption only updates the hash and timestamp.
create trigger natgold_employee_password_change after update of recovery_token on auth.users
  for each row when (new.encrypted_password is distinct from old.encrypted_password and new.encrypted_password<>'')
  execute function public.record_panel_password_change();

create or replace function public.get_panel_team()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_panel_team_admin();
  return jsonb_build_object(
    'members',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,
      'team_role',case when o.user_id is not null then 'superadmin' else coalesce(m.role,'reception') end,
      'barber_id',m.barber_id,'password_pending',p.user_id is not null and p.changed_at is null) order by u.email),'[]')
      from auth.users u left join public.campaign_owners o on o.user_id=u.id
      left join public.panel_members m on m.user_id=u.id left join public.reception_staff r on r.user_id=u.id
      left join public.panel_password_setup p on p.user_id=u.id
      where o.user_id is not null or m.user_id is not null or r.user_id is not null),
    'barbers',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'active',b.active)
      order by b.active desc,b.name,b.id),'[]') from public.mvp_barbers b));
end;
$$;

create or replace function public.save_panel_team_member(p_email text,p_role text,p_barber_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare member uuid; manager text; protected_member boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('natgold-team',0));
  perform public.require_panel_team_admin();
  manager:=public.panel_role();
  select id into member from auth.users where lower(email)=lower(btrim(p_email));
  if member is null then raise exception 'Account not found' using errcode='P0002'; end if;
  protected_member:=exists(select from public.campaign_owners where user_id=member)
    or exists(select from public.panel_members where user_id=member and role='owner');
  if manager<>'superadmin' and (protected_member or p_role in ('superadmin','owner')) then
    raise exception 'Developer access required' using errcode='42501';
  end if;
  if p_role is null or p_role not in ('admin','barber','reception','superadmin','owner','none')
    or (p_role='barber')<>(p_barber_id is not null)
    or (member=auth.uid() and p_role is distinct from manager) then
    raise exception 'Invalid role change' using errcode='22023';
  end if;
  if p_role='superadmin' then
    insert into public.campaign_owners(user_id) values(member) on conflict do nothing;
  else
    delete from public.campaign_owners where user_id=member;
  end if;
  delete from public.reception_staff where user_id=member;
  if p_role in ('admin','barber','owner','reception') then
    insert into public.panel_members(user_id,role,barber_id) values(member,p_role,p_barber_id)
      on conflict(user_id) do update set role=excluded.role,barber_id=excluded.barber_id;
  else
    delete from public.panel_members where user_id=member;
  end if;
end;
$$;

create or replace function public.save_mvp_team_member(p_email text,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_panel_superadmin();
  perform public.save_panel_team_member(p_email,p_role);
end;
$$;

-- Reception can use the checkout and its client lookup with configured prices.
-- The sales ledger and commission ledger keep their separate permissions.
do $migration$
declare fn regprocedure; checkout_rpc text; definition text; updated_definition text;
begin
  for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in (
    'get_mvp_checkout_catalog','record_mvp_order','record_mvp_sale','search_mvp_clients','save_mvp_client'
  ) loop
    definition:=pg_get_functiondef(fn);
    if strpos(definition,'staff_checkout')>0 then continue; end if;
    updated_definition:=regexp_replace(definition,'(perform public\.require_panel_module\(''\{advanced_sales[^}]*)(\})',
      '\1,staff_checkout\2');
    if updated_definition=definition then raise exception 'Missing checkout module guard in %',fn; end if;
    select proname into checkout_rpc from pg_proc where oid=fn;
    if checkout_rpc='save_mvp_client' then
      updated_definition:=replace(updated_definition,'perform public.require_mvp_staff();',
        'perform public.require_mvp_staff();
  if public.panel_role()=''reception'' and p_expected_updated_at is not null then
    raise exception ''Client edit access required'' using errcode=''42501'';
  end if;');
    elsif checkout_rpc='record_mvp_order' then
      updated_definition:=replace(updated_definition,'perform public.require_mvp_staff();',
        'perform public.require_mvp_staff();
  if public.panel_role()=''reception'' and p_gold_eligible then
    perform public.require_panel_module(array[''golden_customer_campaign'']);
  end if;');
    end if;
    execute updated_definition;
  end loop;
end;
$migration$;

create or replace function public.get_my_barber_activity(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  barber uuid;
  period_start timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  period_end timestamptz := (p_to+1)::timestamp at time zone 'America/Guayaquil';
begin
  if public.panel_role() is distinct from 'barber' then
    raise exception 'Barber access required' using errcode='42501';
  end if;
  select barber_id into barber from public.panel_members where user_id=auth.uid();
  perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null then raise exception 'Period required' using errcode='22023'; end if;
  return (with lines as materialized (
    select s.id,s.created_at,s.service_name,s.commission_amount,s.voided_at,l.settlement_id
      from public.mvp_sales s left join public.mvp_settlement_lines l on l.sale_id=s.id
      where s.barber_id=barber and s.created_at>=period_start and s.created_at<period_end
    ), payments as materialized (
    select p.id,p.paid_at,p.amount from public.mvp_settlements p
      where p.barber_id=barber and p.paid_at>=period_start and p.paid_at<period_end
    )
    select jsonb_build_object(
      'name',(select b.name from public.mvp_barbers b where b.id=barber),
      'services',count(*) filter (where voided_at is null),
      'generated',coalesce(sum(commission_amount) filter (where voided_at is null),0),
      'pending',coalesce(sum(commission_amount) filter (where voided_at is null and settlement_id is null),0),
      'paid',coalesce((select sum(amount) from payments),0),
      'line_count',count(*),'payment_count',(select count(*) from payments),
      'lines',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'created_at',r.created_at,
        'service_name',r.service_name,'commission',r.commission_amount,
        'status',case when r.settlement_id is not null and r.voided_at is not null then 'voided_paid'
          when r.voided_at is not null then 'voided' when r.settlement_id is not null then 'paid'
          when r.commission_amount>0 then 'pending' else 'no_commission' end)
        order by r.created_at desc,r.id),'[]') from (select * from lines order by created_at desc,id limit 100) r),
      'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.paid_at desc,p.id),'[]')
        from (select * from payments order by paid_at desc,id limit 100) p)) from lines);
end;
$$;

create index if not exists mvp_sales_registered_by_idx on public.mvp_sales(registered_by,created_at);
create index if not exists mvp_settlements_barber_date_idx on public.mvp_settlements(barber_id,paid_at);

create or replace function public.get_my_checkout_activity(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  period_start timestamptz := p_from::timestamp at time zone 'America/Guayaquil';
  period_end timestamptz := (p_to+1)::timestamp at time zone 'America/Guayaquil';
begin
  perform public.require_panel_module(array['my_checkout_activity']);
  perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null then raise exception 'Period required' using errcode='22023'; end if;
  return (with lines as materialized (
    select coalesce(s.order_id,s.id) as order_id,s.amount,s.payment_method
      from public.mvp_sales s where s.registered_by=auth.uid() and s.voided_at is null
        and s.created_at>=period_start and s.created_at<period_end
  ), payments as (
    select payment_method,count(distinct order_id) as visits,sum(amount) as amount from lines group by payment_method
  )
  select jsonb_build_object('visits',count(distinct order_id),'services',count(*),'collected',coalesce(sum(amount),0),
    'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.payment_method),'[]') from payments p)) from lines);
end;
$$;

revoke all on function public.panel_session_is_current(uuid,uuid,timestamptz),public.panel_password_state(),
  public.require_panel_team_admin(),public.authorize_panel_provisioning(),public.provision_panel_employee(),
  public.record_panel_password_change(),public.get_panel_team(),public.save_panel_team_member(text,text,uuid),
  public.get_my_barber_activity(date,date),public.get_my_checkout_activity(date,date) from public,anon,authenticated;
grant execute on function public.authorize_panel_provisioning(),public.get_panel_team(),public.save_panel_team_member(text,text,uuid),
  public.get_my_barber_activity(date,date),public.get_my_checkout_activity(date,date) to authenticated;

notify pgrst,'reload schema';
commit;
