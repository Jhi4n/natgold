-- Aplicar después de panel-operacion-avanzada.sql. Conserva ventas y liquidaciones históricas.
begin;
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261219_operations') then raise exception 'Instala panel-operacion-avanzada.sql antes de los pagos avanzados.';end if;
end $$;

create table if not exists public.employee_credits(
  id uuid primary key default gen_random_uuid(),barber_id uuid not null references public.mvp_barbers(id),
  kind text not null check(kind in ('tip','cash_recovery','waiver','offset')),amount numeric(12,2) not null check(amount>0),
  order_id uuid references public.mvp_orders(id),sale_id uuid references public.mvp_sales(id),
  reason text,method text,reference text,created_at timestamptz not null default statement_timestamp(),created_by uuid references auth.users(id)
);
alter table public.employee_credits add column if not exists source_credit_id uuid references public.employee_credits(id);
create unique index if not exists employee_tip_order_idx on public.employee_credits(order_id,barber_id) where kind='tip';
create index if not exists employee_credits_barber_idx on public.employee_credits(barber_id,created_at,id);
create index if not exists employee_credits_sale_idx on public.employee_credits(sale_id) where sale_id is not null;
create index if not exists employee_credits_source_idx on public.employee_credits(source_credit_id) where source_credit_id is not null;
create table if not exists public.employee_payments(
  id uuid primary key,barber_id uuid not null references public.mvp_barbers(id),amount numeric(12,2) not null check(amount>=0),
  method text not null check(method in ('cash','transfer','card','other')),reference text,reason text,
  offset_amount numeric(12,2) not null default 0 check(offset_amount>=0),request jsonb not null,
  paid_at timestamptz not null default statement_timestamp(),paid_by uuid references auth.users(id),check(amount+offset_amount>0)
);
create table if not exists public.employee_payment_lines(
  payment_id uuid not null references public.employee_payments(id),source_type text not null check(source_type in ('commission','credit')),
  source_id uuid not null,amount numeric(12,2) not null check(amount>0),primary key(payment_id,source_type,source_id)
);
create index if not exists employee_payment_source_idx on public.employee_payment_lines(source_type,source_id);
create index if not exists employee_payments_barber_idx on public.employee_payments(barber_id,paid_at desc,id);
alter table public.mvp_orders add column if not exists tip_distribution jsonb;
alter table public.employee_credits enable row level security;
alter table public.employee_payments enable row level security;
alter table public.employee_payment_lines enable row level security;
drop trigger if exists natgold_payment_attempt on public.employee_payments;
create trigger natgold_payment_attempt before insert on public.employee_payments for each row execute function public.guard_financial_attempt('payment');
revoke all on public.employee_credits,public.employee_payments,public.employee_payment_lines from public,anon,authenticated;

-- Libro de saldos: las comisiones históricas pagadas mantienen sus vínculos originales.
create or replace function public.employee_balance_lines(p_barber uuid)
returns table(id uuid,source_type text,label text,occurred_at timestamptz,earned numeric,paid numeric,balance numeric,voided boolean,original_amount numeric)
language sql stable security definer set search_path='' as $$
  with payments as(select l.source_type,l.source_id,sum(l.amount) as paid from public.employee_payment_lines l join public.employee_payments p on p.id=l.payment_id where p.barber_id=p_barber group by l.source_type,l.source_id),
  adjustments as(select sale_id,sum(amount) as amount from public.employee_credits where kind<>'tip' and barber_id=p_barber group by sale_id),
  credit_adjustments as(select source_credit_id,sum(amount) as amount from public.employee_credits where kind<>'tip' and barber_id=p_barber group by source_credit_id)
  select s.id,'commission',s.service_name,s.created_at,
    case when s.voided_at is null then s.commission_amount else 0 end,
    coalesce(p.paid,0)+case when l.sale_id is not null then s.commission_amount else 0 end,
    case when s.voided_at is null then s.commission_amount else 0 end-coalesce(p.paid,0)
      -case when l.sale_id is not null then s.commission_amount else 0 end+coalesce(a.amount,0),s.voided_at is not null,s.commission_amount
  from public.mvp_sales s left join public.mvp_settlement_lines l on l.sale_id=s.id
  left join payments p on p.source_type='commission' and p.source_id=s.id left join adjustments a on a.sale_id=s.id where s.barber_id=p_barber and s.commission_amount>0
  union all
  select c.id,'credit',case c.kind when 'tip' then 'Propina' when 'cash_recovery' then 'Devolución recibida' when 'waiver' then 'Ajuste autorizado' else 'Compensación de saldo' end,
    c.created_at,case when c.kind='tip' and o.voided_at is not null then 0 else c.amount end,coalesce(p.paid,0),
    case when c.kind<>'tip' then 0 else case when o.voided_at is not null then 0 else c.amount end-coalesce(p.paid,0)+coalesce(a.amount,0) end,c.kind='tip' and o.voided_at is not null,c.amount
  from public.employee_credits c left join public.mvp_orders h on h.id=c.order_id
  left join lateral(select max(s.voided_at) as voided_at from public.mvp_sales s where s.order_id=h.id) o on true
  left join payments p on p.source_type='credit' and p.source_id=c.id left join credit_adjustments a on a.source_credit_id=c.id where c.barber_id=p_barber;
$$;

create or replace function public.complete_sale(p_id uuid,p_client_id uuid,p_payment_method text,p_channel text,p_gold_eligible boolean,
  p_lines jsonb,p_tip numeric,p_received numeric,p_reference text,p_note text,p_draft_id uuid default null,p_draft_revision integer default null,
  p_tip_allocations jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare distribution jsonb;prior jsonb;result jsonb;person record;begin
  perform public.require_pos_staff();
  if p_id is null or p_tip is null or p_tip<0 or p_tip<>round(p_tip,2) or p_tip_allocations is null
    or jsonb_typeof(p_tip_allocations)<>'array' or jsonb_array_length(p_tip_allocations)>20 then raise exception 'Invalid tip distribution' using errcode='22023';end if;
  select coalesce(jsonb_agg(jsonb_build_object('barber_id',barber_id,'amount',amount) order by barber_id),'[]'::jsonb) into distribution
    from jsonb_to_recordset(p_tip_allocations) a(barber_id uuid,amount numeric);
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id,0));
  select tip_distribution into prior from public.mvp_orders where id=p_id;
  if found then
    -- Un cobro confirmado por la versión anterior puede recuperarse sin inventar
    -- un reparto histórico. El contrato POS aún verifica usuario e importe exactos.
    if prior is null and distribution='[]'::jsonb then
      return public.record_pos_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip,p_received,p_reference,p_note,p_draft_id,p_draft_revision);
    end if;
    if prior is distinct from distribution then raise exception 'Tip distribution changed for the same sale' using errcode='40001';end if;
    return public.record_pos_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip,p_received,p_reference,p_note,p_draft_id,p_draft_revision);
  end if;
  if exists(select from jsonb_to_recordset(distribution) a(barber_id uuid,amount numeric) where barber_id is null or amount is null or amount<=0 or amount<>round(amount,2))
    or (select count(*)<>count(distinct barber_id) from jsonb_to_recordset(distribution) a(barber_id uuid))
    or coalesce((select sum(amount) from jsonb_to_recordset(distribution) a(amount numeric)),0)<>p_tip then
    raise exception 'Allocate the full tip to employees' using errcode='22023';end if;
  for person in select * from jsonb_to_recordset(distribution) a(barber_id uuid,amount numeric) loop
    perform 1 from public.mvp_barbers where id=person.barber_id and active for share;
    if not found then raise exception 'Tip recipient must be active' using errcode='22023';end if;
  end loop;
  result:=public.record_pos_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip,p_received,p_reference,p_note,p_draft_id,p_draft_revision);
  update public.mvp_orders set tip_distribution=distribution where id=p_id;
  insert into public.employee_credits(barber_id,kind,amount,order_id,created_by)
    select barber_id,'tip',amount,p_id,auth.uid() from jsonb_to_recordset(distribution) a(barber_id uuid,amount numeric);
  return result||jsonb_build_object('tip_allocations',distribution);
end $$;

-- Los métodos antiguos de pago tampoco pueden saltarse pagos parciales o saldos nuevos.
revoke all on function public.record_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer),
  public.record_mvp_settlement(uuid,uuid,uuid[],text),public.employee_balance_lines(uuid),
  public.complete_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.complete_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer,jsonb) to authenticated;

create or replace function public.get_employee_statement(p_barber uuid,p_page integer default 0,p_limit integer default 50,p_pending boolean default true)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_panel_module(array['commission_management','my_barber_activity']);
  if not public.is_mvp_owner() and not exists(select from public.panel_members where user_id=auth.uid() and role='barber' and barber_id=p_barber) then
    raise exception 'Employee statement access required' using errcode='42501';end if;
  if p_barber is null or p_page is null or p_page<0 or p_page>100000 or p_limit is null or p_limit not between 1 and 100 or p_pending is null then raise exception 'Invalid statement filters' using errcode='22023';end if;
  return (with all_lines as materialized(select * from public.employee_balance_lines(p_barber)),
    filtered as materialized(select * from all_lines where not p_pending or balance<>0),
    page as(select * from filtered order by occurred_at desc,id offset p_page*p_limit limit p_limit),
    history as(select id,amount,method,reference,reason,paid_at,false as historical from public.employee_payments where barber_id=p_barber
      union all select id,amount,'other',null,notes,paid_at,true from public.mvp_settlements where barber_id=p_barber)
    select jsonb_build_object('balance',coalesce((select sum(balance) from all_lines),0),'total',(select count(*) from filtered),
      'earned',coalesce((select sum(earned) from all_lines),0),'paid',coalesce((select sum(paid) from all_lines),0),
      'lines',(select coalesce(jsonb_agg(to_jsonb(p) order by occurred_at desc,id),'[]'::jsonb) from page p),
      'adjustments',(select coalesce(jsonb_agg(to_jsonb(c)-'created_by' order by created_at desc,id),'[]'::jsonb) from
        (select * from public.employee_credits where barber_id=p_barber and kind<>'tip' order by created_at desc,id limit 20) c),
      'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by paid_at desc,id),'[]'::jsonb) from
        (select * from history order by paid_at desc,id limit 20) p)));
end $$;

create or replace function public.record_employee_payment(p_id uuid,p_barber uuid,p_method text,p_reference text,p_reason text,p_allocations jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare request jsonb;prior public.employee_payments%rowtype;amount numeric;net numeric;begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['commission_management']);
  if p_id is null or p_barber is null or p_method is null or p_method not in ('cash','transfer','card','other') or char_length(p_reference)>120
    or char_length(p_reason)>500 or p_allocations is null or jsonb_typeof(p_allocations)<>'array' or jsonb_array_length(p_allocations) not between 1 and 100 then
    raise exception 'Invalid employee payment' using errcode='22023';end if;
  request:=jsonb_build_object('barber',p_barber,'method',p_method,'reference',nullif(btrim(p_reference),''),'reason',nullif(btrim(p_reason),''),'allocations',p_allocations);
  perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
  select * into prior from public.employee_payments where id=p_id;
  if found then
    if prior.request is distinct from request then raise exception 'Payment identity already used' using errcode='40001';end if;
    return to_jsonb(prior)-'request'-'paid_by';
  end if;
  if exists(select from jsonb_to_recordset(p_allocations) a(source_type text,source_id uuid,amount numeric)
    where a.source_type is null or a.source_type not in ('commission','credit') or a.source_id is null or a.amount is null or a.amount<=0 or a.amount<>round(a.amount,2))
    or (select count(*)<>count(distinct (source_type,source_id)) from jsonb_to_recordset(p_allocations) a(source_type text,source_id uuid)) then
    raise exception 'Invalid payment allocation' using errcode='22023';end if;
  select sum(balance) into net from public.employee_balance_lines(p_barber);
  select sum(a.amount) into amount from jsonb_to_recordset(p_allocations) a(amount numeric);
  if amount>coalesce(net,0) then raise exception 'Payment exceeds employee balance' using errcode='22023';end if;
  if (with balances as materialized(select * from public.employee_balance_lines(p_barber))
    select exists(select from jsonb_to_recordset(p_allocations) a(source_type text,source_id uuid,amount numeric)
      left join balances b on b.id=a.source_id and b.source_type=a.source_type where b.id is null or a.amount>b.balance)) then
    raise exception 'Payment source changed or belongs to another employee' using errcode='40001';end if;
  insert into public.employee_payments(id,barber_id,amount,method,reference,reason,request,paid_by)
    values(p_id,p_barber,amount,p_method,nullif(btrim(p_reference),''),nullif(btrim(p_reason),''),request,auth.uid()) returning * into prior;
  insert into public.employee_payment_lines(payment_id,source_type,source_id,amount)
    select p_id,a.source_type,a.source_id,a.amount from jsonb_to_recordset(p_allocations) a(source_type text,source_id uuid,amount numeric);
  return to_jsonb(prior)-'request'-'paid_by';
end $$;

-- Resolución explícita de comisiones pagadas que después fueron anuladas.
create or replace function public.resolve_employee_adjustment(p_id uuid,p_sale uuid,p_kind text,p_amount numeric,p_method text,p_reference text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.mvp_sales%rowtype;c public.employee_credits%rowtype;paid numeric;resolved numeric;prior public.employee_credits%rowtype;recipient uuid;begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['commission_management']);
  if p_id is null or p_sale is null or p_kind is null or p_kind not in ('cash_recovery','waiver') or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
    or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 or char_length(p_reference)>120
    or (p_kind='cash_recovery' and (p_method is null or p_method not in ('cash','transfer','card','other'))) then raise exception 'Invalid employee adjustment' using errcode='22023';end if;
  if p_kind='waiver' then p_method:=null;p_reference:=null;end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
  select * into prior from public.employee_credits where id=p_id;
  if found then
    if (coalesce(prior.sale_id,prior.source_credit_id),prior.kind,prior.amount,prior.method,prior.reference,prior.reason) is distinct from (p_sale,p_kind,p_amount,p_method,nullif(btrim(p_reference),''),btrim(p_reason)) then
      raise exception 'Adjustment identity already used' using errcode='40001';end if;return to_jsonb(prior)-'created_by';end if;
  select * into s from public.mvp_sales where id=p_sale and voided_at is not null;
  if found then
    recipient:=s.barber_id;select coalesce(sum(amount),0) into paid from public.employee_payment_lines where source_type='commission' and source_id=p_sale;
    if exists(select from public.mvp_settlement_lines where sale_id=p_sale) then paid:=paid+s.commission_amount;end if;
  else
    select * into c from public.employee_credits where id=p_sale and kind='tip' and exists(select from public.mvp_sales where order_id=employee_credits.order_id and voided_at is not null);
    if not found then raise exception 'Select a voided paid service or tip' using errcode='22023';end if;
    recipient:=c.barber_id;select coalesce(sum(amount),0) into paid from public.employee_payment_lines where source_type='credit' and source_id=p_sale;
  end if;
  select coalesce(sum(amount),0) into resolved from public.employee_credits where (sale_id=p_sale or source_credit_id=p_sale) and kind<>'tip';
  if p_amount>paid-resolved then raise exception 'Adjustment exceeds unresolved paid commission' using errcode='22023';end if;
  insert into public.employee_credits(id,barber_id,kind,amount,sale_id,source_credit_id,method,reference,reason,created_by)
    values(p_id,recipient,p_kind,p_amount,s.id,c.id,p_method,nullif(btrim(p_reference),''),btrim(p_reason),auth.uid()) returning * into prior;
  return to_jsonb(prior)-'created_by';
end $$;

revoke all on function public.get_employee_statement(uuid,integer,integer,boolean),
  public.record_employee_payment(uuid,uuid,text,text,text,jsonb),public.resolve_employee_adjustment(uuid,uuid,text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.get_employee_statement(uuid,integer,integer,boolean),
  public.record_employee_payment(uuid,uuid,text,text,text,jsonb),public.resolve_employee_adjustment(uuid,uuid,text,numeric,text,text,text) to authenticated;
create or replace function public.find_employee_payment(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['commission_management']);
  perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
  return (select to_jsonb(p)-'request'-'paid_by' from public.employee_payments p where id=p_id);
end $$;
create or replace function public.get_my_employee_statement(p_page integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare employee uuid;begin
  perform public.require_panel_module(array['my_barber_activity']);
  select barber_id into employee from public.panel_members where user_id=auth.uid() and role='barber';
  if employee is null then raise exception 'Linked employee required' using errcode='42501';end if;
  return public.get_employee_statement(employee,p_page,p_limit,false);
end $$;
revoke all on function public.find_employee_payment(uuid),public.get_my_employee_statement(integer,integer) from public,anon,authenticated;
grant execute on function public.find_employee_payment(uuid),public.get_my_employee_statement(integer,integer) to authenticated;

-- Definición completa: el resumen cuenta pagos avanzados y saldos sin volver a
-- descontar una liquidación ni incluir propinas dentro del ingreso por servicios.
create or replace function public.get_daily_operation(p_day date default (now() at time zone 'America/Guayaquil')::date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare day_start timestamptz:=p_day::timestamp at time zone 'America/Guayaquil';day_end timestamptz:=(p_day+1)::timestamp at time zone 'America/Guayaquil';begin
  perform public.require_panel_module(array['daily_operation']);perform public.require_mvp_owner();
  if p_day is null or not isfinite(p_day) or p_day>(now() at time zone 'America/Guayaquil')::date then raise exception 'Invalid operation date' using errcode='22023';end if;
  return (with sales as materialized(select s.*,coalesce(s.order_id,s.id) checkout_id from public.mvp_sales s where s.voided_at is null and s.created_at>=day_start and s.created_at<day_end),
    balances as materialized(select b.id,coalesce(sum(l.balance),0) as amount,coalesce(sum(l.balance) filter(where l.source_type='commission'),0) as commissions
      from public.mvp_barbers b left join lateral public.employee_balance_lines(b.id) l on true group by b.id),
    barbers as(select barber_id as id,coalesce(max(barber_name),'Sin barbero registrado') as name,count(*) filter(where item_kind='service') as services,
      sum(amount) as revenue,sum(commission_amount) as commissions from sales group by barber_id),
    methods as(select payment_method,count(distinct checkout_id) as visits,sum(amount) as amount from sales group by payment_method),
    recent as(select s.checkout_id as id,min(s.created_at) as created_at,bool_and(s.time_recorded) as time_recorded,coalesce(max(c.name),max(c.phone)) as client_name,
      string_agg(s.service_name,', ' order by s.line_number,s.id) as services,s.payment_method,sum(s.amount) as amount
      from sales s left join public.mvp_clients c on c.id=s.client_id group by s.checkout_id,s.payment_method order by created_at desc,s.checkout_id limit 5)
    select jsonb_build_object('day',p_day,'revenue',coalesce(sum(s.amount),0),'commissions',coalesce(sum(s.commission_amount),0),
      'after_commissions',coalesce(sum(s.amount),0)-coalesce(sum(s.commission_amount),0),'services',count(*) filter(where s.item_kind='service'),
      'visits',count(distinct s.checkout_id),'identified_clients',count(distinct s.client_id),'unassigned_services',count(*) filter(where s.item_kind='service' and s.barber_id is null),
      'paid_to_team',coalesce((select sum(amount) from public.mvp_settlements where paid_at>=day_start and paid_at<day_end),0)
        +coalesce((select sum(amount) from public.employee_payments where paid_at>=day_start and paid_at<day_end),0),
      'pending_commissions',coalesce((select sum(greatest(commissions,0)) from balances),0),
      'pending_team_balance',coalesce((select sum(greatest(amount,0)) from balances),0),
      'unallocated_tips',coalesce((select sum(o.tip) from public.mvp_orders o where o.tip>0 and o.tip_distribution is null and exists(select from public.mvp_sales s where s.order_id=o.id and s.voided_at is null)),0),
      'by_barber',(select coalesce(jsonb_agg(to_jsonb(b) order by b.revenue desc,b.name),'[]'::jsonb) from barbers b),
      'by_payment',(select coalesce(jsonb_agg(to_jsonb(m) order by m.amount desc,m.payment_method),'[]'::jsonb) from methods m),
      'recent_orders',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id),'[]'::jsonb) from recent r)) from sales s);
end $$;

insert into public.natgold_schema_versions(version) values('20261219_payments') on conflict do nothing;
notify pgrst,'reload schema';
commit;
