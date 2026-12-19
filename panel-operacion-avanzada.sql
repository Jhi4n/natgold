-- Aplicar DESPUÉS de panel-caja-rapida.sql. No volver a ejecutar migraciones antiguas después.
begin;
do $$ begin
  if to_regprocedure('public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer)') is null then
    raise exception 'Primero instala panel-caja-rapida.sql.';
  end if;
end $$;

create table if not exists public.natgold_schema_versions(version text primary key,installed_at timestamptz not null default now());
alter table public.natgold_schema_versions enable row level security;
revoke all on public.natgold_schema_versions from public,anon,authenticated;

-- Contrato público único. Los escritores anteriores quedan internos: siguen disponibles
-- para sus dependencias SECURITY DEFINER y para conservar el historial existente.
-- BEGIN VERSIONED COMMERCE CORE
CREATE OR REPLACE FUNCTION public.record_mvp_sale(p_id uuid, p_service_id integer, p_barber_id uuid, p_amount numeric, p_payment_method text, p_channel text, p_client_id uuid DEFAULT NULL::uuid, p_promotion_id text DEFAULT NULL::text, p_gold_eligible boolean DEFAULT false)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  saved public.mvp_sales%rowtype;
  service public.mvp_services%rowtype;
  barber public.mvp_barbers%rowtype;
  promotion jsonb;
  promotion_id text := nullif(btrim(p_promotion_id), '');
  promotion_starts timestamptz;
  promotion_ends timestamptz;
  promotion_price numeric;
  gold_eligible boolean := coalesce(p_gold_eligible, false);
  sold_at timestamptz := statement_timestamp();
begin
  perform public.require_panel_module('{advanced_sales,staff_checkout}'::text[]);
  perform public.require_mvp_staff();
  if p_id is null then raise exception 'Sale ID required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text, 0));

  select s.* into saved from public.mvp_sales s where s.id = p_id;
  if saved.id is not null then
    if (saved.service_id, saved.barber_id, saved.amount, saved.payment_method, saved.channel,
        saved.client_id, saved.promotion_id, saved.gold_eligible) is distinct from
       (p_service_id, p_barber_id, p_amount, p_payment_method, p_channel,
        p_client_id, promotion_id, gold_eligible) then
      raise exception 'Sale ID already used' using errcode = '40001';
    end if;
    return next public.mvp_sale_summary(saved, public.is_mvp_owner());
    return;
  end if;

  if p_amount is null or p_amount < 0 or p_amount > 9999999999.99 or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid sale amount' using errcode = '22023';
  end if;
  if gold_eligible and (p_client_id is null or p_amount<=0) then
    raise exception 'Gold campaign requires an identified paid visit' using errcode = '22023';
  end if;

  select s.* into service from public.mvp_services s where s.id = p_service_id and s.active for share;
  select b.* into barber from public.mvp_barbers b where b.id = p_barber_id and b.active for share;
  perform public.pos_validate_seller(p_service_id,p_barber_id); if service.id is null then
    raise exception 'Service and barber must be active' using errcode = '22023';
  end if;

  if promotion_id is not null then
    select offer.value into promotion from public.site_content sc
      cross join lateral jsonb_array_elements(case when jsonb_typeof(sc.data->'offers') = 'array'
        then sc.data->'offers' else '[]'::jsonb end) offer(value)
      where sc.id = 1 and offer.value->>'id' = promotion_id
        and coalesce(offer.value->>'kind', 'promotion') = 'promotion'
        and offer.value->>'service' = p_service_id::text
      limit 1 for share of sc;
    begin
      promotion_starts := ((promotion->>'starts') || '-05:00')::timestamptz;
      promotion_ends := ((promotion->>'ends') || '-05:00')::timestamptz;
      promotion_price := (promotion->>'price')::numeric;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
      raise exception 'Invalid promotion' using errcode = '22023';
    end;
    if promotion_starts is null or promotion_ends is null or sold_at < promotion_starts or sold_at >= promotion_ends
      or promotion_price is distinct from p_amount or nullif(btrim(promotion->>'title'), '') is null then
      raise exception 'Promotion must be active for this service and amount' using errcode = '22023';
    end if;
  end if;

  insert into public.mvp_sales as s (
    id, client_id, service_id, barber_id, service_name, barber_name, amount, payment_method, channel,
    commission_percent, commission_amount, promotion_id, promotion_title, gold_eligible, created_at, registered_by
  ) values (
    p_id, p_client_id, service.id, barber.id, service.name, barber.name, p_amount, p_payment_method, p_channel,
    coalesce(barber.commission_percent,0), round(p_amount * coalesce(barber.commission_percent,0) / 100, 2), promotion_id,
    promotion->>'title', gold_eligible, sold_at, auth.uid()
  ) returning s.* into saved;
  return next public.mvp_sale_summary(saved, public.is_mvp_owner());
end;
$function$
;
CREATE OR REPLACE FUNCTION public.record_mvp_order(p_id uuid, p_client_id uuid, p_payment_method text, p_channel text, p_gold_eligible boolean, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_access boolean := public.is_mvp_owner();
  payload jsonb := jsonb_build_object('client_id',p_client_id,'payment_method',p_payment_method,
    'channel',p_channel,'gold_eligible',coalesce(p_gold_eligible,false),'lines',p_lines);
  original jsonb;
  original_staff uuid;
  payment_settings text[];
  line record;
  configured numeric;
  subtotal numeric;
  line_id uuid;
  checkout_position smallint := 0;
  gold boolean := coalesce(p_gold_eligible,false);
begin
  perform public.require_panel_module('{advanced_sales,staff_checkout}'::text[]);
  perform public.require_mvp_staff();
  if public.panel_role()='reception' and p_gold_eligible then
    perform public.require_panel_module(array['golden_customer_campaign']);
  end if;
  if p_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Sale and lines required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'One to twenty service lines required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:' || p_id::text,0));
  select o.request,o.registered_by into original,original_staff from public.mvp_orders o where o.id = p_id;
  if found then
    if not owner_access and original_staff is distinct from auth.uid() then
      raise exception 'Sale access required' using errcode = '42501';
    end if;
    if original is distinct from payload then raise exception 'Sale ID already used' using errcode = '40001'; end if;
    return public.mvp_order_summary(p_id,owner_access);
  end if;
  if exists (select from public.mvp_sales s where s.id = p_id) then
    raise exception 'Sale ID already used' using errcode = '40001';
  end if;
  select s.methods into payment_settings from public.mvp_payment_settings s where s.id for share;
  if p_payment_method is null or not (p_payment_method = any(payment_settings)) then
    raise exception 'Payment method not configured' using errcode = '22023';
  end if;
  if p_gold_eligible then perform public.require_operational_gold_campaign(); end if;
  insert into public.mvp_orders (id,request,registered_by) values (p_id,payload,auth.uid());
  for line in select * from jsonb_to_recordset(p_lines) l(service_id integer, barber_id uuid, amount numeric, promotion_id text) loop
    if line.amount is null or not line.amount between 0 and 9999999999.99 or line.amount <> round(line.amount,2) then
      raise exception 'Invalid sale amount' using errcode = '22023';
    end if;
    perform public.pos_validate_seller(line.service_id,line.barber_id);
    select s.price into configured from public.mvp_services s where s.id = line.service_id and s.active for share;
    if not found then raise exception 'Service must be active' using errcode = '22023'; end if;
    configured := coalesce((select p.price from public.mvp_barber_prices p
      where p.barber_id = line.barber_id and p.service_id = line.service_id), configured);
    line.promotion_id := nullif(btrim(line.promotion_id),'');
    if line.promotion_id is null then perform public.pos_validate_price(line.service_id,line.barber_id,line.amount,configured); end if;
    if line.promotion_id is not null and line.amount > configured then
      raise exception 'Promotion exceeds the configured price' using errcode = '22023';
    end if;
    subtotal := greatest(configured, line.amount);
    line_id := gen_random_uuid();
    checkout_position := checkout_position + 1;
    perform public.record_mvp_sale(line_id,line.service_id,line.barber_id,line.amount,p_payment_method,p_channel,
      p_client_id,line.promotion_id,gold and line.amount>0 and (select item_kind='service' from public.mvp_services where id=line.service_id));
    update public.mvp_sales s set order_id = p_id, line_number = checkout_position,
      item_kind = c.item_kind, commission_percent = case when c.item_kind='product' then c.product_commission_percent else s.commission_percent end,
       commission_amount = case when c.item_kind='product' then round(s.amount*c.product_commission_percent/100,2) else s.commission_amount end,
       list_price = subtotal, discount_amount = subtotal - line.amount from public.mvp_services c
      where s.id = line_id and c.id=line.service_id;
    if line.amount>0 and (select item_kind='service' from public.mvp_services where id=line.service_id) then gold := false; end if;
  end loop;
  return public.mvp_order_summary(p_id,owner_access);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.record_mvp_checkout(p_id uuid, p_client_id uuid, p_payment_method text, p_channel text, p_gold_eligible boolean, p_lines jsonb, p_tip numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare existed boolean; old_tip numeric; result jsonb;
begin
  perform public.require_mvp_staff();
  perform public.require_panel_module(array['advanced_sales','staff_checkout']);
  if p_tip is null or not p_tip between 0 and 9999999999.99 or p_tip<>round(p_tip,2) then
    raise exception 'Invalid tip' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id::text,0));
  select true,tip into existed,old_tip from public.mvp_orders where id=p_id;
  -- The inner endpoint validates identity, payload and the registering employee.
  result:=public.record_mvp_order(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines);
  if existed and old_tip is distinct from p_tip then
    raise exception 'Sale ID already used with a different tip' using errcode='40001';
  end if;
  if not coalesce(existed,false) then update public.mvp_orders set tip=p_tip where id=p_id; end if;
  return public.mvp_order_summary(p_id,public.is_mvp_owner());
end;
$function$
;
CREATE OR REPLACE FUNCTION public.record_pos_checkout(p_id uuid, p_client_id uuid, p_payment_method text, p_channel text, p_gold_eligible boolean, p_lines jsonb, p_tip numeric, p_received numeric, p_reference text, p_note text, p_draft_id uuid DEFAULT NULL::uuid, p_draft_revision integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare payload jsonb;prior jsonb;d public.pos_checkout_drafts%rowtype;line record;snapshot jsonb;snapshots jsonb:='[]'::jsonb;
  total numeric;result jsonb;note text:=nullif(btrim(p_note),'');reference text:=nullif(btrim(p_reference),'');begin
  perform public.require_pos_staff();
  if p_id is null then raise exception 'Sale ID required' using errcode='22023';end if;
  payload:=jsonb_build_object('client',p_client_id,'payment',p_payment_method,'channel',p_channel,'gold',p_gold_eligible,'lines',p_lines,
    'tip',p_tip,'received',p_received,'reference',reference,'note',note,'draft',p_draft_id,'revision',p_draft_revision);
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id,0));
  select pos_request into prior from public.mvp_orders where id=p_id;
  if found then
    if prior is distinct from payload then raise exception 'Sale ID already used' using errcode='40001';end if;
    return public.record_mvp_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip);
  end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
    or char_length(note)>500 or char_length(reference)>120 then raise exception 'Invalid checkout' using errcode='22023';end if;
  select sum(amount) into total from jsonb_to_recordset(p_lines) l(amount numeric);total:=total+p_tip;
  if p_payment_method='cash' then
    if p_received is null or p_received<>round(p_received,2) or not p_received between total and 9999999999999.99 then
      raise exception 'Cash received must cover the total' using errcode='22023';end if;
  elsif p_received is not null then raise exception 'Cash received applies to cash payments' using errcode='22023';end if;
  if p_draft_id is not null then
    select * into d from public.pos_checkout_drafts where id=p_draft_id for update;
    if not found or d.registered_by<>auth.uid() then raise exception 'Draft unavailable' using errcode='42501';end if;
    if d.revision is distinct from p_draft_revision then raise exception 'Draft changed' using errcode='40001';end if;
  end if;
  perform 1 from public.mvp_services where id in(select (value->>'service_id')::integer from jsonb_array_elements(p_lines)) for share;
  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
    if char_length(line.value->>'note')>240 then raise exception 'Item note too long' using errcode='22023';end if;
    snapshot:=public.pos_combo_snapshot((line.value->>'service_id')::integer,line.value->'choices');
    snapshots:=snapshots||jsonb_build_array(snapshot);
  end loop;
  -- An included component may only be charged again when explicitly requested as an extra.
  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
    if not coalesce((line.value->>'as_extra')::boolean,false) and exists(
      select from jsonb_array_elements(snapshots) s cross join lateral jsonb_array_elements(coalesce(s->'included','[]'::jsonb)) part
      where (part->>'catalog_id')::integer=(line.value->>'service_id')::integer) then
      raise exception 'This item is included in a combo; mark an additional paid unit' using errcode='22023';end if;
  end loop;
  result:=public.record_mvp_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip);
  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
    update public.mvp_sales set combo_details=nullif(snapshots->((line.ordinality-1)::integer),'null'::jsonb),
      item_note=nullif(btrim(line.value->>'note'),''),as_extra=coalesce((line.value->>'as_extra')::boolean,false)
      where order_id=p_id and line_number=line.ordinality;
  end loop;
  update public.mvp_orders set cash_received=p_received,payment_reference=reference,checkout_note=note,pos_request=payload where id=p_id;
  if p_draft_id is not null then delete from public.pos_checkout_drafts where id=p_draft_id;end if;
  return public.mvp_order_summary(p_id,public.is_mvp_owner());
end $function$
;
CREATE OR REPLACE FUNCTION public.mvp_order_summary(p_id uuid, owner_access boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with lines as materialized (
    select s.* from public.mvp_sales s where coalesce(s.order_id,s.id) = p_id
  )
  select jsonb_build_object(
    'id', p_id, 'client_id', head.client_id, 'client_name', c.name,
    'payment_method', head.payment_method, 'channel', head.channel, 'created_at', head.created_at,
    'voided_at', head.voided_at, 'void_reason', head.void_reason,
    'tip', (select o.tip from public.mvp_orders o where o.id=p_id),
       'amount', (select sum(s.amount) from lines s),
    'subtotal', (select sum(coalesce(s.list_price,s.amount)) from lines s),
    'discount', (select sum(coalesce(s.discount_amount,0)) from lines s),
    'commission_amount', case when owner_access then (select sum(s.commission_amount) from lines s) end,
    'time_recorded', (select bool_and(s.time_recorded) from lines s), 'cash_received',(select o.cash_received from public.mvp_orders o where o.id=p_id),
       'cash_change',(select o.cash_received-(select sum(s.amount) from lines s)-coalesce(o.tip,0) from public.mvp_orders o where o.id=p_id),
       'payment_reference',(select o.payment_reference from public.mvp_orders o where o.id=p_id),
       'checkout_note',(select o.checkout_note from public.mvp_orders o where o.id=p_id), 'lines', (select jsonb_agg(public.mvp_sale_summary(s, owner_access) order by s.line_number, s.id) from lines s)
  )
  from (select * from lines order by created_at, id limit 1) head
  left join public.mvp_clients c on c.id = head.client_id;
$function$
;
-- END VERSIONED COMMERCE CORE

create or replace function public.record_sale(p_id uuid,p_client_id uuid,p_payment_method text,p_channel text,p_gold_eligible boolean,
  p_lines jsonb,p_tip numeric,p_received numeric,p_reference text,p_note text,p_draft_id uuid default null,p_draft_revision integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_pos_staff();
  return public.record_pos_checkout(p_id,p_client_id,p_payment_method,p_channel,p_gold_eligible,p_lines,p_tip,p_received,p_reference,p_note,p_draft_id,p_draft_revision);
end $$;
revoke all on function public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean),
  public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb),public.record_mvp_checkout(uuid,uuid,text,text,boolean,jsonb,numeric),
  public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer),
  public.record_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer) from public,anon,authenticated;
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261219_payments') then
    grant execute on function public.record_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer) to authenticated;
  end if;
end $$;

create index if not exists pos_drafts_status_page_idx on public.pos_checkout_drafts(registered_by,status,updated_at desc,id);
create index if not exists mvp_sales_live_service_date_idx on public.mvp_sales(created_at,service_id) where voided_at is null;

-- Una agregación del día en vez de una subconsulta por cada artículo.
create or replace function public.get_pos_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare catalog jsonb;begin
  perform public.require_pos_staff();catalog:=public.get_mvp_checkout_catalog();
  return catalog||jsonb_build_object('pos_ready',true,'checkout_api',case when exists(select from public.natgold_schema_versions where version='20261219_payments') then 'complete_sale' else 'record_sale' end,'schema_version','20261219_operations',
    'services',(with frequency as (
      select service_id,count(*) as units from public.mvp_sales where voided_at is null
        and created_at>=((now() at time zone 'America/Guayaquil')::date::timestamp at time zone 'America/Guayaquil')
        and created_at<(((now() at time zone 'America/Guayaquil')::date+1)::timestamp at time zone 'America/Guayaquil') group by service_id)
      select coalesce(jsonb_agg(value||jsonb_build_object('seller_required',s.item_kind='service' or s.product_commission_percent>0,
        'frequency',coalesce(f.units,0)) order by s.id),'[]'::jsonb)
      from jsonb_array_elements(catalog->'services') e(value) join public.mvp_services s on s.id=(value->>'id')::integer
      left join frequency f on f.service_id=s.id));
end $$;

create or replace function public.get_saved_sales(p_status text default null,p_query text default '',p_page integer default 0,p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare search text:=lower(btrim(coalesce(p_query,'')));begin
  perform public.require_pos_staff();
  if (p_status is not null and p_status not in ('draft','pending')) or p_page is null or p_page<0 or p_page>100000
    or p_limit is null or p_limit not between 1 and 100 or char_length(search)>100 then raise exception 'Invalid saved sales filter' using errcode='22023';end if;
  return (with own as materialized(select * from public.pos_checkout_drafts where registered_by=auth.uid()),
    filtered as materialized(select * from own where (p_status is null or status=p_status) and (search='' or
      strpos(lower(coalesce(payload->'client'->>'name','')||' '||coalesce(payload->'client'->>'phone','')||' '||id::text),search)>0)),
    page as(select * from filtered order by updated_at desc,id offset p_page*p_limit limit p_limit)
    select jsonb_build_object('total',(select count(*) from filtered),'pending_total',(select count(*) from own where status='pending'),
      'draft_total',(select count(*) from own where status='draft'),'page',p_page,'limit',p_limit,
      'drafts',(select coalesce(jsonb_agg(to_jsonb(p)-'registered_by' order by updated_at desc,id),'[]'::jsonb) from page p)));
end $$;
revoke all on function public.get_saved_sales(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.get_saved_sales(text,text,integer,integer) to authenticated;

create or replace function public.save_combo_definition(p_id integer,p_expected jsonb,p_definition jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_definition jsonb;part jsonb;g jsonb;keys text[]:='{}';group_keys text[]:='{}';begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['configuration']);
  select combo_definition into current_definition from public.mvp_services where id=p_id and item_kind='service' for update;
  if not found then raise exception 'Selecciona un servicio para configurar su composición.' using errcode='22023';end if;
  if current_definition is not distinct from p_definition then return jsonb_build_object('id',p_id,'combo_definition',current_definition);end if;
  if current_definition is distinct from p_expected then raise exception 'La composición cambió. Actualiza el catálogo antes de editar.' using errcode='40001';end if;
  if p_definition is not null then
    if jsonb_typeof(p_definition)<>'object' or jsonb_typeof(p_definition->'included') is distinct from 'array' or jsonb_typeof(p_definition->'groups') is distinct from 'array'
      or octet_length(p_definition::text)>65536 or jsonb_array_length(p_definition->'included')>20 or jsonb_array_length(p_definition->'groups')>10 then
      raise exception 'Revisa los componentes y grupos de elección del combo.' using errcode='22023';end if;
    for g in select * from jsonb_array_elements(p_definition->'groups') loop
      if jsonb_typeof(g)<>'object' or coalesce(g->>'key','')!~'^[a-z][a-z0-9_-]{0,39}$' or coalesce(char_length(btrim(g->>'label')),0) not between 1 and 80
        or g->>'key'=any(group_keys) or jsonb_typeof(g->'options') is distinct from 'array' or jsonb_array_length(g->'options') not between 1 and 20 then
        raise exception 'Cada grupo debe tener un nombre y opciones válidas.' using errcode='22023';end if;
      group_keys:=array_append(group_keys,g->>'key');
    end loop;
    for part in select value from jsonb_array_elements(p_definition->'included')
      union all select o from jsonb_array_elements(p_definition->'groups') gr cross join lateral jsonb_array_elements(gr->'options') o loop
      if jsonb_typeof(part)<>'object' or coalesce(part->>'key','')!~'^[a-z][a-z0-9_-]{0,39}$' or coalesce(char_length(btrim(part->>'label')),0) not between 1 and 80
        or part->>'key'=any(keys) then raise exception 'Cada complemento debe tener un nombre y una identidad única.' using errcode='22023';end if;
      keys:=array_append(keys,part->>'key');
      if part->'catalog_id' is not null and part->'catalog_id'<>'null'::jsonb then
        if jsonb_typeof(part->'catalog_id')<>'number' or not exists(select from public.mvp_services where id=(part->>'catalog_id')::integer and id<>p_id and combo_definition is null) then
          raise exception 'Vincula cada complemento a un artículo simple del catálogo o déjalo sin artículo independiente.' using errcode='22023';end if;
      end if;
    end loop;
  end if;
  update public.mvp_services set combo_definition=p_definition where id=p_id;
  return jsonb_build_object('id',p_id,'combo_definition',p_definition);
end $$;
revoke all on function public.save_combo_definition(integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_combo_definition(integer,jsonb,jsonb) to authenticated;

create table if not exists public.cancelled_financial_attempts(kind text not null check(kind in ('sale','payment')),id uuid not null,
  registered_by uuid not null references auth.users(id),reason text not null,created_at timestamptz not null default now(),primary key(kind,id));
alter table public.cancelled_financial_attempts enable row level security;
revoke all on public.cancelled_financial_attempts from public,anon,authenticated;
create or replace function public.guard_financial_attempt()
returns trigger language plpgsql security definer set search_path='' as $$ begin
  if tg_argv[0]='sale' then perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||new.id,0));
  else perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));end if;
  if exists(select from public.cancelled_financial_attempts where kind=tg_argv[0] and id=new.id) then raise exception 'Financial attempt was cancelled' using errcode='40001';end if;
  return new;
end $$;
drop trigger if exists natgold_sale_attempt on public.mvp_orders;
create trigger natgold_sale_attempt before insert on public.mvp_orders for each row execute function public.guard_financial_attempt('sale');
create or replace function public.cancel_financial_attempt(p_kind text,p_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare staff uuid;result jsonb;begin
  if p_kind='sale' then perform public.require_pos_staff();perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id,0));
    select registered_by into staff from public.mvp_orders where id=p_id;
    if found then
      if staff is distinct from auth.uid() and not public.is_mvp_owner() then raise exception 'Sale access required' using errcode='42501';end if;
      return jsonb_build_object('state','confirmed','record',public.mvp_order_summary(p_id,public.is_mvp_owner()));
    end if;
  elsif p_kind='payment' then
    perform public.require_mvp_owner();perform public.require_panel_module(array['commission_management']);
    perform pg_advisory_xact_lock(hashtextextended('natgold-settlement',0));
    if to_regclass('public.employee_payments') is null then raise exception 'Instala los pagos avanzados.' using errcode='22023';end if;
    select to_jsonb(p)-'request'-'paid_by' into result from public.employee_payments p where id=p_id;
    if found then return jsonb_build_object('state','confirmed','record',result);end if;
  else raise exception 'Invalid attempt kind' using errcode='22023';end if;
  if p_id is null or p_reason is null or char_length(btrim(p_reason)) not between 3 and 240 then raise exception 'Attempt identity and reason required' using errcode='22023';end if;
  select registered_by into staff from public.cancelled_financial_attempts where kind=p_kind and id=p_id;
  if found and staff is distinct from auth.uid() and not public.is_mvp_owner() then raise exception 'Attempt access required' using errcode='42501';end if;
  insert into public.cancelled_financial_attempts(kind,id,registered_by,reason) values(p_kind,p_id,auth.uid(),btrim(p_reason)) on conflict do nothing;
  return jsonb_build_object('state','cancelled');
end $$;
revoke all on function public.guard_financial_attempt(),public.cancel_financial_attempt(text,uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_financial_attempt(text,uuid,text) to authenticated;

insert into public.natgold_schema_versions(version) values('20261219_operations') on conflict do nothing;
-- Fallar antes de confirmar si la instalación vuelve a abrir escritores internos.
do $$ declare signature text;begin
  foreach signature in array array['public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)',
    'public.record_mvp_checkout(uuid,uuid,text,text,boolean,jsonb,numeric)',
    'public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer)'] loop
    if has_function_privilege('authenticated',signature,'EXECUTE') then raise exception 'Escritor interno expuesto: %',signature;end if;
  end loop;
end $$;
notify pgrst,'reload schema';
commit;
