-- Ejecutar después de panel-ventas.sql (y de cualquier importación histórica).
-- Caja rápida: catálogo del PDF, detalles de combos, cobro y borradores privados.
-- Servicios nuevos: precio manual con referencia del PDF. No cambia ventas ni tarifas anteriores.
begin;

alter table public.mvp_services add column if not exists pos_key text;
create unique index if not exists mvp_services_pos_key_idx on public.mvp_services(pos_key) where pos_key is not null;
alter table public.mvp_services add column if not exists pos_category text check(pos_category in ('combos','cuts','beard','treatments','extras','drinks','snacks','other'));
alter table public.mvp_services add column if not exists price_mode text check(price_mode in ('fixed','manual','from'));
update public.mvp_services set price_mode=case when price is null then 'manual' else 'fixed' end where price_mode is null;
alter table public.mvp_services alter column price_mode set default 'fixed';
alter table public.mvp_services alter column price_mode set not null;
alter table public.mvp_services add column if not exists reference_price numeric(12,2) check(reference_price>=0);
alter table public.mvp_services add column if not exists minimum_price numeric(12,2) check(minimum_price>=0);
alter table public.mvp_services add column if not exists combo_definition jsonb check(jsonb_typeof(combo_definition)='object');
alter table public.mvp_services add column if not exists pos_featured boolean not null default false;
alter table public.mvp_services add column if not exists pos_note text check(char_length(pos_note)<=500);
alter table public.mvp_sales add column if not exists combo_details jsonb;
alter table public.mvp_sales add column if not exists item_note text check(char_length(item_note)<=240);
alter table public.mvp_sales add column if not exists as_extra boolean not null default false;
alter table public.mvp_orders add column if not exists cash_received numeric(15,2) check(cash_received>=0);
alter table public.mvp_orders add column if not exists payment_reference text check(char_length(payment_reference)<=120);
alter table public.mvp_orders add column if not exists checkout_note text check(char_length(checkout_note)<=500);
alter table public.mvp_orders add column if not exists pos_request jsonb;

create table if not exists public.pos_checkout_drafts(
  id uuid primary key,registered_by uuid not null references auth.users(id) on delete cascade,
  revision integer not null default 1,status text not null check(status in ('draft','pending')),
  payload jsonb not null check(jsonb_typeof(payload)='object'),updated_at timestamptz not null default statement_timestamp()
);
create index if not exists pos_checkout_drafts_owner_idx on public.pos_checkout_drafts(registered_by,updated_at desc);
alter table public.pos_checkout_drafts enable row level security;
revoke all on public.pos_checkout_drafts from public,anon,authenticated;

-- Catálogo publicado: las coincidencias son explícitas, sin borrar ni renumerar.
create temporary table _pos_seed(key text,name text,kind text,category text,reference numeric,mode text,featured boolean,aliases text[],id integer) on commit drop;
insert into _pos_seed(key,name,kind,category,reference,mode,featured,aliases) values
 ('corte-plus','Corte Plus','service','combos',5,'manual',true,array['corte plus']),
 ('corte-premium','Corte Premium','service','combos',8,'manual',true,array['corte premium','corte premiun']),
 ('corte-vip','Corte VIP','service','combos',null,'manual',false,array['corte vip']),
 ('classic-men','Classic Men','service','cuts',5,'manual',true,array['classic men']),
 ('fade','Fade High / Mid / Low','service','cuts',5,'manual',true,array['fade especializado','fade high mid low y taper','fade high mid low']),
 ('taper','Taper','service','cuts',5,'manual',false,array['taper']),
 ('mullet','Mullet','service','cuts',6,'manual',false,array['mullet']),
 ('corte-tijera','Corte con tijera','service','cuts',7,'manual',false,array['corte con tijera']),
 ('corte-refresh-facial','Corte + Refresh Facial','service','cuts',10,'manual',false,array['corte refresh facial']),
 ('corte-barba-normal','Corte + barba normal','service','cuts',6,'manual',false,array['corte barba normal']),
 ('corte-barba-premium-vapor','Corte + barba premium con vapor','service','cuts',8,'manual',false,array['corte barba premium vapor','corte barba premium con vapor']),
 ('corte-degradado-barba','Corte + degradado en barba','service','cuts',7,'manual',false,array['corte degradado en barba']),
 ('lavado-capilar','Lavado capilar','service','extras',1.5,'manual',true,array['lavado capilar','lavado']),
 ('corte-peinado','Corte + peinado','service','cuts',7.5,'manual',false,array['corte peinado']),
 ('corte-depilacion-facial','Corte + depilación facial','service','cuts',5.5,'manual',false,array['corte depilacion facial']),
 ('disenos','Diseños','service','extras',.99,'from',false,array['disenos','diseno']),
 ('decoloracion-mechas','Decoloración: mechas o rayitos','service','treatments',40,'from',false,array['decoloracion mechas o rayitos','decoloracion mechas o rayitos']),
 ('permanente','Permanente','service','treatments',50,'manual',false,array['permanente','permanente incluye hidratacion y corte']),
 ('decoloracion-global','Decoloración global','service','treatments',65,'from',false,array['decoloracion global']),
 ('refresh-facial','Refresh facial','service','treatments',10,'manual',false,array['refresh facial']),
 ('depilacion-cejas','Depilación de cejas','service','beard',1.99,'manual',true,array['depilacion de cejas']),
 ('barba-premium','Barba premium','service','beard',3.99,'manual',false,array['barba premium']),
 ('pigmentacion-barba','Pigmentación de barba','service','beard',3,'manual',false,array['pigmentacion de barba','pigmentacion de barba adicional']),
 ('corte-tinturado-canas','Corte + tinturado cubre cañas','service','treatments',12.99,'manual',false,array['corte tinturado cubre canas','corte tinturado cubre canas cabello corto']),
 ('corte-cejas','Corte con cejas','service','cuts',6,'manual',false,array['corte con cejas']),
 ('cafe','Café','product','drinks',.75,'fixed',true,array['cafe']),
 ('capuchino','Capuchino','product','drinks',2,'fixed',true,array['capuchino','cafe capuchino']),
 ('te','Té','product','drinks',.5,'fixed',false,array['te']),
 ('gaseosa','Gaseosa','product','drinks',.5,'fixed',false,array['gaseosa']),
 ('limonada','Limonada','product','drinks',.5,'fixed',false,array['limonada']),
 ('te-helado','Té helado','product','drinks',.5,'fixed',false,array['te helado']),
 ('bebida-hidratante','Bebida hidratante','product','drinks',.75,'fixed',false,array['bebida hidratante']),
 ('monster','Energizante Monster','product','drinks',3,'fixed',true,array['energizante monster','monster']),
 ('papa-frita','Papa frita','product','snacks',.75,'fixed',false,array['papa frita','papas fritas']),
 ('chicharrones','Chicharrones','product','snacks',.75,'fixed',false,array['chicharrones']),
 ('chicharrones-carne','Chicharrones con carne','product','snacks',1.6,'fixed',false,array['chicharrones con carne']),
 ('platanos-fritos','Plátanos fritos','product','snacks',.5,'fixed',false,array['platanos fritos']),
 ('maduritos','Maduritos','product','snacks',.5,'fixed',false,array['maduritos']),
 ('galletas-coco','Galletas de coco','product','snacks',.5,'fixed',false,array['galletas de coco']),
 ('galleta-festival','Galleta Festival','product','snacks',.5,'fixed',false,array['galleta festival']);

do $seed$
declare r record; matches integer; key_id integer; wash integer; coffee integer; tea integer; brows integer; definition jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('natgold-catalog-service',0));
  for r in select * from _pos_seed loop
    select count(*),min(id) into matches,key_id from public.mvp_services s where s.pos_key=r.key;
    if matches=0 then
      select count(*),min(s.id) into matches,key_id from public.mvp_services s where s.slug=r.key or
        btrim(regexp_replace(translate(lower(btrim(s.name)),'áéíóúñ','aeioun'),'[^a-z0-9]+',' ','g'))=any(r.aliases);
    end if;
    if matches>1 then raise exception 'Hay varios conceptos para %. Revisa sus identidades antes de sincronizar.',r.name; end if;
    if matches=1 and (select item_kind from public.mvp_services where id=key_id)<>r.kind then
      raise exception 'El tipo del concepto % difiere del catálogo.',r.name;
    end if;
    if matches=0 then
      select coalesce(max(id),-1)+1 into key_id from public.mvp_services;
      -- Duración administrativa inicial; el PDF no publica duraciones por servicio.
      insert into public.mvp_services(id,slug,name,duration_minutes,active,price,item_kind,product_commission_percent,
        pos_key,pos_category,reference_price,minimum_price,price_mode,pos_featured,pos_note)
      values(key_id,r.key,r.name,case when r.kind='product' then 0 else 30 end,r.key<>'corte-vip',
        case when r.kind='product' then r.reference end,r.kind,0,r.key,r.category,r.reference,
        case when r.mode='from' then r.reference end,r.mode,r.featured,
        case when r.key='corte-vip' then 'VIP pendiente: el PDF publica $14,99 y $15,00 con inclusiones diferentes.'
          when r.key='corte-tinturado-canas' then 'Referencia para cabello corto.' end);
    elsif (select pos_key is null from public.mvp_services where id=key_id) then
      -- Conservar precio, porcentaje, actividad y duración que ya configuró el negocio.
      update public.mvp_services set pos_key=r.key,pos_category=coalesce(pos_category,r.category),
        reference_price=coalesce(reference_price,r.reference),pos_featured=r.featured,
        minimum_price=case when price is null and r.mode='from' then r.reference else minimum_price end,
        price_mode=case when price is null then r.mode else price_mode end
        where id=key_id;
    end if;
    update _pos_seed set id=key_id where key=r.key;
  end loop;
  select id into wash from _pos_seed where key='lavado-capilar';
  select id into coffee from _pos_seed where key='cafe'; select id into tea from _pos_seed where key='te';
  select id into brows from public.mvp_services where slug='cejas' and item_kind='service';
  for r in select * from _pos_seed where key in ('corte-plus','corte-premium') loop
    definition:=jsonb_build_object('included',jsonb_build_array(jsonb_build_object('key','mask','label','Mascarilla negra'),jsonb_build_object('key','advice','label','Asesoría')),
      'groups',jsonb_build_array(jsonb_build_object('key','drink','label','Bebida incluida','options',jsonb_build_array(
        jsonb_build_object('key','water','label','Agua'),jsonb_build_object('key','coffee','label','Café','catalog_id',coffee),
        jsonb_build_object('key','tea','label','Té','catalog_id',tea)))));
    if r.key='corte-premium' then
      definition:=jsonb_set(definition,'{included}',definition->'included'||jsonb_build_array(
        jsonb_build_object('key','wash','label','Lavado capilar','catalog_id',wash),jsonb_build_object('key','hydration','label','Hidratación')));
      definition:=jsonb_set(definition,'{groups}',jsonb_build_array(jsonb_build_object('key','finish','label','Complemento incluido',
        'options',jsonb_build_array(jsonb_build_object('key','beard','label','Barba'),jsonb_build_object('key','brows','label','Cejas','catalog_id',brows))))||(definition->'groups'));
    end if;
    update public.mvp_services set combo_definition=definition where id=r.id and combo_definition is null;
  end loop;
  update public.mvp_services set combo_definition=jsonb_build_object('included',jsonb_build_array(
    jsonb_build_object('key','wash','label','Lavado capilar','catalog_id',wash)),'groups','[]'::jsonb)
    where pos_key in ('corte-tijera','corte-peinado') and combo_definition is null;
  update public.mvp_services set combo_definition=jsonb_build_object('included',jsonb_build_array(
    jsonb_build_object('key','hydration','label','Hidratación'),jsonb_build_object('key','cut','label','Corte')),'groups','[]'::jsonb)
    where pos_key='permanente' and combo_definition is null;
  update public.mvp_services set pos_category='beard' where slug='cejas' and pos_category is null;
end;
$seed$;

create or replace function public.require_pos_staff()
returns void language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['advanced_sales','staff_checkout']);
end $$;

create or replace function public.get_pos_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare catalog jsonb; owner_access boolean:=public.is_mvp_owner();begin
  perform public.require_pos_staff();catalog:=public.get_mvp_checkout_catalog();
  return catalog||jsonb_build_object('pos_ready',true,'services',(select coalesce(jsonb_agg(value||jsonb_build_object(
    'seller_required',s.item_kind='service' or s.product_commission_percent>0,
    'frequency',(select count(*) from public.mvp_sales v where v.service_id=s.id and v.voided_at is null
      and v.created_at>=((now() at time zone 'America/Guayaquil')::date::timestamp at time zone 'America/Guayaquil')
      and v.created_at<(((now() at time zone 'America/Guayaquil')::date+1)::timestamp at time zone 'America/Guayaquil'))) order by s.id),'[]'::jsonb)
    from jsonb_array_elements(catalog->'services') e(value) join public.mvp_services s on s.id=(value->>'id')::integer));
end $$;

create or replace function public.save_pos_catalog_item(p_id integer,p_slug text,p_name text,p_duration integer,p_active boolean,p_price numeric,
  p_kind text,p_product_commission numeric,p_category text,p_mode text,p_reference numeric,p_minimum numeric,p_featured boolean,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb;key_id integer;begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['configuration']);
  if p_category is null or p_category not in ('combos','cuts','beard','treatments','extras','drinks','snacks','other')
    or p_mode is null or p_mode not in ('fixed','manual','from') or (p_mode='fixed' and p_price is null)
    or (p_mode='from' and p_minimum is null) or p_featured is null or char_length(p_note)>500
    or (p_reference is not null and (not p_reference between 0 and 9999999999.99 or p_reference<>round(p_reference,2)))
    or (p_minimum is not null and (not p_minimum between 0 and 9999999999.99 or p_minimum<>round(p_minimum,2))) then
    raise exception 'Invalid catalog configuration' using errcode='22023';end if;
  item:=public.save_mvp_catalog_item(p_id,p_slug,p_name,p_duration,p_active,p_price,p_kind,p_product_commission);
  key_id:=(item->>'id')::integer;
  update public.mvp_services set pos_category=p_category,price_mode=p_mode,reference_price=p_reference,minimum_price=p_minimum,
    pos_featured=p_featured,pos_note=nullif(btrim(p_note),'') where id=key_id;
  return (select to_jsonb(s) from public.mvp_services s where id=key_id);
end $$;

-- Validate editable amounts on the server, not solely in the POS form.
create or replace function public.pos_validate_price(p_service integer,p_barber uuid,p_amount numeric,p_configured numeric)
returns void language plpgsql stable security definer set search_path='' as $$
declare item public.mvp_services%rowtype;begin
  select * into item from public.mvp_services where id=p_service;
  if public.is_mvp_owner() then return;end if;
  if p_amount<=0 then raise exception 'An administrator must authorize a free item' using errcode='42501';end if;
  if item.price_mode='manual' then return;end if;
  if item.price_mode='from' and p_amount>=coalesce(item.minimum_price,item.reference_price,p_configured,0) then return;end if;
  if p_configured is distinct from p_amount then raise exception 'Use the configured price' using errcode='42501';end if;
end $$;
create or replace function public.pos_validate_seller(p_service integer,p_barber uuid)
returns void language plpgsql stable security definer set search_path='' as $$ begin
  if p_barber is null then
    if not exists(select from public.mvp_services where id=p_service and active and item_kind='product' and product_commission_percent=0) then
      raise exception 'Select the barber or seller for this item' using errcode='22023';end if;
  elsif not exists(select from public.mvp_barbers where id=p_barber and active) then
    raise exception 'Barber must be active' using errcode='22023';
  end if;
end $$;

-- Extend only recognized guards; tolerate SQL Editor whitespace, tabs and CRLF.
-- Each change is independent, including partially upgraded functions. Unknown logic aborts the transaction.
do $guards$
declare definition text;patch record;matches integer;
begin
  for patch in select * from (values
    ('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)', 'barbero de la orden',
      $done$\mperform[[:space:]]+public\.pos_validate_seller[[:space:]]*\($done$,
      $old$\mperform[[:space:]]+1[[:space:]]+from[[:space:]]+public\.mvp_barbers[[:space:]]+(?:as[[:space:]]+)?b[[:space:]]+where[[:space:]]+b\.id[[:space:]]*=[[:space:]]*line\.barber_id[[:space:]]+and[[:space:]]+b\.active[[:space:]]+for[[:space:]]+share[[:space:]]*;[[:space:]]*if[[:space:]]+not[[:space:]]+found[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+'Barber must be active'[[:space:]]+using[[:space:]]+errcode[[:space:]]*=[[:space:]]*'22023'[[:space:]]*;[[:space:]]*end[[:space:]]+if[[:space:]]*;$old$,
      'perform public.pos_validate_seller(line.service_id,line.barber_id);'),
    ('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)', 'precio de la orden',
      $done$\mperform[[:space:]]+public\.pos_validate_price[[:space:]]*\($done$,
      $old$\mif[[:space:]]+line\.promotion_id[[:space:]]+is[[:space:]]+null[[:space:]]+and[[:space:]]+not[[:space:]]+owner_access[[:space:]]+and[[:space:]]+configured[[:space:]]+is[[:space:]]+distinct[[:space:]]+from[[:space:]]+line\.amount[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+'Use the configured price'[[:space:]]+using[[:space:]]+errcode[[:space:]]*=[[:space:]]*'42501'[[:space:]]*;[[:space:]]*end[[:space:]]+if[[:space:]]*;$old$,
      'if line.promotion_id is null then perform public.pos_validate_price(line.service_id,line.barber_id,line.amount,configured); end if;'),
    ('public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean)', 'barbero de la venta',
      $done$\mperform[[:space:]]+public\.pos_validate_seller[[:space:]]*\($done$,
      $old$\mif[[:space:]]+service\.id[[:space:]]+is[[:space:]]+null[[:space:]]+or[[:space:]]+barber\.id[[:space:]]+is[[:space:]]+null[[:space:]]+then\M$old$,
      'perform public.pos_validate_seller(p_service_id,p_barber_id); if service.id is null then'),
    ('public.record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean)', 'comisión sin vendedor',
      $done$coalesce[[:space:]]*\([[:space:]]*barber\.commission_percent[[:space:]]*,[[:space:]]*0[[:space:]]*\)[[:space:]]*,[[:space:]]*round[[:space:]]*\([[:space:]]*p_amount[[:space:]]*\*[[:space:]]*coalesce[[:space:]]*\([[:space:]]*barber\.commission_percent[[:space:]]*,[[:space:]]*0[[:space:]]*\)[[:space:]]*/[[:space:]]*100[[:space:]]*,[[:space:]]*2[[:space:]]*\)$done$,
      $old$\mbarber\.commission_percent[[:space:]]*,[[:space:]]*round[[:space:]]*\([[:space:]]*p_amount[[:space:]]*\*[[:space:]]*barber\.commission_percent[[:space:]]*/[[:space:]]*100[[:space:]]*,[[:space:]]*2[[:space:]]*\)$old$,
      'coalesce(barber.commission_percent,0), round(p_amount * coalesce(barber.commission_percent,0) / 100, 2)'),
    ('public.mvp_order_summary(uuid,boolean)', 'detalle del cobro',
      $done$'cash_received'$done$,
      $old$'lines'[[:space:]]*,[[:space:]]*\([[:space:]]*select\M$old$,
      '''cash_received'',(select o.cash_received from public.mvp_orders o where o.id=p_id),
       ''cash_change'',(select o.cash_received-(select sum(s.amount) from lines s)-coalesce(o.tip,0) from public.mvp_orders o where o.id=p_id),
       ''payment_reference'',(select o.payment_reference from public.mvp_orders o where o.id=p_id),
       ''checkout_note'',(select o.checkout_note from public.mvp_orders o where o.id=p_id), ''lines'', (select')
  ) as patches(signature,label,installed_pattern,original_pattern,replacement) loop
    definition:=pg_get_functiondef(patch.signature::regprocedure);
    if definition ~* patch.installed_pattern then continue;end if;
    select count(*) into matches from regexp_matches(definition,patch.original_pattern,'gi');
    if matches<>1 then
      raise exception 'No se pudo adaptar la función de caja: %.',patch.label
        using detail=format('Función: %s. Bloques reconocidos: %s; se esperaba uno.',patch.signature,matches),
          hint=format('Comparte el resultado de: select pg_get_functiondef(%L::regprocedure);',patch.signature);
    end if;
    execute regexp_replace(definition,patch.original_pattern,patch.replacement,'i');
  end loop;
end;
$guards$;

create or replace function public.pos_combo_snapshot(p_service integer,p_choices jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare definition jsonb;g jsonb;option jsonb;included jsonb;choices jsonb:=coalesce(p_choices,'{}'::jsonb);begin
  if jsonb_typeof(choices)<>'object' then raise exception 'Invalid combo choices' using errcode='22023';end if;
  select combo_definition into definition from public.mvp_services where id=p_service;
  if definition is null then
    if choices<>'{}'::jsonb then raise exception 'This item has no choices' using errcode='22023';end if;return null;
  end if;
  if exists(select from jsonb_object_keys(choices) k where not exists(select from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) gr where gr->>'key'=k)) then
    raise exception 'Unknown combo choice' using errcode='22023';end if;
  included:=coalesce(definition->'included','[]'::jsonb);
  for g in select * from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) loop
    select o into option from jsonb_array_elements(g->'options') o where o->>'key'=choices->>(g->>'key');
    if option is null then raise exception 'Complete combo choices' using errcode='22023';end if;
    included:=included||jsonb_build_array(option);
  end loop;
  return jsonb_build_object('included',included,'choices',choices);
end $$;

create or replace function public.get_pos_drafts()
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_pos_staff();
  return jsonb_build_object('total',(select count(*) from public.pos_checkout_drafts where registered_by=auth.uid()),
    'drafts',(select coalesce(jsonb_agg(to_jsonb(d)-'registered_by' order by updated_at desc,id),'[]'::jsonb) from
      (select * from public.pos_checkout_drafts where registered_by=auth.uid() order by updated_at desc,id limit 50) d));
end $$;
create or replace function public.save_pos_draft(p_id uuid,p_revision integer,p_status text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.pos_checkout_drafts%rowtype;line jsonb;units integer:=0;begin
  perform public.require_pos_staff();
  if p_id is null or p_status is null or p_status not in ('draft','pending') or p_payload is null or jsonb_typeof(p_payload)<>'object'
    or octet_length(p_payload::text)>131072 or jsonb_typeof(p_payload->'lines') is distinct from 'array'
    or jsonb_array_length(p_payload->'lines') not between 1 and 20 then raise exception 'Invalid draft' using errcode='22023';end if;
  for line in select * from jsonb_array_elements(p_payload->'lines') loop
    if jsonb_typeof(line)<>'object' or jsonb_typeof(line->'serviceId') is distinct from 'number'
      or jsonb_typeof(line->'quantity') is distinct from 'number' or jsonb_typeof(line->'amount') is distinct from 'string'
      or jsonb_typeof(line->'choices') is distinct from 'object' or jsonb_typeof(line->'id') is distinct from 'string' then
      raise exception 'Invalid draft item' using errcode='22023';end if;
    if not (line->>'quantity')::numeric between 1 and 20 or (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric)
      or not (line->>'serviceId')::numeric between 0 and 2147483647 or (line->>'serviceId')::numeric<>trunc((line->>'serviceId')::numeric) then
      raise exception 'Invalid draft item' using errcode='22023';end if;
    units:=units+(line->>'quantity')::integer;
  end loop;
  if units>20 then raise exception 'Too many draft items' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-draft:'||p_id,0));
  select * into d from public.pos_checkout_drafts where id=p_id for update;
  if found then
    if d.registered_by<>auth.uid() then raise exception 'Draft access required' using errcode='42501';end if;
    if d.payload=p_payload and d.status=p_status and ((p_revision is null and d.revision=1)
      or (p_revision>=1 and d.revision=p_revision+1)) then return to_jsonb(d)-'registered_by';end if;
    if d.revision is distinct from p_revision then raise exception 'Draft changed' using errcode='40001';end if;
    update public.pos_checkout_drafts set payload=p_payload,status=p_status,revision=revision+1,updated_at=statement_timestamp() where id=p_id returning * into d;
  else
    if p_revision is not null then raise exception 'Draft was already closed' using errcode='40001';end if;
    insert into public.pos_checkout_drafts(id,registered_by,payload,status) values(p_id,auth.uid(),p_payload,p_status) returning * into d;
  end if;
  return to_jsonb(d)-'registered_by';
end $$;
create or replace function public.delete_pos_draft(p_id uuid,p_revision integer)
returns void language plpgsql security definer set search_path='' as $$ begin
  perform public.require_pos_staff();
  delete from public.pos_checkout_drafts where id=p_id and registered_by=auth.uid() and revision=p_revision;
  if not found then raise exception 'Draft changed or unavailable' using errcode='40001';end if;
end $$;

create or replace function public.record_pos_checkout(p_id uuid,p_client_id uuid,p_payment_method text,p_channel text,p_gold_eligible boolean,
  p_lines jsonb,p_tip numeric,p_received numeric,p_reference text,p_note text,p_draft_id uuid default null,p_draft_revision integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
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
end $$;

create or replace function public.get_pos_recent_orders()
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_pos_staff();
  return (select coalesce(jsonb_agg(public.mvp_order_summary(o.id,public.is_mvp_owner()) order by o.created_at desc,o.id),'[]'::jsonb) from
    (select coalesce(s.order_id,s.id) as id,min(s.created_at) as created_at from public.mvp_sales s
      where s.created_at>=((now() at time zone 'America/Guayaquil')::date::timestamp at time zone 'America/Guayaquil')
      and s.created_at<(((now() at time zone 'America/Guayaquil')::date+1)::timestamp at time zone 'America/Guayaquil')
      and (public.is_mvp_owner() or s.registered_by=auth.uid()) group by 1 order by created_at desc,id limit 8) o);
end $$;

create or replace function public.find_pos_order(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare staff uuid;begin
  perform public.require_pos_staff();
  perform pg_advisory_xact_lock(hashtextextended('natgold-sale:'||p_id,0));
  select registered_by into staff from public.mvp_orders where id=p_id;
  if not found then return null;end if;
  if not public.is_mvp_owner() and staff is distinct from auth.uid() then raise exception 'Sale access required' using errcode='42501';end if;
  return public.mvp_order_summary(p_id,public.is_mvp_owner());
end $$;

revoke all on function public.require_pos_staff(),public.pos_validate_price(integer,uuid,numeric,numeric),
  public.pos_validate_seller(integer,uuid),public.pos_combo_snapshot(integer,jsonb) from public,anon,authenticated;
revoke all on function public.get_pos_catalog(),public.get_pos_drafts(),public.save_pos_draft(uuid,integer,text,jsonb),
  public.delete_pos_draft(uuid,integer),public.get_pos_recent_orders(),public.find_pos_order(uuid),
  public.save_pos_catalog_item(integer,text,text,integer,boolean,numeric,text,numeric,text,text,numeric,numeric,boolean,text),
  public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.get_pos_catalog(),public.get_pos_drafts(),public.save_pos_draft(uuid,integer,text,jsonb),
  public.delete_pos_draft(uuid,integer),public.get_pos_recent_orders(),public.find_pos_order(uuid),
  public.save_pos_catalog_item(integer,text,text,integer,boolean,numeric,text,numeric,text,text,numeric,numeric,boolean,text),
  public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
