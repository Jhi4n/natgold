-- Apply AFTER panel-basico.sql. Accept staff-confirmed basic visits from every
-- arrival channel while retaining their original attribution and campaign dates.
begin;

-- Identity remains required for an eligible sale. Advanced checkout keeps its
-- existing validation in record_mvp_sale; no commercial row is rewritten.
do $migration$
declare item record;
begin
  for item in select conname from pg_constraint
    where conrelid='public.mvp_sales'::regclass and contype='c'
      and pg_get_constraintdef(oid) ~ '\mgold_eligible\M' loop
    execute format('alter table public.mvp_sales drop constraint %I',item.conname);
  end loop;
end;
$migration$;
alter table public.mvp_sales add constraint mvp_sales_gold_eligibility_check
  check (not gold_eligible or client_id is not null);

create or replace function public.gold_campaign_progress(p_target integer)
returns table (valid_visits integer, winning_sale_id uuid)
language sql stable security definer set search_path = '' as $$
  with eligible as materialized (
    select distinct on (e.client_id) e.position,e.sale_id
    from public.gold_campaign c join public.gold_campaign_entries e on e.cycle_id=c.cycle_id
    join public.mvp_sales s on s.id=e.sale_id
    where c.id=1 and s.voided_at is null and s.gold_eligible and s.client_id=e.client_id
    order by e.client_id,e.position
  )
  select (select count(*)::integer from eligible),
    (select e.sale_id from eligible e where p_target is not null order by e.position offset (p_target-1) limit 1);
$$;

create or replace function public.capture_gold_campaign_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare campaign public.gold_campaign%rowtype;
begin
  if not new.gold_eligible or new.client_id is null then return new; end if;
  select * into campaign from public.gold_campaign c where c.id=1 for update;
  if campaign.approved_at is null or campaign.ended_at is not null or new.created_at<campaign.approved_at then
    return new;
  end if;
  if exists(select from public.gold_campaign_entries e join public.mvp_sales s on s.id=e.sale_id
    where e.cycle_id=campaign.cycle_id and e.client_id=new.client_id and s.voided_at is null) then
    return new;
  end if;
  if (select p.valid_visits from public.gold_campaign_progress(campaign.target) p)<campaign.target then
    insert into public.gold_campaign_entries(cycle_id,client_id,sale_id)
    values(campaign.cycle_id,new.client_id,new.id);
  end if;
  return new;
end;
$$;

-- Keep the basic RPC signatures, transaction, permission checks, idempotency and
-- correction audit. Remove only the old web-channel eligibility conditions.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.record_basic_visit(uuid,integer,numeric,text,text,text,uuid,text,text,boolean)'::regprocedure);
  definition:=replace(definition,'p_channel<>''web'' or client_key is null or p_amount<=0','client_key is null or p_amount<=0');
  definition:=replace(definition,'Identify an eligible paid web visit','Identify an eligible paid visit');
  execute definition;

  definition:=pg_get_functiondef('public.correct_basic_visit(uuid,timestamptz,integer,numeric,text,text,text,text)'::regprocedure);
  definition:=replace(definition,'(p_channel<>''web'' or p_amount<=0)','(p_amount<=0)');
  execute definition;
end;
$migration$;

create or replace function public.confirm_basic_gold_visit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare sale public.mvp_sales%rowtype; campaign public.gold_campaign%rowtype;
begin
  perform public.require_panel_module(array['visit_registration']);
  perform public.require_panel_module(array['golden_customer_campaign']);
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select * into sale from public.mvp_sales where id=p_id and voided_at is null for update;
  if not found or sale.client_id is null or sale.amount<=0 then
    raise exception 'An identified paid visit is required' using errcode='22023',detail='GOLD_VISIT_NOT_ELIGIBLE';
  end if;
  select * into campaign from public.gold_campaign where id=1 for update;
  if exists(select from public.gold_campaign_entries where sale_id=p_id and cycle_id=campaign.cycle_id) then return; end if;
  if exists(select from public.gold_campaign_entries where sale_id=p_id) then
    raise exception 'Visit already belongs to a previous campaign' using errcode='22023',detail='GOLD_VISIT_PREVIOUS_CAMPAIGN';
  end if;
  if campaign.approved_at is null then
    raise exception 'Campaign is not published' using errcode='22023',detail='GOLD_CAMPAIGN_NOT_PUBLISHED';
  end if;
  if campaign.ended_at is not null then
    raise exception 'Campaign is closed' using errcode='22023',detail='GOLD_CAMPAIGN_CLOSED';
  end if;
  if sale.created_at<campaign.approved_at then
    raise exception 'Visit predates campaign publication' using errcode='22023',detail='GOLD_VISIT_BEFORE_CAMPAIGN';
  end if;
  if exists(select from public.gold_campaign_entries e join public.mvp_sales s on s.id=e.sale_id
    where e.cycle_id=campaign.cycle_id and e.client_id=sale.client_id and s.voided_at is null) then
    raise exception 'Customer already participates' using errcode='22023',detail='GOLD_CUSTOMER_ALREADY_PARTICIPATING';
  end if;
  if (select valid_visits from public.gold_campaign_progress(campaign.target))>=campaign.target then
    raise exception 'Campaign goal reached' using errcode='22023',detail='GOLD_CAMPAIGN_GOAL_REACHED';
  end if;
  update public.mvp_sales set gold_eligible=true where id=p_id;
end;
$$;

revoke all on function public.gold_campaign_progress(integer),public.capture_gold_campaign_entry(),
  public.confirm_basic_gold_visit(uuid) from public,anon,authenticated;
grant execute on function public.confirm_basic_gold_visit(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
