-- Aplicar después de panel-pos-combos.sql. Plataforma comercial del establecimiento actual.
-- No modifica ventas, clientes, pagos, beneficios emitidos ni los permisos del paquete contratado.
begin;
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261219_pos_combos') then
    raise exception 'Primero instala la operación avanzada y panel-pos-combos.sql.';end if;
end $$;

create table if not exists public.commercial_businesses(
  id uuid primary key default gen_random_uuid(),singleton boolean not null default true unique check(singleton),
  name text not null,base_plan_name text not null default 'Paquete contratado',base_plan_price numeric(12,2) not null default 100 check(base_plan_price=100),
  currency text not null default 'USD' check(currency='USD'),created_at timestamptz not null default now()
);
insert into public.commercial_businesses(name) values('NATGOLD Barbershop') on conflict(singleton) do nothing;
create table if not exists public.commercial_preserved_features(
  business_id uuid not null references public.commercial_businesses(id),feature text not null,source text not null,created_at timestamptz not null default statement_timestamp(),primary key(business_id,feature)
);

create table if not exists public.commercial_modules(
  code text primary key,name text not null,icon text not null,description text not null,problem text not null,
  benefits jsonb not null default '[]'::jsonb,preview text not null default '',conditions text not null default '',
  development_status text not null default 'development' check(development_status in ('development','testing','demo_ready','production_ready')),
  implemented boolean not null default false,commercial_visible boolean not null default false,active boolean not null default true,
  trial_enabled boolean not null default true,trial_duration_days integer not null default 30 check(trial_duration_days between 1 and 365),
  activation_price numeric(12,2) check(activation_price between 0 and 9999999999.99),recurring_price numeric(12,2) check(recurring_price between 0 and 9999999999.99),
  billing_type text not null default 'one_time' check(billing_type in ('one_time','monthly','annual')),currency text not null default 'USD' check(currency='USD'),
  offered_features text[] not null default '{}',default_limits jsonb not null default '{"reports":100,"automations":10,"messages":0,"campaigns":0,"api_calls":0,"storage_bytes":0}'::jsonb,
  revision integer not null default 1,updated_at timestamptz not null default statement_timestamp()
);
create table if not exists public.commercial_features(
  feature text primary key,module_code text not null references public.commercial_modules(code),label text not null
);
insert into public.commercial_modules(code,name,icon,description,problem,benefits,preview,conditions,development_status,implemented,offered_features) values
 ('commercial_intelligence','Inteligencia comercial','chart','Analiza ventas y rendimiento por períodos.','La vista diaria no permite comparar períodos amplios.',
  '["Consulta semanas y meses","Identifica servicios de mayor ingreso","Revisa el rendimiento del equipo"]','Reportes con ventas históricas reales y tablas por servicio y barbero.','Análisis informativo; no calcula utilidad neta ni garantiza ingresos.','production_ready',true,array['extended_sales_analysis','commercial_reports']),
 ('advanced_crm','CRM y fidelización','users','Conoce la recurrencia y la frecuencia de visita.','Es difícil identificar patrones de visita con fichas aisladas.',
  '["Analiza recurrencia","Identifica clientes sin visitas recientes","Consulta beneficios realmente canjeados"]','Segmentos agregados a partir del historial autorizado de clientes.','No envía mensajes ni concede consentimiento comercial.','production_ready',true,array['crm_insights']),
 ('coupons_rewards','Cupones y recompensas','ticket','Herramientas adicionales para diseñar beneficios.','Los beneficios requieren condiciones y seguimiento claros.',
  '["Condiciones de canje","Seguimiento de uso"]','Módulo en desarrollo.','Los beneficios ya emitidos conservan sus condiciones originales.','development',false,array['coupon_campaigns']),
 ('whatsapp_marketing','Marketing por WhatsApp','message','Campañas con consentimiento y consumo controlado.','Los envíos sin control pueden generar costos y molestias.',
  '["Límites de mensajes","Atribución verificable"]','Demostración sin envío real hasta integrar un proveedor autorizado.','No se enviarán mensajes reales desde esta versión.','development',false,array['whatsapp_campaigns']),
 ('automations','Automatizaciones','workflow','Procesos recurrentes con permisos y límites.','Las tareas repetidas consumen tiempo del equipo.',
  '["Ejecuciones auditadas","Pausa por vencimiento"]','Demostraciones controladas; integraciones operativas pendientes.','No hay acciones externas automáticas habilitadas.','development',false,array['automation_runs']),
 ('advanced_commissions','Gestión avanzada de comisiones','wallet','Analiza generación de comisiones y pagos por período.','Comparar generación y entregas requiere una visión conjunta.',
  '["Reportes por empleado","Generación y entregas por período","Saldos actuales sin doble descuento"]','Análisis del libro existente; los pagos y comisiones básicos siguen disponibles.','No modifica tasas ni ejecuta transferencias bancarias.','production_ready',true,array['commission_insights']),
 ('inventory','Inventario','package','Control de existencias, entradas y consumos.','Vender un producto no equivale a conocer su existencia.',
  '["Movimientos de stock","Existencias y alertas"]','Módulo en desarrollo.','La venta de productos actual permanece disponible.','development',false,array['inventory_operations']),
 ('appointments','Reservas y agenda','calendar','Organiza disponibilidad y reservas.','Las consultas de citas necesitan una agenda real.',
  '["Disponibilidad","Reservas y seguimiento"]','Módulo en desarrollo.','Los canales actuales para consultar citas se conservan.','development',false,array['appointment_operations'])
on conflict(code) do nothing;
insert into public.commercial_features(feature,module_code,label) values
 ('extended_sales_analysis','commercial_intelligence','Ventas semanales y mensuales'),('commercial_reports','commercial_intelligence','Reportes históricos por servicio y barbero'),
 ('crm_insights','advanced_crm','Recurrencia, frecuencia y beneficios utilizados'),('coupon_campaigns','coupons_rewards','Campañas de cupones'),
 ('whatsapp_campaigns','whatsapp_marketing','Campañas de WhatsApp'),('automation_runs','automations','Procesos automatizados'),
 ('commission_insights','advanced_commissions','Análisis conjunto de comisiones y pagos'),('inventory_operations','inventory','Movimientos de inventario'),
 ('appointment_operations','appointments','Operaciones de agenda') on conflict(feature) do nothing;
insert into public.panel_modules(key,enabled) values ('commercial_center',true),('commercial_platform',true),('commercial_trials_enabled',true),
 ('module_commercial_intelligence',true),('module_advanced_crm',true),('module_advanced_commissions',true),
 ('module_coupons_rewards',false),('module_whatsapp_marketing',false),('module_automations',false),('module_inventory',false),('module_appointments',false),
 ('commercial_reports',false),('crm_insights',false),('commission_insights',false) on conflict do nothing;

create table if not exists public.commercial_business_modules(
  business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  access_status text not null default 'available' check(access_status in ('available','trial_active','trial_expired','purchased','suspended','disabled')),
  trial_started_at timestamptz,trial_ends_at timestamptz,purchased_at timestamptz,enabled_at timestamptz,disabled_at timestamptz,
  features text[] not null default '{}',usage_limits jsonb not null default '{}',grant_source text not null default 'commercial',
  contract_id uuid,revision integer not null default 1,updated_at timestamptz not null default statement_timestamp(),primary key(business_id,module_code)
);
create table if not exists public.commercial_trial_quotes(
  id uuid primary key default gen_random_uuid(),business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  created_by uuid not null references auth.users(id),module_revision integer not null,terms jsonb not null,created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null default statement_timestamp()+interval '10 minutes'
);
create table if not exists public.module_trial_history(
  id uuid primary key default gen_random_uuid(),business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  started_at timestamptz not null,original_ends_at timestamptz not null,ends_at timestamptz not null,activated_by uuid not null references auth.users(id),
  activation_request_id uuid not null unique,quote_id uuid not null references public.commercial_trial_quotes(id),terms jsonb not null,schedule_version integer not null default 0,
  unique(business_id,module_code),check(ends_at>started_at)
);
create table if not exists public.commercial_audit(
  id uuid primary key,action text not null,business_id uuid references public.commercial_businesses(id),module_code text references public.commercial_modules(code),
  actor_id uuid references auth.users(id),request jsonb not null,previous jsonb,result jsonb,reason text not null,created_at timestamptz not null default statement_timestamp()
);
create table if not exists public.commercial_purchase_requests(
  id uuid primary key,business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  requested_by uuid not null references auth.users(id),status text not null default 'pending' check(status in ('pending','approved','declined')),
  terms jsonb not null,note text,created_at timestamptz not null default statement_timestamp(),resolved_at timestamptz,resolved_by uuid references auth.users(id)
);
create unique index if not exists commercial_open_request_idx on public.commercial_purchase_requests(business_id,module_code) where status='pending';
create table if not exists public.commercial_contracts(
  id uuid primary key,business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  request_id uuid unique references public.commercial_purchase_requests(id),terms jsonb not null,confirmed_by uuid not null references auth.users(id),
  confirmation_note text not null,confirmed_at timestamptz not null default statement_timestamp()
);
create table if not exists public.commercial_financial_entries(
  id uuid primary key,business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  kind text not null check(kind in ('revenue','external_cost')),amount numeric(12,2) not null check(amount>0 and amount<=9999999999.99),
  reference text not null,note text not null,occurred_at timestamptz not null,created_by uuid not null references auth.users(id),created_at timestamptz not null default statement_timestamp()
);
create table if not exists public.module_usage_events(
  id uuid primary key default gen_random_uuid(),business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  user_id uuid references auth.users(id),event_type text not null,operation_id uuid not null unique,metadata jsonb not null default '{}',created_at timestamptz not null default statement_timestamp()
);
create index if not exists module_usage_events_scope_idx on public.module_usage_events(business_id,module_code,created_at);
create table if not exists public.commercial_usage_counters(
  business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  scope text not null,resource text not null,used bigint not null default 0 check(used>=0),primary key(business_id,module_code,scope,resource)
);
create table if not exists public.commercial_reports(
  id uuid primary key,business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  user_id uuid not null references auth.users(id),date_from date not null,date_to date not null,summary jsonb not null,developer_preview boolean not null default false,
  created_at timestamptz not null default statement_timestamp()
);
create index if not exists commercial_reports_scope_idx on public.commercial_reports(business_id,module_code,created_at desc,id);
create table if not exists public.commercial_notifications(
  id uuid primary key default gen_random_uuid(),business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  trial_id uuid not null references public.module_trial_history(id),schedule_version integer not null,kind text not null,title text not null,body text not null,
  due_at timestamptz not null,delivered_at timestamptz,cancelled_at timestamptz,unique(trial_id,schedule_version,kind)
);
create table if not exists public.commercial_notification_reads(
  notification_id uuid not null references public.commercial_notifications(id),user_id uuid not null references auth.users(id),read_at timestamptz not null default statement_timestamp(),primary key(notification_id,user_id)
);
create table if not exists public.commercial_notification_preferences(
  business_id uuid primary key references public.commercial_businesses(id),email_opt_in boolean not null default false,whatsapp_opt_in boolean not null default false,
  updated_by uuid not null references auth.users(id),updated_at timestamptz not null default statement_timestamp()
);
create table if not exists public.commercial_jobs(
  id uuid primary key,business_id uuid not null references public.commercial_businesses(id),module_code text not null references public.commercial_modules(code),
  created_by uuid not null references auth.users(id),feature text not null,license_scope text,kind text not null default 'demo' check(kind='demo'),
  status text not null default 'queued' check(status in ('queued','completed','paused','cancelled')),result jsonb,created_at timestamptz not null default statement_timestamp(),finished_at timestamptz
);

-- Las tablas de control son privadas; los RPC publican únicamente las proyecciones autorizadas.
do $$ declare name text;begin
  foreach name in array array['commercial_businesses','commercial_preserved_features','commercial_modules','commercial_features','commercial_business_modules','commercial_trial_quotes','module_trial_history',
    'commercial_audit','commercial_purchase_requests','commercial_contracts','commercial_financial_entries','module_usage_events','commercial_usage_counters','commercial_reports',
    'commercial_notifications','commercial_notification_reads','commercial_notification_preferences','commercial_jobs'] loop
    execute format('alter table public.%I enable row level security',name);execute format('revoke all on public.%I from public,anon,authenticated',name);
  end loop;
end $$;

create or replace function public.commercial_business_id()
returns uuid language sql stable security definer set search_path='' as $$ select id from public.commercial_businesses where singleton $$;
create or replace function public.require_commercial_owner()
returns void language plpgsql stable security definer set search_path='' as $$ begin
  if public.panel_role() is null or public.panel_role() not in ('admin','superadmin') then raise exception 'Business owner access required' using errcode='42501';end if;
end $$;
create or replace function public.commercial_effective_status(p_status text,p_ends timestamptz)
returns text language sql stable set search_path='' as $$ select case when p_status='trial_active' and (p_ends is null or p_ends<=statement_timestamp()) then 'trial_expired' else coalesce(p_status,'available') end $$;

create or replace function public.commercial_feature_allowed(p_feature text)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(public.panel_role() in ('admin','superadmin') and exists(
    select from public.commercial_features f join public.commercial_modules m on m.code=f.module_code
      join public.commercial_business_modules b on b.module_code=m.code and b.business_id=public.commercial_business_id()
    where f.feature=p_feature and m.active and m.implemented and m.development_status='production_ready'
      and exists(select from public.panel_modules where key='module_'||m.code and enabled)
      and p_feature=any(b.features) and (b.access_status='purchased' or b.access_status='trial_active' and b.trial_started_at<=statement_timestamp() and b.trial_ends_at>statement_timestamp())
  ),false)
$$;
create or replace function public.require_commercial_feature(p_code text,p_feature text,p_preview boolean default false)
returns void language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_commercial_owner();
  if not exists(select from public.commercial_features where feature=p_feature and module_code=p_code) then raise exception 'Unknown module feature' using errcode='22023';end if;
  if p_preview then
    perform public.require_panel_superadmin();
    if not exists(select from public.commercial_modules where code=p_code and implemented and development_status in ('testing','demo_ready','production_ready')) then
      raise exception 'Module implementation is not ready' using errcode='42501';end if;
  elsif not public.commercial_feature_allowed(p_feature) or exists(select from public.commercial_business_modules where business_id=public.commercial_business_id() and module_code=p_code
    and access_status='trial_active' and trial_ends_at<=clock_timestamp()) then raise exception 'Module trial or purchase required' using errcode='42501',detail='COMMERCIAL_ACCESS_REQUIRED';end if;
end $$;

-- Se conservan todos los permisos del paquete vigente. Solo las capacidades adicionales
-- consultan la licencia comercial; los flags previos expresamente habilitados se respetan.
create or replace function public.panel_can(p_module text)
returns boolean language sql stable security definer set search_path='' as $$
  select case public.panel_role()
    when 'superadmin' then p_module is not null and p_module<>'my_barber_activity'
    when 'admin' then p_module in ('daily_operation','visit_registration','advanced_sales','basic_customer_history','barber_management','commission_management',
      'configuration','golden_customer_campaign','my_checkout_activity','staff_checkout','commercial_center')
      or p_module='extended_sales_analysis' and (exists(select from public.commercial_preserved_features where business_id=public.commercial_business_id() and feature=p_module) or public.commercial_feature_allowed(p_module))
      or p_module in ('commercial_reports','crm_insights','commission_insights') and public.commercial_feature_allowed(p_module)
    when 'barber' then p_module is not distinct from 'my_barber_activity'
    when 'reception' then p_module='my_checkout_activity' or p_module in ('visit_registration','basic_customer_history','golden_customer_campaign','staff_checkout')
      and exists(select from public.panel_modules where key=p_module and enabled)
    else false end
$$;
create or replace function public.get_panel_access()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',public.panel_role(),'password_state',public.panel_password_state(),'server_time',statement_timestamp(),
    'barber_id',case when public.panel_role()='barber' then (select barber_id from public.panel_members where user_id=auth.uid()) end,
    'modules',(select jsonb_object_agg(key,public.panel_can(key)) from (select key from public.panel_modules union values('my_barber_activity'),('my_checkout_activity')) m),
    'module_expires_at',(select coalesce(jsonb_object_agg(f.feature,b.trial_ends_at),'{}'::jsonb) from public.commercial_business_modules b
      join public.commercial_features f on f.module_code=b.module_code where b.business_id=public.commercial_business_id() and b.access_status='trial_active'
      and public.panel_role()='admin' and not exists(select from public.commercial_preserved_features where business_id=b.business_id and feature=f.feature)))
$$;

-- Una habilitación anterior conserva ese derecho como parte del acceso existente.
-- No inicia una prueba, no concede funciones nuevas y no representa una compra.
insert into public.commercial_preserved_features(business_id,feature,source)
select public.commercial_business_id(),'extended_sales_analysis','previous_feature_flag'
where not exists(select from public.natgold_schema_versions where version='20261220_commercial')
  and exists(select from public.panel_modules where key='extended_sales_analysis' and enabled) on conflict do nothing;

create or replace function public.commercial_request_seen(p_id uuid,p_action text,p_request jsonb)
returns boolean language plpgsql security definer set search_path='' as $$ declare prior public.commercial_audit%rowtype;begin
  if p_id is null or auth.uid() is null then raise exception 'Operation identity required' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-request:'||p_id,0));select * into prior from public.commercial_audit where id=p_id;
  if found then
    if (prior.action,prior.actor_id,prior.request) is distinct from (p_action,auth.uid(),p_request) then raise exception 'Operation identity already used' using errcode='40001';end if;return true;
  end if;return false;
end $$;
create or replace function public.commercial_terms(p_code text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('module_name',name,'trial_duration_days',trial_duration_days,'activation_price',activation_price,'recurring_price',recurring_price,
    'billing_type',billing_type,'currency',currency,'features',offered_features,'limits',default_limits,'conditions',conditions,'no_automatic_charge',true)
    from public.commercial_modules where code=p_code
$$;
create or replace function public.commercial_module_snapshot(p_code text)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(m)-'implemented' || jsonb_build_object('implemented',m.implemented,'state',public.commercial_effective_status(b.access_status,b.trial_ends_at),
    'trial_started_at',b.trial_started_at,'trial_ends_at',b.trial_ends_at,'purchased_at',b.purchased_at,'grant_source',b.grant_source,
    'trial_used',exists(select from public.module_trial_history where business_id=public.commercial_business_id() and module_code=m.code),
    'has_access',exists(select from unnest(b.features) f where public.commercial_feature_allowed(f)),
    'trial_available',m.commercial_visible and m.active and m.implemented and m.development_status='production_ready' and m.trial_enabled
      and m.activation_price is not null and (m.billing_type='one_time' or m.recurring_price is not null)
      and coalesce(b.access_status,'available')='available' and not exists(select from public.module_trial_history where business_id=public.commercial_business_id() and module_code=m.code)
      and exists(select from public.panel_modules where key='commercial_trials_enabled' and enabled) and exists(select from public.panel_modules where key='module_'||m.code and enabled),
    'licensed_features',coalesce(to_jsonb(b.features),'[]'::jsonb),'usage_limits',coalesce(b.usage_limits,m.default_limits),
    'conversion_terms',coalesce((select terms from public.commercial_contracts where id=b.contract_id),
      (select terms from public.module_trial_history where business_id=public.commercial_business_id() and module_code=m.code),public.commercial_terms(m.code)),
    'feature_labels',(select coalesce(jsonb_object_agg(feature,label),'{}'::jsonb) from public.commercial_features where module_code=m.code))
  from public.commercial_modules m left join public.commercial_business_modules b on b.module_code=m.code and b.business_id=public.commercial_business_id() where m.code=p_code
$$;

create or replace function public.schedule_commercial_notifications(p_trial uuid,p_extended boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare t public.module_trial_history%rowtype;r record;begin
  select * into t from public.module_trial_history where id=p_trial;
  for r in select * from (values
    ('activated',t.started_at,'Prueba activada','Ya puedes utilizar las funciones autorizadas. No se realizará ningún cobro automático.'),
    ('day_7',t.started_at+interval '7 days','Una semana de prueba','Consulta los resultados registrados y las herramientas que todavía puedes explorar.'),
    ('half',t.started_at+(t.ends_at-t.started_at)/2,'Tu prueba está a la mitad','Revisa los reportes generados y las oportunidades identificadas.'),
    ('remaining_7',t.ends_at-interval '7 days','Quedan siete días','Puedes consultar el uso y solicitar la contratación si deseas continuar.'),
    ('remaining_3',t.ends_at-interval '3 days','Quedan tres días','Tus configuraciones e información se conservarán cuando termine la prueba.'),
    ('remaining_1',t.ends_at-interval '1 day','Queda un día','Al finalizar se detendrán las operaciones adicionales. Tu paquete contratado seguirá disponible.'),
    ('expired',t.ends_at,'Tu prueba ha finalizado','Puedes consultar el resumen final o continuar con tu paquete contratado. No se ha realizado ningún cobro automático.')
  ) v(kind,due,title,body) where
    (kind='activated' and not p_extended or kind<>'activated' and due>t.started_at and due<=t.ends_at)
    and (not p_extended or due>statement_timestamp())
    and (kind='expired' or not exists(select from public.commercial_notifications n where n.trial_id=t.id and n.kind=v.kind and n.delivered_at is not null))
  loop
    insert into public.commercial_notifications(business_id,module_code,trial_id,schedule_version,kind,title,body,due_at)
      values(t.business_id,t.module_code,t.id,t.schedule_version,r.kind,r.title,r.body,r.due) on conflict do nothing;
  end loop;
end $$;

create or replace function public.get_commercial_trial_quote(p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.commercial_modules%rowtype;q public.commercial_trial_quotes%rowtype;begin
  perform public.require_commercial_owner();select * into m from public.commercial_modules where code=p_code;
  if not found or not m.commercial_visible or not m.active or not m.implemented or m.development_status<>'production_ready' or not m.trial_enabled
    or not exists(select from public.panel_modules where key in ('commercial_trials_enabled') and enabled)
    or not exists(select from public.panel_modules where key='module_'||p_code and enabled) then raise exception 'This module is not eligible for a trial' using errcode='42501';end if;
  if m.activation_price is null or m.billing_type<>'one_time' and m.recurring_price is null then raise exception 'Configure the commercial price before offering a trial' using errcode='22023';end if;
  if exists(select from public.module_trial_history where business_id=public.commercial_business_id() and module_code=p_code)
    or exists(select from public.commercial_business_modules where business_id=public.commercial_business_id() and module_code=p_code and access_status<>'available') then
    raise exception 'The business has already used this trial or has a license' using errcode='22023';end if;
  if (select count(*) from public.commercial_trial_quotes where created_by=auth.uid() and expires_at>statement_timestamp())>=20 then raise exception 'Too many pending confirmations' using errcode='54000';end if;
  insert into public.commercial_trial_quotes(business_id,module_code,created_by,module_revision,terms)
    values(public.commercial_business_id(),p_code,auth.uid(),m.revision,public.commercial_terms(p_code)) returning * into q;
  return to_jsonb(q)-'created_by'||jsonb_build_object('server_time',statement_timestamp(),'estimated_start',statement_timestamp(),'estimated_end',statement_timestamp()+make_interval(days=>m.trial_duration_days));
end $$;

create or replace function public.start_commercial_trial(p_quote uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.commercial_trial_quotes%rowtype;m public.commercial_modules%rowtype;t public.module_trial_history%rowtype;payload jsonb:=jsonb_build_object('quote',p_quote);started timestamptz:=statement_timestamp();begin
  perform public.require_commercial_owner();select * into q from public.commercial_trial_quotes where id=p_quote and business_id=public.commercial_business_id() and created_by=auth.uid();
  if not found then raise exception 'Trial confirmation unavailable' using errcode='42501';end if;
  if public.commercial_request_seen(p_request,'start_trial',payload) then return public.commercial_module_snapshot(q.module_code);end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||q.business_id||':'||q.module_code,0));
  select * into m from public.commercial_modules where code=q.module_code for share;
  if q.expires_at<=started or m.revision<>q.module_revision then raise exception 'Trial terms changed. Review the confirmation again' using errcode='40001';end if;
  if not m.commercial_visible or not m.active or not m.implemented or m.development_status<>'production_ready' or not m.trial_enabled
    or not exists(select from public.panel_modules where key='commercial_trials_enabled' and enabled)
    or not exists(select from public.panel_modules where key='module_'||m.code and enabled) then raise exception 'This module is not eligible for a trial' using errcode='42501';end if;
  if exists(select from public.module_trial_history where business_id=q.business_id and module_code=q.module_code) then raise exception 'One trial per business and module' using errcode='22023';end if;
  if exists(select from public.commercial_business_modules where business_id=q.business_id and module_code=q.module_code and access_status<>'available') then raise exception 'Module already licensed or disabled' using errcode='22023';end if;
  insert into public.commercial_business_modules(business_id,module_code,access_status,trial_started_at,trial_ends_at,enabled_at,features,usage_limits)
    values(q.business_id,m.code,'trial_active',started,started+make_interval(days=>m.trial_duration_days),started,m.offered_features,m.default_limits)
    on conflict(business_id,module_code) do update set access_status='trial_active',trial_started_at=excluded.trial_started_at,trial_ends_at=excluded.trial_ends_at,
      enabled_at=excluded.enabled_at,features=excluded.features,usage_limits=excluded.usage_limits,revision=public.commercial_business_modules.revision+1,updated_at=started;
  insert into public.module_trial_history(business_id,module_code,started_at,original_ends_at,ends_at,activated_by,activation_request_id,quote_id,terms)
    values(q.business_id,m.code,started,started+make_interval(days=>m.trial_duration_days),started+make_interval(days=>m.trial_duration_days),auth.uid(),p_request,q.id,q.terms) returning * into t;
  perform public.schedule_commercial_notifications(t.id);
  insert into public.module_usage_events(business_id,module_code,user_id,event_type,operation_id) values(q.business_id,m.code,auth.uid(),'trial_started',p_request);
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,result,reason)
    values(p_request,'start_trial',q.business_id,m.code,auth.uid(),payload,jsonb_build_object('trial',t.id,'start',t.started_at,'end',t.ends_at),'Explicit owner confirmation');
  return public.commercial_module_snapshot(m.code);
end $$;

create or replace function public.configure_commercial_module(p_code text,p_revision integer,p_patch jsonb,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.commercial_modules%rowtype;n public.commercial_modules%rowtype;payload jsonb;entry record;begin
  perform public.require_panel_superadmin();payload:=jsonb_build_object('code',p_code,'revision',p_revision,'patch',p_patch,'reason',btrim(p_reason));
  if public.commercial_request_seen(p_request,'configure_module',payload) then return public.commercial_module_snapshot(p_code);end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 or p_patch is null or jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>32000
    or exists(select from jsonb_object_keys(p_patch) k where k not in ('name','description','problem','benefits','preview','conditions','development_status','commercial_visible','active','trial_enabled',
      'trial_duration_days','activation_price','recurring_price','billing_type','offered_features','default_limits')) then raise exception 'Review module configuration and reason' using errcode='22023';end if;
  select * into m from public.commercial_modules where code=p_code for update;
  if not found or m.revision is distinct from p_revision then raise exception 'Module configuration changed. Refresh before saving' using errcode='40001';end if;
  n:=jsonb_populate_record(m,p_patch);
  if n.development_status='production_ready' and not m.implemented then raise exception 'This module has no operational implementation yet' using errcode='22023';end if;
  if n.development_status not in ('development','testing','demo_ready','production_ready') or n.billing_type not in ('one_time','monthly','annual') or n.trial_duration_days not between 1 and 365
    or n.name is null or char_length(btrim(n.name)) not between 1 and 100 or n.description is null or char_length(n.description)>600 or n.problem is null or char_length(n.problem)>600
    or n.preview is null or char_length(n.preview)>1200 or n.conditions is null or char_length(n.conditions)>1600 or jsonb_typeof(n.benefits) is distinct from 'array' or jsonb_array_length(n.benefits)>12
    or exists(select from jsonb_array_elements(n.benefits) v where jsonb_typeof(v)<>'string' or char_length(v#>>'{}') not between 1 and 160)
    or n.active is null or n.trial_enabled is null or n.commercial_visible is null or n.offered_features is null or cardinality(n.offered_features) not between 1 and 12
    or exists(select from unnest(n.offered_features) f where not exists(select from public.commercial_features where feature=f and module_code=p_code))
    or cardinality(n.offered_features)<>(select count(distinct f) from unnest(n.offered_features) f)
    or n.activation_price is not null and (not n.activation_price between 0 and 9999999999.99 or n.activation_price<>round(n.activation_price,2))
    or n.recurring_price is not null and (not n.recurring_price between 0 and 9999999999.99 or n.recurring_price<>round(n.recurring_price,2))
    or n.commercial_visible and (n.development_status not in ('demo_ready','production_ready') or n.activation_price is null or n.billing_type<>'one_time' and n.recurring_price is null)
    or jsonb_typeof(n.default_limits) is distinct from 'object' then raise exception 'Invalid commercial terms' using errcode='22023';end if;
  for entry in select * from jsonb_each(n.default_limits) loop
    if entry.key not in ('reports','messages','campaigns','automations','api_calls','storage_bytes') or jsonb_typeof(entry.value)<>'number'
      or (entry.value::text)::numeric not between 0 and 1000000000000 or (entry.value::text)::numeric<>trunc((entry.value::text)::numeric) then
      raise exception 'Usage limits must be nonnegative whole units' using errcode='22023';end if;
  end loop;
  update public.commercial_modules set name=btrim(n.name),description=n.description,problem=n.problem,benefits=n.benefits,preview=n.preview,conditions=n.conditions,
    development_status=n.development_status,commercial_visible=n.commercial_visible,active=n.active,trial_enabled=n.trial_enabled,trial_duration_days=n.trial_duration_days,
    activation_price=n.activation_price,recurring_price=n.recurring_price,billing_type=n.billing_type,offered_features=n.offered_features,default_limits=n.default_limits,
    revision=revision+1,updated_at=statement_timestamp() where code=p_code;
  insert into public.commercial_audit(id,action,module_code,actor_id,request,previous,result,reason)
    values(p_request,'configure_module',p_code,auth.uid(),payload,to_jsonb(m),public.commercial_module_snapshot(p_code),btrim(p_reason));
  return public.commercial_module_snapshot(p_code);
end $$;

create or replace function public.extend_commercial_trial(p_business uuid,p_code text,p_days integer,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.module_trial_history%rowtype;old_end timestamptz;new_end timestamptz;payload jsonb:=jsonb_build_object('business',p_business,'code',p_code,'days',p_days,'reason',btrim(p_reason));begin
  perform public.require_panel_superadmin();
  if p_business is distinct from public.commercial_business_id() or p_days is null or p_days not between 1 and 365 or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'Review the extension and its reason' using errcode='22023';end if;
  if public.commercial_request_seen(p_request,'extend_trial',payload) then return public.commercial_module_snapshot(p_code);end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||p_business||':'||p_code,0));
  select * into t from public.module_trial_history where business_id=p_business and module_code=p_code for update;
  if not found or exists(select from public.commercial_business_modules where business_id=p_business and module_code=p_code and access_status not in ('trial_active','trial_expired')) then
    raise exception 'Select an active or expired trial' using errcode='22023';end if;
  old_end:=t.ends_at;new_end:=greatest(old_end,statement_timestamp())+make_interval(days=>p_days);
  update public.module_trial_history set ends_at=new_end,schedule_version=schedule_version+1 where id=t.id;
  update public.commercial_business_modules set trial_ends_at=new_end,access_status='trial_active',disabled_at=null,revision=revision+1,updated_at=statement_timestamp() where business_id=p_business and module_code=p_code;
  update public.commercial_notifications set cancelled_at=statement_timestamp() where trial_id=t.id and delivered_at is null and kind<>'activated';
  perform public.schedule_commercial_notifications(t.id,true);
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,previous,result,reason)
    values(p_request,'extend_trial',p_business,p_code,auth.uid(),payload,jsonb_build_object('ends_at',old_end),jsonb_build_object('ends_at',new_end),btrim(p_reason));
  return public.commercial_module_snapshot(p_code);
end $$;

create or replace function public.request_commercial_purchase(p_code text,p_note text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.commercial_modules%rowtype;r public.commercial_purchase_requests%rowtype;payload jsonb:=jsonb_build_object('code',p_code,'note',nullif(btrim(p_note),''));begin
  perform public.require_commercial_owner();
  if public.commercial_request_seen(p_request,'request_purchase',payload) then return (select to_jsonb(p)-'requested_by'-'resolved_by' from public.commercial_purchase_requests p where p.id=p_request);end if;
  select * into m from public.commercial_modules where code=p_code for share;
  if not found or not m.active or m.development_status<>'production_ready' or not m.implemented or m.activation_price is null or m.billing_type<>'one_time' and m.recurring_price is null
    or not m.commercial_visible and not exists(select from public.module_trial_history where business_id=public.commercial_business_id() and module_code=p_code)
    or char_length(p_note)>500 then raise exception 'This module is not available for purchase requests' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||public.commercial_business_id()||':'||p_code,0));
  if exists(select from public.commercial_business_modules where business_id=public.commercial_business_id() and module_code=p_code and access_status='purchased') then raise exception 'Module already purchased' using errcode='22023';end if;
  select * into r from public.commercial_purchase_requests where business_id=public.commercial_business_id() and module_code=p_code and status='pending';
  if found then return to_jsonb(r)-'requested_by'-'resolved_by';end if;
  insert into public.commercial_purchase_requests(id,business_id,module_code,requested_by,terms,note)
    values(p_request,public.commercial_business_id(),p_code,auth.uid(),coalesce((select terms from public.module_trial_history where business_id=public.commercial_business_id() and module_code=p_code),public.commercial_terms(p_code)),nullif(btrim(p_note),'')) returning * into r;
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,result,reason)
    values(p_request,'request_purchase',r.business_id,p_code,auth.uid(),payload,to_jsonb(r)-'requested_by','Owner purchase request; no payment performed');
  return to_jsonb(r)-'requested_by'-'resolved_by';
end $$;

create or replace function public.resolve_commercial_purchase(p_purchase uuid,p_approve boolean,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.commercial_purchase_requests%rowtype;m public.commercial_modules%rowtype;payload jsonb:=jsonb_build_object('purchase',p_purchase,'approve',p_approve,'reason',btrim(p_reason));features text[];begin
  perform public.require_panel_superadmin();
  if p_approve is null or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then raise exception 'Manual decision and reason required' using errcode='22023';end if;
  if public.commercial_request_seen(p_request,'resolve_purchase',payload) then return (select jsonb_build_object('status',status,'module_code',module_code) from public.commercial_purchase_requests where id=p_purchase);end if;
  select * into r from public.commercial_purchase_requests where id=p_purchase for update;
  if not found or r.status<>'pending' or r.business_id<>public.commercial_business_id() then raise exception 'Pending purchase request unavailable' using errcode='40001';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||r.business_id||':'||r.module_code,0));
  select * into m from public.commercial_modules where code=r.module_code for share;
  if p_approve and (not m.active or not m.implemented or m.development_status<>'production_ready') then raise exception 'Module implementation is not ready' using errcode='42501';end if;
  if p_approve then
    select array_agg(value) into features from jsonb_array_elements_text(r.terms->'features');
    insert into public.commercial_contracts(id,business_id,module_code,request_id,terms,confirmed_by,confirmation_note)
      values(p_request,r.business_id,r.module_code,r.id,r.terms,auth.uid(),btrim(p_reason));
    insert into public.commercial_business_modules(business_id,module_code,access_status,purchased_at,enabled_at,features,usage_limits,contract_id)
      values(r.business_id,r.module_code,'purchased',statement_timestamp(),statement_timestamp(),features,r.terms->'limits',p_request)
      on conflict(business_id,module_code) do update set access_status='purchased',purchased_at=excluded.purchased_at,enabled_at=excluded.enabled_at,disabled_at=null,
        features=excluded.features,usage_limits=excluded.usage_limits,contract_id=excluded.contract_id,grant_source='commercial',revision=public.commercial_business_modules.revision+1,updated_at=statement_timestamp();
  end if;
  update public.commercial_purchase_requests set status=case when p_approve then 'approved' else 'declined' end,resolved_at=statement_timestamp(),resolved_by=auth.uid() where id=r.id;
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,previous,result,reason)
    values(p_request,'resolve_purchase',r.business_id,r.module_code,auth.uid(),payload,jsonb_build_object('status',r.status),jsonb_build_object('approved',p_approve),btrim(p_reason));
  return jsonb_build_object('status',case when p_approve then 'approved' else 'declined' end,'module_code',r.module_code);
end $$;

create or replace function public.set_commercial_access_status(p_business uuid,p_code text,p_status text,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.commercial_business_modules%rowtype;payload jsonb:=jsonb_build_object('business',p_business,'code',p_code,'status',p_status,'reason',btrim(p_reason));begin
  perform public.require_panel_superadmin();
  if p_business is distinct from public.commercial_business_id() or p_status is null or p_status not in ('available','suspended','disabled','resume') or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'Invalid license status or reason' using errcode='22023';end if;
  if public.commercial_request_seen(p_request,'set_access',payload) then return public.commercial_module_snapshot(p_code);end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||p_business||':'||p_code,0));
  select * into old from public.commercial_business_modules where business_id=p_business and module_code=p_code for update;
  if p_status='resume' then p_status:=case when old.purchased_at is not null or old.grant_source='legacy_flag' then 'purchased'
    when old.trial_ends_at>statement_timestamp() then 'trial_active' when old.trial_started_at is not null then 'trial_expired' else 'available' end;end if;
  insert into public.commercial_business_modules(business_id,module_code,access_status,disabled_at) values(p_business,p_code,p_status,statement_timestamp())
    on conflict(business_id,module_code) do update set access_status=p_status,disabled_at=statement_timestamp(),revision=public.commercial_business_modules.revision+1,updated_at=statement_timestamp();
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,previous,result,reason)
    values(p_request,'set_access',p_business,p_code,auth.uid(),payload,to_jsonb(old),public.commercial_module_snapshot(p_code),btrim(p_reason));
  return public.commercial_module_snapshot(p_code);
end $$;

create or replace function public.record_commercial_financial_entry(p_business uuid,p_code text,p_kind text,p_amount numeric,p_reference text,p_note text,p_occurred timestamptz,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb:=jsonb_build_object('business',p_business,'code',p_code,'kind',p_kind,'amount',p_amount,'reference',btrim(p_reference),'note',btrim(p_note),'occurred',p_occurred);begin
  perform public.require_panel_superadmin();
  if p_business is distinct from public.commercial_business_id() or p_kind is null or p_kind not in ('revenue','external_cost') or p_amount is null or not p_amount between .01 and 9999999999.99
    or p_amount<>round(p_amount,2) or p_reference is null or char_length(btrim(p_reference)) not between 1 and 120 or p_note is null or char_length(btrim(p_note)) not between 3 and 500
    or p_occurred is null or not isfinite(p_occurred) or p_occurred>statement_timestamp() then raise exception 'Review the actual financial entry and reference' using errcode='22023';end if;
  if public.commercial_request_seen(p_request,'financial_entry',payload) then return jsonb_build_object('id',p_request);end if;
  insert into public.commercial_financial_entries(id,business_id,module_code,kind,amount,reference,note,occurred_at,created_by)
    values(p_request,p_business,p_code,p_kind,p_amount,btrim(p_reference),btrim(p_note),p_occurred,auth.uid());
  insert into public.commercial_audit(id,action,business_id,module_code,actor_id,request,result,reason)
    values(p_request,'financial_entry',p_business,p_code,auth.uid(),payload,jsonb_build_object('amount',p_amount,'kind',p_kind),btrim(p_note));
  return jsonb_build_object('id',p_request);
end $$;

create or replace function public.commercial_usage_scope(p_code text)
returns text language sql stable security definer set search_path='' as $$
  select case when b.access_status='trial_active' then 'trial:'||t.id::text
    else 'contract:'||coalesce(b.contract_id::text,'legacy')||case when c.terms->>'billing_type'='monthly' then ':'||to_char(statement_timestamp(),'YYYY-MM')
      when c.terms->>'billing_type'='annual' then ':'||to_char(statement_timestamp(),'YYYY') else '' end end
  from public.commercial_business_modules b left join public.module_trial_history t on t.business_id=b.business_id and t.module_code=b.module_code
    left join public.commercial_contracts c on c.id=b.contract_id where b.business_id=public.commercial_business_id() and b.module_code=p_code
$$;
create or replace function public.consume_commercial_usage(p_code text,p_resource text,p_units bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare usage_scope text:=public.commercial_usage_scope(p_code);maximum bigint;current_used bigint;begin
  if usage_scope is null or p_units is null or p_units<1 or p_resource not in ('reports','messages','campaigns','automations','api_calls','storage_bytes') then raise exception 'Invalid usage reservation' using errcode='22023';end if;
  select coalesce((usage_limits->>p_resource)::bigint,0) into maximum from public.commercial_business_modules where business_id=public.commercial_business_id() and module_code=p_code for share;
  insert into public.commercial_usage_counters(business_id,module_code,scope,resource) values(public.commercial_business_id(),p_code,usage_scope,p_resource) on conflict do nothing;
  select used into current_used from public.commercial_usage_counters where business_id=public.commercial_business_id() and module_code=p_code and commercial_usage_counters.scope=usage_scope and resource=p_resource for update;
  if p_units>maximum-current_used then raise exception 'Module usage limit reached' using errcode='54000',detail='COMMERCIAL_QUOTA_EXCEEDED';end if;
  update public.commercial_usage_counters set used=used+p_units where business_id=public.commercial_business_id() and module_code=p_code and commercial_usage_counters.scope=usage_scope and resource=p_resource;
  return jsonb_build_object('resource',p_resource,'used',current_used+p_units,'limit',maximum,'remaining',maximum-current_used-p_units,'scope',usage_scope);
end $$;

create or replace function public.get_commercial_report(p_code text,p_from date,p_to date,p_request uuid,p_preview boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare feature text;prior public.commercial_reports%rowtype;result jsonb;quota jsonb;start_at timestamptz;end_at timestamptz;begin
  perform public.require_commercial_owner();if p_preview then perform public.require_panel_superadmin();end if;
  feature:=case p_code when 'commercial_intelligence' then 'commercial_reports' when 'advanced_crm' then 'crm_insights' when 'advanced_commissions' then 'commission_insights' end;
  if feature is null or p_request is null or p_preview is null then raise exception 'Unknown operational report' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-report:'||p_request,0));
  select * into prior from public.commercial_reports where id=p_request;
  if found then
    if (prior.business_id,prior.module_code,prior.user_id,prior.date_from,prior.date_to,prior.developer_preview) is distinct from
      (public.commercial_business_id(),p_code,auth.uid(),p_from,p_to,p_preview) then raise exception 'Report identity already used' using errcode='40001';end if;
    return prior.summary;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||public.commercial_business_id()||':'||p_code,0));
  perform 1 from public.commercial_modules where code=p_code for share;
  perform public.require_commercial_feature(p_code,feature,p_preview);perform public.require_mvp_date_range(p_from,p_to);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from>p_to or p_to>(statement_timestamp() at time zone 'America/Guayaquil')::date then
    raise exception 'Choose a valid historical report period' using errcode='22023';end if;
  start_at:=p_from::timestamp at time zone 'America/Guayaquil';end_at:=(p_to+1)::timestamp at time zone 'America/Guayaquil';
  if not p_preview then quota:=public.consume_commercial_usage(p_code,'reports',1);end if;
  if p_code='commercial_intelligence' then
    result:=(with sales as materialized(select *,coalesce(order_id,id) as checkout from public.mvp_sales where voided_at is null and created_at>=start_at and created_at<end_at),
      services as(select service_id,service_name as name,count(*) as units,sum(amount) as revenue from sales group by service_id,service_name order by revenue desc,service_id limit 20),
      barbers as(select barber_id,coalesce(barber_name,'Sin barbero') as name,count(*) as units,sum(amount) as revenue,sum(commission_amount) as commissions from sales group by barber_id,barber_name),
      days as(select (created_at at time zone 'America/Guayaquil')::date as day,sum(amount) as revenue,count(distinct checkout) as sales from sales group by 1)
      select jsonb_build_object('metrics',jsonb_build_object('sales_analysed',count(distinct checkout),'revenue',coalesce(sum(amount),0),
        'services',count(*) filter(where item_kind='service'),'products',count(*) filter(where item_kind='product'),'commissions',coalesce(sum(commission_amount),0)),
        'services',(select coalesce(jsonb_agg(to_jsonb(s) order by revenue desc),'[]'::jsonb) from services s),
        'barbers',(select coalesce(jsonb_agg(to_jsonb(b) order by revenue desc),'[]'::jsonb) from barbers b),
        'days',(select coalesce(jsonb_agg(to_jsonb(d) order by day),'[]'::jsonb) from days d),
        'observation','Ingresos registrados y comisiones generadas; no representa utilidad neta ni ventas causadas por el módulo.') from sales);
  elsif p_code='advanced_crm' then
    result:=(with history as materialized(select client_id,count(distinct coalesce(order_id,id)) as visits,min(created_at) as first_visit,max(created_at) as last_visit,
        count(distinct coalesce(order_id,id)) filter(where created_at>=start_at) as period_visits
      from public.mvp_sales where voided_at is null and client_id is not null and created_at<end_at group by client_id),
      clients as materialized(select c.id,h.* from public.mvp_clients c left join history h on h.client_id=c.id where c.merged_into is null and c.created_at<end_at)
      select jsonb_build_object('metrics',jsonb_build_object('clients_analysed',count(*),'returning_clients',count(*) filter(where visits>=2),
        'inactive_clients',count(*) filter(where last_visit<end_at-interval '30 days'),'without_visits',count(*) filter(where last_visit is null),
        'clients_in_period',count(*) filter(where period_visits>0),'average_visit_gap_days',round(avg(extract(epoch from(last_visit-first_visit))/86400/nullif(visits-1,0)),1),
        'benefits_used',(select count(*) from public.mvp_loyalty_rewards where redeemed_at>=start_at and redeemed_at<end_at),'recovered_clients',null),
        'segments',jsonb_build_array(jsonb_build_object('name','Una visita','clients',count(*) filter(where visits=1)),
          jsonb_build_object('name','Dos o más visitas','clients',count(*) filter(where visits>=2)),jsonb_build_object('name','Sin visitas registradas','clients',count(*) filter(where visits is null))),
        'observation','La inactividad se identifica con 30 días sin visitas al cierre del período. No hay atribución de recuperación ni envíos de mensajes integrados.') from clients);
  else
    result:=(with generated as(select barber_id,sum(commission_amount) as amount,count(*) as services from public.mvp_sales where voided_at is null and created_at>=start_at and created_at<end_at group by barber_id),
      deliveries as(select barber_id,sum(amount) as amount from (select barber_id,amount from public.employee_payments where paid_at>=start_at and paid_at<end_at
        union all select barber_id,amount from public.mvp_settlements where paid_at>=start_at and paid_at<end_at) p group by barber_id),
      team as(select b.id,b.name,coalesce(g.amount,0) as generated,coalesce(g.services,0) as services,coalesce(d.amount,0) as paid_in_period,
        coalesce((select sum(balance) from public.employee_balance_lines(b.id)),0) as current_balance from public.mvp_barbers b left join generated g on g.barber_id=b.id left join deliveries d on d.barber_id=b.id)
      select jsonb_build_object('metrics',jsonb_build_object('commissions',coalesce(sum(generated),0),'paid_in_period',coalesce(sum(paid_in_period),0),
        'current_balance',coalesce(sum(current_balance),0),'employees_analysed',count(*)),
        'barbers',coalesce(jsonb_agg(to_jsonb(t) order by generated desc,name),'[]'::jsonb),
        'observation','Generación y entregas corresponden al período; el saldo acumulado es el actual e incluye propinas y ajustes. No se ordenan transferencias.') from team t);
  end if;
  result:=result||jsonb_build_object('id',p_request,'module_code',p_code,'from',p_from,'to',p_to,'generated_at',statement_timestamp(),'developer_preview',p_preview,'usage',quota);
  insert into public.commercial_reports(id,business_id,module_code,user_id,date_from,date_to,summary,developer_preview)
    values(p_request,public.commercial_business_id(),p_code,auth.uid(),p_from,p_to,result,p_preview);
  if not p_preview then insert into public.module_usage_events(business_id,module_code,user_id,event_type,operation_id,metadata)
    values(public.commercial_business_id(),p_code,auth.uid(),'report_generated',p_request,jsonb_build_object('from',p_from,'to',p_to,'metrics',result->'metrics'));end if;
  return result;
end $$;

create or replace function public.get_commercial_trial_results(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t public.module_trial_history%rowtype;cutoff timestamptz;begin
  perform public.require_commercial_owner();select * into t from public.module_trial_history where business_id=public.commercial_business_id() and module_code=p_code;
  if not found then return jsonb_build_object('trial',null,'reports_generated',0,'last_report',null,'periods','[]'::jsonb);end if;
  cutoff:=least(t.ends_at,statement_timestamp(),coalesce((select purchased_at from public.commercial_business_modules where business_id=t.business_id and module_code=p_code),'infinity'::timestamptz));
  return (with reports as materialized(select * from public.commercial_reports where business_id=t.business_id and module_code=p_code and not developer_preview and created_at>=t.started_at and created_at<=cutoff)
    select jsonb_build_object('trial',jsonb_build_object('started_at',t.started_at,'ends_at',t.ends_at),'terms',t.terms,'reports_generated',(select count(*) from reports),
      'last_report',(select summary from reports order by created_at desc,id limit 1),
      'periods',(select coalesce(jsonb_agg(to_jsonb(p) order by date_from,date_to),'[]'::jsonb) from (select distinct date_from,date_to from reports order by date_from,date_to limit 20) p),
      'note','Los indicadores del último reporte son una fotografía registrada; los períodos pueden superponerse. No se atribuyen ventas adicionales al uso del módulo.'));
end $$;

create or replace function public.commercial_job_allowed(p_job public.commercial_jobs)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(p_job.business_id=public.commercial_business_id() and p_job.kind='demo' and p_job.license_scope=public.commercial_usage_scope(p_job.module_code) and
    (exists(select from public.panel_members where user_id=p_job.created_by and role='admin') or exists(select from public.campaign_owners where user_id=p_job.created_by))
    and not exists(select from public.panel_password_setup where user_id=p_job.created_by and changed_at is null)
    and exists(select from public.commercial_features f join public.commercial_modules m on m.code=f.module_code
      join public.commercial_business_modules b on b.module_code=m.code and b.business_id=p_job.business_id where f.feature=p_job.feature and m.code=p_job.module_code
      and m.active and m.implemented and m.development_status='production_ready' and exists(select from public.panel_modules where key='module_'||m.code and enabled)
      and p_job.feature=any(b.features) and (b.access_status='purchased' or b.access_status='trial_active' and b.trial_ends_at>clock_timestamp())),false)
$$;
create or replace function public.reconcile_commercial_trials()
returns void language plpgsql security definer set search_path='' as $$ begin
  update public.commercial_business_modules set access_status='trial_expired',disabled_at=statement_timestamp(),revision=revision+1,updated_at=statement_timestamp()
    where access_status='trial_active' and trial_ends_at<=statement_timestamp();
  update public.commercial_jobs j set status='paused' where status='queued' and not public.commercial_job_allowed(j);
  update public.commercial_notifications set delivered_at=statement_timestamp() where delivered_at is null and cancelled_at is null and due_at<=statement_timestamp();
end $$;
create or replace function public.queue_commercial_demo(p_code text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare feature text;prior public.commercial_jobs%rowtype;begin
  perform public.require_commercial_owner();feature:=case p_code when 'commercial_intelligence' then 'commercial_reports' when 'advanced_crm' then 'crm_insights' when 'advanced_commissions' then 'commission_insights' end;
  if p_request is null or feature is null then raise exception 'Only implemented module demonstrations can be queued' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-job:'||p_request,0));select * into prior from public.commercial_jobs where id=p_request;
  if found then
    if (prior.business_id,prior.module_code,prior.created_by) is distinct from (public.commercial_business_id(),p_code,auth.uid()) then raise exception 'Job identity already used' using errcode='40001';end if;return to_jsonb(prior)-'created_by';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-commercial-license:'||public.commercial_business_id()||':'||p_code,0));
  perform 1 from public.commercial_modules where code=p_code for share;
  perform public.require_commercial_feature(p_code,feature);perform public.consume_commercial_usage(p_code,'automations',1);
  insert into public.commercial_jobs(id,business_id,module_code,created_by,feature,license_scope) values(p_request,public.commercial_business_id(),p_code,auth.uid(),feature,public.commercial_usage_scope(p_code)) returning * into prior;
  insert into public.module_usage_events(business_id,module_code,user_id,event_type,operation_id,metadata)
    values(prior.business_id,p_code,auth.uid(),'demo_queued',p_request,'{"external_messages":0}');
  return to_jsonb(prior)-'created_by';
end $$;
create or replace function public.process_commercial_jobs(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.commercial_jobs%rowtype;processed integer:=0;begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then perform public.require_panel_superadmin();end if;
  if p_limit is null or p_limit not between 1 and 50 then raise exception 'Invalid processing limit' using errcode='22023';end if;
  perform public.reconcile_commercial_trials();
  for job in select * from public.commercial_jobs where status='queued' order by created_at,id limit p_limit for update skip locked loop
    if not public.commercial_job_allowed(job) then update public.commercial_jobs set status='paused' where id=job.id;continue;end if;
    -- Esta versión no integra proveedores de mensajes, almacenamiento ni APIs de pago.
    update public.commercial_jobs set status='completed',finished_at=statement_timestamp(),result='{"demo":true,"external_messages":0,"external_cost":0}' where id=job.id;
    processed:=processed+1;
  end loop;
  return jsonb_build_object('processed_demos',processed,'external_messages',0,'external_cost',0);
end $$;

create or replace function public.get_commercial_notifications()
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_commercial_owner();perform public.reconcile_commercial_trials();
  return (with visible as materialized(select distinct on(n.trial_id,(n.due_at at time zone 'America/Guayaquil')::date) n.id,n.module_code,n.title,n.body,n.due_at,r.read_at
    from public.commercial_notifications n left join public.commercial_notification_reads r on r.notification_id=n.id and r.user_id=auth.uid()
    where n.business_id=public.commercial_business_id() and n.delivered_at is not null and n.cancelled_at is null
    order by n.trial_id,(n.due_at at time zone 'America/Guayaquil')::date,case n.kind when 'expired' then 0 when 'remaining_1' then 1 when 'remaining_3' then 2 when 'remaining_7' then 3 else 4 end,n.due_at desc)
    select jsonb_build_object('unread',(select count(*) from visible where read_at is null),'items',(select coalesce(jsonb_agg(to_jsonb(v) order by due_at desc),'[]'::jsonb) from (select * from visible order by due_at desc limit 30) v)));
end $$;
create or replace function public.read_commercial_notification(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$ begin
  perform public.require_commercial_owner();
  if not exists(select from public.commercial_notifications where id=p_id and business_id=public.commercial_business_id() and delivered_at is not null and cancelled_at is null) then raise exception 'Notification unavailable' using errcode='42501';end if;
  insert into public.commercial_notification_reads(notification_id,user_id) values(p_id,auth.uid()) on conflict do nothing;
end $$;
create or replace function public.save_commercial_notification_preferences(p_email boolean,p_whatsapp boolean)
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_commercial_owner();if p_email is null or p_whatsapp is null then raise exception 'Choose notification preferences explicitly' using errcode='22023';end if;
  insert into public.commercial_notification_preferences(business_id,email_opt_in,whatsapp_opt_in,updated_by) values(public.commercial_business_id(),p_email,p_whatsapp,auth.uid())
    on conflict(business_id) do update set email_opt_in=p_email,whatsapp_opt_in=p_whatsapp,updated_by=auth.uid(),updated_at=statement_timestamp();
  return jsonb_build_object('email_opt_in',p_email,'whatsapp_opt_in',p_whatsapp,'external_delivery_ready',false);
end $$;

create or replace function public.get_commercial_center()
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_commercial_owner();perform public.reconcile_commercial_trials();
  return jsonb_build_object('server_time',statement_timestamp(),'business',(select to_jsonb(b) from public.commercial_businesses b where b.id=public.commercial_business_id()),
    'modules',(select coalesce(jsonb_agg(public.commercial_module_snapshot(code) order by name),'[]'::jsonb) from public.commercial_modules
      where active and commercial_visible and development_status in ('demo_ready','production_ready')),
    'history',(select coalesce(jsonb_agg(jsonb_build_object('code',b.module_code,'name',m.name,'state',public.commercial_effective_status(b.access_status,b.trial_ends_at),
      'trial_started_at',b.trial_started_at,'trial_ends_at',b.trial_ends_at,'purchased_at',b.purchased_at) order by m.name),'[]'::jsonb)
      from public.commercial_business_modules b join public.commercial_modules m on m.code=b.module_code where b.business_id=public.commercial_business_id()
        and (b.trial_started_at is not null or b.purchased_at is not null or b.grant_source='legacy_flag')),
    'requests',(select coalesce(jsonb_agg(to_jsonb(r)-'requested_by'-'resolved_by' order by created_at desc),'[]'::jsonb) from
      (select * from public.commercial_purchase_requests where business_id=public.commercial_business_id() order by created_at desc limit 30) r),
    'usage',(select coalesce(jsonb_agg(jsonb_build_object('module_code',c.module_code,'resource',c.resource,'used',c.used,'scope',c.scope)),'[]'::jsonb) from public.commercial_usage_counters c
      where c.business_id=public.commercial_business_id() and c.scope=public.commercial_usage_scope(c.module_code)),
    'notification_preferences',coalesce((select jsonb_build_object('email_opt_in',email_opt_in,'whatsapp_opt_in',whatsapp_opt_in,'external_delivery_ready',false) from public.commercial_notification_preferences where business_id=public.commercial_business_id()),
      '{"email_opt_in":false,"whatsapp_opt_in":false,"external_delivery_ready":false}'::jsonb));
end $$;

create or replace function public.get_commercial_platform()
returns jsonb language plpgsql security definer set search_path='' as $$ begin
  perform public.require_panel_superadmin();perform public.reconcile_commercial_trials();
  return jsonb_build_object('server_time',statement_timestamp(),
    'modules',(select coalesce(jsonb_agg(public.commercial_module_snapshot(code) order by name),'[]'::jsonb) from public.commercial_modules),
    'businesses',(select jsonb_agg(to_jsonb(b)) from public.commercial_businesses b),
    'preserved_features',(select coalesce(jsonb_agg(to_jsonb(f)),'[]'::jsonb) from public.commercial_preserved_features f),
    'licenses',(select coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('state',public.commercial_effective_status(b.access_status,b.trial_ends_at)) order by b.updated_at desc),'[]'::jsonb) from public.commercial_business_modules b),
    'requests',(select coalesce(jsonb_agg(to_jsonb(r)-'requested_by'-'resolved_by' order by created_at desc),'[]'::jsonb) from (select * from public.commercial_purchase_requests order by created_at desc limit 100) r),
    'audit',(select coalesce(jsonb_agg(to_jsonb(a)-'actor_id' order by created_at desc),'[]'::jsonb) from (select * from public.commercial_audit order by created_at desc limit 50) a),
    'jobs',(select coalesce(jsonb_agg(to_jsonb(j)-'created_by' order by created_at desc),'[]'::jsonb) from (select * from public.commercial_jobs order by created_at desc limit 50) j),
    'metrics',jsonb_build_object('trials_total',(select count(*) from public.module_trial_history),
      'active_trials',(select count(*) from public.commercial_business_modules where access_status='trial_active' and trial_ends_at>statement_timestamp()),
      'ending_soon',(select count(*) from public.commercial_business_modules where access_status='trial_active' and trial_ends_at>statement_timestamp() and trial_ends_at<=statement_timestamp()+interval '7 days'),
      'expired_trials',(select count(*) from public.commercial_business_modules where public.commercial_effective_status(access_status,trial_ends_at)='trial_expired'),
      'pending_requests',(select count(*) from public.commercial_purchase_requests where status='pending'),
      'purchased_modules',(select count(*) from public.commercial_business_modules where access_status='purchased' and grant_source='commercial'),
      'trial_conversions',(select count(*) from public.module_trial_history t where exists(select from public.commercial_contracts c where c.business_id=t.business_id and c.module_code=t.module_code and c.confirmed_at>=t.started_at)),
      'recorded_revenue',coalesce((select sum(amount) from public.commercial_financial_entries where kind='revenue'),0),
      'recorded_external_cost',coalesce((select sum(amount) from public.commercial_financial_entries where kind='external_cost'),0)),
    'financial_entries',(select coalesce(jsonb_agg(to_jsonb(f)-'created_by' order by created_at desc),'[]'::jsonb) from (select * from public.commercial_financial_entries order by created_at desc limit 50) f));
end $$;

-- Permisos explícitos: ningún escritor interno ni tabla de licencias queda expuesto.
do $$ declare r record;begin
  for r in select p.oid::regprocedure as signature from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=any(array[
    'commercial_business_id','require_commercial_owner','commercial_effective_status','commercial_feature_allowed','require_commercial_feature',
    'commercial_request_seen','commercial_terms','commercial_module_snapshot','schedule_commercial_notifications','consume_commercial_usage','commercial_usage_scope',
    'commercial_job_allowed','reconcile_commercial_trials','get_commercial_trial_quote','start_commercial_trial','configure_commercial_module','extend_commercial_trial',
    'request_commercial_purchase','resolve_commercial_purchase','set_commercial_access_status','record_commercial_financial_entry','get_commercial_report','get_commercial_trial_results',
    'queue_commercial_demo','process_commercial_jobs','get_commercial_notifications','read_commercial_notification','save_commercial_notification_preferences','get_commercial_center','get_commercial_platform']) loop
    execute format('revoke all on function %s from public,anon,authenticated',r.signature);
  end loop;
end $$;
grant execute on function public.get_commercial_trial_quote(text),public.start_commercial_trial(uuid,uuid),public.configure_commercial_module(text,integer,jsonb,text,uuid),
  public.extend_commercial_trial(uuid,text,integer,text,uuid),public.request_commercial_purchase(text,text,uuid),public.resolve_commercial_purchase(uuid,boolean,text,uuid),
  public.set_commercial_access_status(uuid,text,text,text,uuid),public.record_commercial_financial_entry(uuid,text,text,numeric,text,text,timestamptz,uuid),
  public.get_commercial_report(text,date,date,uuid,boolean),public.get_commercial_trial_results(text),public.queue_commercial_demo(text,uuid),public.process_commercial_jobs(integer),
  public.get_commercial_notifications(),public.read_commercial_notification(uuid),public.save_commercial_notification_preferences(boolean,boolean),public.get_commercial_center(),public.get_commercial_platform()
  to authenticated;
do $$ begin if exists(select from pg_roles where rolname='service_role') then grant execute on function public.process_commercial_jobs(integer) to service_role;end if;end $$;
insert into public.natgold_schema_versions(version) values('20261220_commercial') on conflict do nothing;
notify pgrst,'reload schema';
commit;
