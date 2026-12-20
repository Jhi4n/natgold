-- Aplicar después de las tres migraciones de operación avanzada.
-- Catálogo comercial acordado: Plus / Premium / VIP, con precio cerrado y corte incluido.
begin;
do $$ begin
  if to_regprocedure('public.complete_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer,jsonb)') is null then
    raise exception 'Primero instala la operación, los pagos y los clientes avanzados.';
  end if;
end $$;

alter table public.mvp_services add column if not exists combo_tier smallint check(combo_tier between 1 and 3);
create unique index if not exists mvp_services_combo_tier_idx on public.mvp_services(combo_tier) where combo_tier is not null;

do $catalog$
declare r record;cuts jsonb;drinks jsonb;definition jsonb;wash integer;beard integer;brows integer;coffee integer;tea integer;water integer;cookies integer;next_id integer;begin
  perform pg_advisory_xact_lock(hashtextextended('natgold-catalog-service',0));
  if exists(select from public.natgold_schema_versions where version='20261219_pos_combos') then return;end if;
  if (select count(*) from public.mvp_services where pos_key in ('corte-plus','corte-premium','corte-vip','classic-men','fade','taper','mullet','corte-tijera','lavado-capilar','cafe','te','galletas-coco'))<>12 then
    raise exception 'Faltan conceptos del catálogo de Caja rápida. Revisa sus claves antes de activar los combos.';
  end if;
  select id into water from public.mvp_services where pos_key='agua-mineral';
  if water is null then
    if exists(select from public.mvp_services where slug='agua-mineral' or lower(name)='agua mineral') then
      raise exception 'Ya existe Agua mineral sin su clave de catálogo. Vincúlala a pos_key=agua-mineral antes de continuar.';end if;
    select coalesce(max(id),-1)+1 into next_id from public.mvp_services;
    insert into public.mvp_services(id,slug,name,duration_minutes,active,price,item_kind,product_commission_percent,pos_key,pos_category,reference_price,price_mode,pos_featured)
      values(next_id,'agua-mineral','Agua mineral',0,true,.50,'product',0,'agua-mineral','drinks',.50,'fixed',true) returning id into water;
  end if;
  select id into wash from public.mvp_services where pos_key='lavado-capilar';select id into coffee from public.mvp_services where pos_key='cafe';
  select id into tea from public.mvp_services where pos_key='te';select id into cookies from public.mvp_services where pos_key='galletas-coco';
  select id into beard from public.mvp_services where slug='barba';select id into brows from public.mvp_services where slug='cejas';
  select jsonb_build_object('key','cut','label','Tipo de corte','options',jsonb_agg(jsonb_build_object('key',v.key,'label',v.label,'catalog_id',s.id) order by v.position)) into cuts
    from (values('classic-men','classic','Classic Men',1),('fade','fade','Fade',2),('taper','taper','Taper',3),('mullet','mullet','Mullet',4),('corte-tijera','scissors','Tijera',5)) v(sku,key,label,position)
      join public.mvp_services s on s.pos_key=v.sku;
  drinks:=jsonb_build_object('key','drink','label','Bebida','options',jsonb_build_array(
    jsonb_build_object('key','water','label','Agua','catalog_id',water),jsonb_build_object('key','coffee','label','Café','catalog_id',coffee),jsonb_build_object('key','tea','label','Té','catalog_id',tea)));
  for r in select * from (values('corte-plus',1,5.00),('corte-premium',2,8.00),('corte-vip',3,15.00)) v(sku,tier,price) loop
    definition:=jsonb_build_object('included',jsonb_build_array(jsonb_build_object('key','mask','label','Mascarilla negra'),jsonb_build_object('key','advice','label','Asesoría')),
      'groups',jsonb_build_array(cuts,drinks));
    if r.tier>=2 then definition:=jsonb_set(definition,'{included}',definition->'included'||jsonb_build_array(
      jsonb_build_object('key','wash','label','Lavado capilar','catalog_id',wash),jsonb_build_object('key','hydration','label','Hidratación')));end if;
    if r.tier=2 then definition:=jsonb_set(definition,'{groups}',jsonb_build_array(cuts,jsonb_build_object('key','finish','label','Complemento','options',jsonb_build_array(
      jsonb_build_object('key','beard','label','Barba','catalog_id',beard),jsonb_build_object('key','brows','label','Cejas','catalog_id',brows))),drinks));end if;
    if r.tier=3 then
      definition:=jsonb_set(definition,'{included}',definition->'included'||jsonb_build_array(jsonb_build_object('key','booking','label','Agendamiento'),jsonb_build_object('key','cookies','label','Galletas','catalog_id',cookies)));
      definition:=jsonb_set(definition,'{groups}',jsonb_build_array(cuts,drinks,
        jsonb_build_object('key','facial','label','Confirmación','options',jsonb_build_array(jsonb_build_object('key','facial','label','Limpieza facial'))),
        jsonb_build_object('key','massage','label','Confirmación','options',jsonb_build_array(jsonb_build_object('key','massage','label','Masaje 5 min')))));
    end if;
    update public.mvp_services set combo_tier=r.tier,price=r.price,reference_price=r.price,minimum_price=null,price_mode='fixed',active=true,pos_featured=true,
      combo_definition=definition,pos_note='Precio cerrado. El tipo de corte y los complementos se incluyen sin recargo.' where pos_key=r.sku;
  end loop;
end $catalog$;

do $$ begin
  if not exists(select from pg_constraint where conrelid='public.mvp_services'::regclass and conname='closed_combo_catalog') then
    alter table public.mvp_services add constraint closed_combo_catalog check(combo_tier is null or (price is not null and price>0 and price_mode='fixed' and item_kind='service'));
  end if;
end $$;

-- La misma tarifa para todos los tipos de corte y profesionales. Las promociones
-- no cambian este paquete cerrado; su precio se administra en el catálogo.
create or replace function public.validate_closed_combo_catalog()
returns trigger language plpgsql security definer set search_path='' as $$ begin
  if new.combo_tier is not null and not exists(select from jsonb_array_elements(coalesce(new.combo_definition->'groups','[]'::jsonb)) g where g->>'key'='cut'
    and jsonb_array_length(g->'options')>0 and not exists(select from jsonb_array_elements(g->'options') o where not exists(
      select from public.mvp_services s where s.id=(o->>'catalog_id')::integer and s.item_kind='service' and s.pos_category='cuts' and s.combo_tier is null))) then
    raise exception 'Closed combos must include a valid cut selection' using errcode='22023';end if;
  return new;
end $$;
drop trigger if exists natgold_closed_combo_catalog on public.mvp_services;
create trigger natgold_closed_combo_catalog before insert or update on public.mvp_services for each row execute function public.validate_closed_combo_catalog();
revoke all on function public.validate_closed_combo_catalog() from public,anon,authenticated;

create or replace function public.validate_closed_combo_sale()
returns trigger language plpgsql security definer set search_path='' as $$
declare service public.mvp_services%rowtype;begin
  select * into service from public.mvp_services where id=new.service_id for share;
  if service.combo_tier is not null and (new.amount is distinct from service.price or new.promotion_id is not null) then
    raise exception 'Use the closed combo price' using errcode='22023';end if;
  return new;
end $$;
drop trigger if exists natgold_closed_combo on public.mvp_sales;
create trigger natgold_closed_combo before insert on public.mvp_sales for each row execute function public.validate_closed_combo_sale();
revoke all on function public.validate_closed_combo_sale() from public,anon,authenticated;

create or replace function public.pos_validate_price(p_service integer,p_barber uuid,p_amount numeric,p_configured numeric)
returns void language plpgsql stable security definer set search_path='' as $$
declare item public.mvp_services%rowtype;begin
  select * into item from public.mvp_services where id=p_service;
  if item.combo_tier is not null then
    if p_amount is distinct from item.price then raise exception 'Use the closed combo price' using errcode='22023';end if;return;
  end if;
  if public.is_mvp_owner() then return;end if;
  if p_amount<=0 then raise exception 'An administrator must authorize a free item' using errcode='42501';end if;
  if item.price_mode='manual' then return;end if;
  if item.price_mode='from' and p_amount>=coalesce(item.minimum_price,item.reference_price,p_configured,0) then return;end if;
  if p_configured is distinct from p_amount then raise exception 'Use the configured price' using errcode='42501';end if;
end $$;
revoke all on function public.pos_validate_price(integer,uuid,numeric,numeric) from public,anon,authenticated;

-- BEGIN CLOSED COMBO ORDER CORE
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
    if not exists(select from public.mvp_services where id=line.service_id and combo_tier is not null) then
      configured := coalesce((select p.price from public.mvp_barber_prices p
      where p.barber_id = line.barber_id and p.service_id = line.service_id), configured);
    end if;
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
-- END CLOSED COMBO ORDER CORE

create or replace function public.pos_combo_snapshot(p_service integer,p_choices jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare definition jsonb;g jsonb;option jsonb;included jsonb;choices jsonb:=coalesce(p_choices,'{}'::jsonb);begin
  if jsonb_typeof(choices)<>'object' then raise exception 'Invalid combo choices' using errcode='22023';end if;
  select combo_definition into definition from public.mvp_services where id=p_service;
  if definition is null then
    if choices<>'{}'::jsonb then raise exception 'This item has no choices' using errcode='22023';end if;return null;end if;
  if exists(select from jsonb_object_keys(choices) k where not exists(select from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) gr where gr->>'key'=k)) then
    raise exception 'Unknown combo choice' using errcode='22023';end if;
  included:=coalesce(definition->'included','[]'::jsonb);
  for g in select * from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) loop
    select o into option from jsonb_array_elements(g->'options') o where o->>'key'=choices->>(g->>'key');
    if option is null then raise exception 'Complete combo choices' using errcode='22023';end if;
    included:=included||jsonb_build_array(option||jsonb_build_object('group_label',g->>'label'));
  end loop;
  return jsonb_build_object('included',included,'choices',choices);
end $$;
revoke all on function public.pos_combo_snapshot(integer,jsonb),public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb) from public,anon,authenticated;
-- Las opciones de corte son referencias de técnica. No se expanden las inclusiones
-- que ese corte pudiera tener en su tarifa individual (por ejemplo, Tijera + lavado).
create or replace function public.save_combo_definition(p_id integer,p_expected jsonb,p_definition jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_definition jsonb;part jsonb;g jsonb;entry record;closed boolean;keys text[]:='{}';group_keys text[]:='{}';begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['configuration']);
  select combo_definition,combo_tier is not null into current_definition,closed from public.mvp_services where id=p_id and item_kind='service' for update;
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
    for entry in select value,false as cut_type from jsonb_array_elements(p_definition->'included')
      union all select o,closed and gr->>'key'='cut' from jsonb_array_elements(p_definition->'groups') gr cross join lateral jsonb_array_elements(gr->'options') o loop
      part:=entry.value;
      if jsonb_typeof(part)<>'object' or coalesce(part->>'key','')!~'^[a-z][a-z0-9_-]{0,39}$' or coalesce(char_length(btrim(part->>'label')),0) not between 1 and 80
        or part->>'key'=any(keys) then raise exception 'Cada complemento debe tener un nombre y una identidad única.' using errcode='22023';end if;
      keys:=array_append(keys,part->>'key');
      if part->'catalog_id' is not null and part->'catalog_id'<>'null'::jsonb then
        if jsonb_typeof(part->'catalog_id')<>'number' or not exists(select from public.mvp_services where id=(part->>'catalog_id')::integer and id<>p_id
          and (combo_definition is null or entry.cut_type and item_kind='service' and pos_category='cuts' and combo_tier is null)) then
          raise exception 'Vincula cada complemento a un artículo simple; los tipos de corte pueden referenciar una técnica de Cortes.' using errcode='22023';end if;
      end if;
    end loop;
  end if;
  update public.mvp_services set combo_definition=p_definition where id=p_id;
  return jsonb_build_object('id',p_id,'combo_definition',p_definition);
end $$;
revoke all on function public.save_combo_definition(integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_combo_definition(integer,jsonb,jsonb) to authenticated;
insert into public.natgold_schema_versions(version) values('20261219_pos_combos') on conflict do nothing;
notify pgrst,'reload schema';
commit;
