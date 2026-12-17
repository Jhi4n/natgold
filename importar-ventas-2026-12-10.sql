-- Ejecutar COMPLETO en Supabase > SQL Editor, como postgres.
-- Requiere panel-ventas.sql. Importa el Excel real, no datos de demostración.
-- Se puede repetir: los IDs y el origen de cada fila son estables.
-- No crea liquidaciones: las comisiones quedan pendientes hasta registrar su pago.
-- Registra clientes y servicios. Los servicios sin tarifa fija quedan disponibles
-- para que el Administrador indique el importe en cada cobro.
begin;

do $$ begin
  if to_regprocedure('public.get_sales_dashboard(date,date,uuid,integer,text,text,integer,integer,text)') is null then
    raise exception 'Primero ejecuta panel-ventas.sql completo.';
  end if;
end $$;

-- El Excel solo contiene fecha. created_at usa el inicio del día como ancla
-- técnica, con time_recorded=false: NO representa una hora de atención.
alter table public.mvp_sales add column if not exists time_recorded boolean not null default true;
do $precision$
declare definition text;
begin
  definition:=pg_get_functiondef('public.mvp_order_summary(uuid,boolean)'::regprocedure);
  if strpos(definition,'''time_recorded''')=0 then
    definition:=replace(definition,'''lines'', (select', '''time_recorded'', (select bool_and(s.time_recorded) from lines s), ''lines'', (select');
    if strpos(definition,'''time_recorded''')=0 then raise exception 'No se pudo actualizar la precisión del detalle de venta.'; end if;
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.sales_analysis_range(date,date,uuid,integer,text,text)'::regprocedure);
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'o.tip from valid s','o.tip,bool_and(s.time_recorded) as time_recorded from valid s');
    definition:=replace(definition,'from orders group by 1','from orders where p_from<>p_to or time_recorded group by 1');
    definition:=replace(definition,'''series'',coalesce(','''untimed_visits'',(select count(*) filter(where not time_recorded) from orders), ''series'',coalesce(');
    if strpos(definition,'untimed_visits')=0 then raise exception 'No se pudo actualizar la precisión del análisis de ventas.'; end if;
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_daily_operation(date)'::regprocedure);
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'s.payment_method,sum(s.amount) as amount',
      's.payment_method,bool_and(s.time_recorded) as time_recorded,sum(s.amount) as amount');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_my_barber_activity(date,date)'::regprocedure);
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'select s.id,s.created_at,s.service_name','select s.id,s.created_at,s.time_recorded,s.service_name');
    definition:=replace(definition,'''created_at'',r.created_at,','''created_at'',r.created_at,''time_recorded'',r.time_recorded,');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_mvp_client_history(uuid)'::regprocedure);
  if strpos(definition,'last_visit_time_recorded')=0 then
    definition:=replace(definition,'''last_visit'', max(v.created_at),',
      '''last_visit'', max(v.created_at), ''last_visit_time_recorded'', (select s.time_recorded from valid_sales s order by s.created_at desc,s.id limit 1),');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_basic_visits(date,date,text,text,uuid,integer)'::regprocedure);
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'jsonb_agg(to_jsonb(v) order by created_at desc,id)',
      'jsonb_agg(to_jsonb(v)||jsonb_build_object(''time_recorded'',(select bool_and(s.time_recorded) from public.mvp_sales s where coalesce(s.order_id,s.id)=v.id and s.voided_at is null)) order by created_at desc,id)');
    execute definition;
  end if;
  definition:=pg_get_functiondef('public.get_mvp_loyalty_card(text)'::regprocedure);
  if strpos(definition,'time_recorded')=0 then
    definition:=replace(definition,'min(s.created_at) as created_at,','min(s.created_at) as created_at,bool_and(s.time_recorded) as time_recorded,');
    definition:=replace(definition,'''date'',v.created_at,','''date'',v.created_at,''time_recorded'',v.time_recorded,');
    execute definition;
  end if;
end;
$precision$;

create temporary table _ng_excel_rows(
  fila integer primary key,barbero text,cliente text,contacto text,pago text,servicio text,
  corte numeric(12,2),propina numeric(12,2),cejas numeric(12,2),barba numeric(12,2),lavado numeric(12,2),
  productos numeric(12,2),comision_productos numeric(12,2),comision_servicios numeric(12,2),total_corte numeric(12,2)
) on commit drop;
insert into _ng_excel_rows values
 (1,'DARLING','DAIVER','0962607556','cash','CORTE PLUS',5,0,1,0,0,0,0,3,6),
 (2,'AARON','MIGUEL','0981086589','cash','CORTE PLUS',10,null,0,0,0,0,0,5,10),
 (3,'DARLING','JORDY QUIJIJE','0968494210','cash','CORTE PLUS',5,0,1,0,0,0,0,3,6),
 (4,'DARLING','ANGEL ACOSTA','0939801476','transfer','CORTE PREMIUN',8,0,0,0,0,0,0,4,8),
 (5,'DARLING','ALBERTO PEÑALOZA','0990395413','cash','CORTE PREMIUN',8,0,0,0,0,0,0,4,8),
 (6,'DARLING','LUAN CHAVEZ','0967314602','cash','CORTE PREMIUN',8,0,0,0,0,0,0,4,8),
 (7,'DARLING','JEREMY JAMA','0969827514','cash','CORTE PLUS',5,0,0,0,0,0,0,2.5,5),
 (8,'DARLING','EDUARDO RAMIREZ','0997668283','cash','CORTE PLUS',8,0,0,0,0,0,0,4,8),
 (9,'IKER','JOB GONZALEZ','0968688968','cash','CORTE PREMIUN',8,null,0,0,0,0,0,4,8),
 (10,'IKER','CESAR GONZALES','0967645898','cash','CORTE PREMIUN',8,null,0,0,0,0,0,4,8),
 (11,'DARLING','JOHAN GONZALES','0967645898','cash','CORTE PREMIUN',8,1,0,0,0,0,0,4,8),
 (12,'DARLING','JERALD HERNANDEZ','0959612353','cash','CORTE PREMIUN',8,0,0,0,0,0,0,4,8),
 (13,'AARON','JOSE ROMERO','0963363595','cash','CORTE PREMIUN',8,null,0,0,0,3,.3,4,8),
 (14,'AARON','NIKY','0967083140','cash','CORTE PREMIUN',10,null,0,0,0,0,0,5,10),
 (15,'DARLING','VILLA CABADIANA','0929259661','transfer','CORTE PLUS',8,0,0,0,0,0,0,4,8);

create temporary table _ng_catalog_map(code text primary key,name text,slug text,kind text,minutes integer,id integer) on commit drop;
-- Las duraciones son valores administrativos iniciales del catálogo, no
-- duración real de estas visitas. Los servicios NUEVOS quedan ACTIVOS, con
-- precio variable (NULL). El producto no identificado permanece INACTIVO.
-- Las tarifas y los precios personalizados existentes no se modifican.
insert into _ng_catalog_map(code,name,slug,kind,minutes) values
 ('plus','Corte Plus','corte-plus','service',35),
 ('premium','Corte Premium','corte-premium','service',35),
 ('cejas','Cejas','cejas','service',10),
 ('product','Producto sin especificar (Excel)','producto-excel-sin-detalle','product',0);
create temporary table _ng_imported_rows(fila integer primary key,order_id uuid,client_id uuid,contacto_pendiente text) on commit drop;

do $import$
declare
  batch constant text:='natgold-excel-2026-12-10';
  sale_day constant date:='2026-12-10';
  day_anchor timestamptz:=sale_day::timestamp at time zone 'America/Guayaquil';
  r record; catalog record; item record; row_source jsonb; existing_request jsonb;
  order_key uuid; client_key uuid; barber_key uuid; service_key integer;
  normalized_phone text; assigned_phone text; contact_issue text; shared boolean; found_count integer;
  line_position integer; commission_rate numeric; product_rate numeric; principal text;
begin
  perform pg_advisory_xact_lock(hashtextextended(batch,0));
  if (select count(*) from _ng_excel_rows)<>15 or exists(select from _ng_excel_rows
    where total_corte<>corte+cejas+barba+lavado or comision_servicios<>round(total_corte*.5,2)
      or comision_productos<>round(productos*.1,2)) then
    raise exception 'Las filas no coinciden con el desglose y comisiones del Excel. No se importó nada.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-catalog-service',0));
  for catalog in select * from _ng_catalog_map loop
    select count(*),min(s.id) into found_count,service_key from public.mvp_services s
      where s.slug=catalog.slug or lower(btrim(s.name))=lower(catalog.name)
        or (catalog.code='premium' and lower(btrim(s.name))='corte premiun');
    if found_count>1 then raise exception 'Hay varios conceptos para %. Revisa el catálogo antes de importar.',catalog.name; end if;
    if found_count=1 and (select item_kind from public.mvp_services where id=service_key)<>catalog.kind then
      raise exception 'El tipo del concepto % no coincide con el Excel.',catalog.name;
    end if;
    if found_count=0 then
      select coalesce(max(id),-1)+1 into service_key from public.mvp_services;
      insert into public.mvp_services(id,slug,name,duration_minutes,active,price,item_kind,product_commission_percent)
        values(service_key,catalog.slug,catalog.name,catalog.minutes,catalog.kind='service',null,catalog.kind,case when catalog.kind='product' then 10 else 0 end);
    elsif catalog.kind='service' then
      -- También habilita los servicios sin precio creados por la versión
      -- anterior del importador, sin fijarles una tarifa ni duplicarlos.
      update public.mvp_services set active=true where id=service_key and price is null;
    end if;
    update _ng_catalog_map set id=service_key where code=catalog.code;
  end loop;

  for r in select * from _ng_excel_rows order by fila loop
    order_key:=md5(batch||':order:'||r.fila)::uuid;
    row_source:=to_jsonb(r);
    select request into existing_request from public.mvp_orders where id=order_key;
    if found then
      if existing_request->>'import_batch' is distinct from batch or existing_request->'source_row' is distinct from row_source then
        raise exception 'El ID de la fila % ya existe con otros datos. No se sobrescribió.',r.fila;
      end if;
      insert into _ng_imported_rows values(r.fila,order_key,(select client_id from public.mvp_sales where order_id=order_key limit 1),existing_request->>'contact_issue');
      continue;
    end if;

    select count(*) into found_count from public.mvp_barbers where lower(btrim(name))=lower(r.barbero);
    if found_count>1 then raise exception 'Hay varios barberos con el nombre %. Revisa sus fichas.',r.barbero; end if;
    select id into barber_key from public.mvp_barbers where lower(btrim(name))=lower(r.barbero);
    if barber_key is null then
      barber_key:=gen_random_uuid();
      insert into public.mvp_barbers(id,name,active,commission_percent) values(barber_key,r.barbero,true,50);
    end if;

    normalized_phone:=public.mvp_phone(r.contacto);
    shared:=(select count(*)>1 from _ng_excel_rows where contacto=r.contacto);
    contact_issue:=case when shared then 'Celular compartido por César y Johan: confirmar titular. Original conservado en source_row.contacto.' end;
    -- Reutilizar solo coincidencias de teléfono Y nombre. Nunca fusionar
    -- personas diferentes que compartan un contacto ni cambiar fichas ajenas.
    select id into client_key from public.mvp_clients where phone=normalized_phone and lower(btrim(name))=lower(r.cliente);
    if client_key is null then
      assigned_phone:=case when shared then null else normalized_phone end;
      if exists(select from public.mvp_clients where phone=normalized_phone) then
        assigned_phone:=null;
        contact_issue:=coalesce(contact_issue,'El celular ya está asignado a otra ficha: confirmar titular. Original conservado en source_row.contacto.');
      end if;
      client_key:=md5(batch||':client:'||r.fila)::uuid;
      if exists(select from public.mvp_clients where id=client_key) then
        raise exception 'La ficha de la fila % ya existe sin su venta de importación. Revisa antes de continuar.',r.fila;
      end if;
      insert into public.mvp_clients(id,name,phone,contact_opt_in,acquisition_channel)
        values(client_key,r.cliente,assigned_phone,null,'unknown');
    end if;
    if exists(select from public.mvp_sales s where s.client_id=client_key and s.barber_id=barber_key
      and s.created_at>=day_anchor and s.created_at<day_anchor+interval '1 day') then
      raise exception 'Ya existe una atención de % con % el 10/12/2026. Revisa si ya se cargó por otro medio.',r.cliente,r.barbero;
    end if;

    insert into public.mvp_orders(id,request,created_at,registered_by,tip)
      values(order_key,jsonb_build_object('import_batch',batch,'source_row',row_source,'date',sale_day,
        'time_recorded',false,'contact_issue',contact_issue),day_anchor,null,r.propina);
    principal:=case when r.servicio='CORTE PLUS' then 'plus' else 'premium' end;
    commission_rate:=100*r.comision_servicios/r.total_corte;
    product_rate:=case when r.productos>0 then 100*r.comision_productos/r.productos else 0 end;
    line_position:=0;
    for item in select * from (values
      (1,principal,r.corte,commission_rate), (2,'cejas',r.cejas,commission_rate),
      (3,'product',r.productos,product_rate)) as items(position,code,amount,percent) where amount>0 order by position loop
      line_position:=line_position+1;
      select * into catalog from _ng_catalog_map where code=item.code;
      insert into public.mvp_sales(id,order_id,line_number,client_id,service_id,barber_id,service_name,barber_name,
        amount,payment_method,channel,commission_percent,commission_amount,gold_eligible,created_at,registered_by,item_kind,time_recorded)
      values(md5(batch||':row:'||r.fila||':line:'||line_position)::uuid,order_key,line_position,client_key,catalog.id,
        barber_key,catalog.name,r.barbero,item.amount,r.pago,'unknown',item.percent,round(item.amount*item.percent/100,2),
        false,day_anchor,null,catalog.kind,false);
    end loop;
    insert into _ng_imported_rows values(r.fila,order_key,client_key,contact_issue);
  end loop;
  if (select count(*) from _ng_imported_rows)<>15 then raise exception 'La carga no contiene las 15 atenciones.'; end if;
end;
$import$;

notify pgrst,'reload schema';
commit;

-- Resultado visible en SQL Editor. TOTAL CORTE no se suma a sus componentes.
with orders as materialized (select * from public.mvp_orders where request->>'import_batch'='natgold-excel-2026-12-10'),
lines as materialized (select s.* from public.mvp_sales s join orders o on o.id=s.order_id),
barbers as (select barber_name as barbero,count(distinct order_id) as atenciones,sum(amount) as ventas,
  sum(commission_amount) as comisiones from lines group by barber_name)
select (select count(*) from orders) as atenciones,
  sum(amount) filter(where item_kind='service' and service_name in ('Corte Plus','Corte Premium')) as cortes,
  sum(amount) filter(where service_name='Cejas') as cejas,
  sum(amount) filter(where item_kind='product') as productos,
  sum(amount) as ventas_sin_propinas,
  sum(commission_amount) filter(where item_kind='service') as comisiones_servicios,
  sum(commission_amount) filter(where item_kind='product') as comisiones_productos,
  sum(commission_amount) as comisiones_totales,
  sum(amount-commission_amount) as saldo_natgold_antes_de_otros_gastos,
  (select sum(tip) from orders) as propinas_registradas,
  (select count(*) from orders where tip is null) as propinas_sin_informacion,
  sum(amount) filter(where payment_method='cash') as ventas_efectivo,
  sum(amount) filter(where payment_method='transfer') as ventas_transferencia,
  count(distinct order_id) filter(where voided_at is not null) as atenciones_anuladas,
  coalesce(sum(amount) filter(where voided_at is null),0) as ventas_vigentes,
  (select jsonb_agg(b order by ventas desc) from barbers b) as rendimiento_barberos,
  (select jsonb_agg(jsonb_build_object('id',s.id,'servicio',s.name,'precio_base',s.price,
    'precio_variable',s.price is null,'activo',s.active) order by s.name)
    from public.mvp_services s where s.id in (select service_id from lines where item_kind='service')) as catalogo_servicios,
  (select jsonb_agg(jsonb_build_object('fila',o.request->'source_row'->'fila',
    'cliente',o.request->'source_row'->>'cliente','contacto_original',o.request->'source_row'->>'contacto',
    'observacion',o.request->>'contact_issue') order by (o.request->'source_row'->>'fila')::integer)
    from orders o where o.request->>'contact_issue' is not null) as contactos_por_revisar
from lines;
