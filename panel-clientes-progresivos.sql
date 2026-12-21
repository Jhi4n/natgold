-- Aplicar después de panel-clientes-avanzados.sql (y de módulos comerciales, si ya está instalado).
-- Una sola ficha; no modifica ventas, pedidos ni importes históricos.
begin;
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261219_clients') then
    raise exception 'Instala panel-clientes-avanzados.sql antes de esta migración.';end if;
end $$;
alter table public.mvp_clients
  add column if not exists birthday date,
  add column if not exists sector text check(char_length(sector) between 1 and 120),
  add column if not exists cut_frequency_days integer check(cut_frequency_days between 1 and 730),
  add column if not exists preferences text check(char_length(preferences) between 1 and 1000),
  add column if not exists preferred_barber_id uuid references public.mvp_barbers(id),
  add column if not exists marketing_consent text not null default 'not_asked' check(marketing_consent in ('not_asked','authorized','rejected','revoked')),
  add column if not exists consent_recorded_at timestamptz,
  add column if not exists consent_recorded_by uuid references auth.users(id) on delete set null,
  add column if not exists field_states jsonb not null default '{}'::jsonb;

create or replace function public.client_profile_values(p_client public.mvp_clients)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('phone',p_client.phone,'acquisition_channel',nullif(p_client.acquisition_channel,'unknown'),
    'birthday',p_client.birthday,'sector',p_client.sector,'cut_frequency_days',p_client.cut_frequency_days,
    'preferences',p_client.preferences,'preferred_barber_id',p_client.preferred_barber_id,'age',p_client.age,'interest',p_client.interest)
$$;
-- Fotografiar lo conocido sin inventar cuándo se obtuvo un consentimiento histórico.
update public.mvp_clients c set
  marketing_consent=case when contact_opt_in then 'authorized' when contact_opt_in=false then 'rejected' else 'not_asked' end,
  field_states=(select jsonb_object_agg(key,case when value='null'::jsonb then 'not_asked' else 'provided' end) from jsonb_each(public.client_profile_values(c)))
where not exists(select from public.natgold_schema_versions where version='20261220_progressive_clients');

create table if not exists public.client_consent_history(
  id uuid primary key default gen_random_uuid(),client_id uuid not null references public.mvp_clients(id),
  previous_state text,new_state text not null,recorded_at timestamptz not null default clock_timestamp(),recorded_by uuid references auth.users(id) on delete set null
);
create table if not exists public.client_profile_requests(
  id uuid primary key,client_id uuid not null references public.mvp_clients(id),actor_id uuid references auth.users(id),
  request jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.client_suggestion_dismissals(
  id uuid primary key default gen_random_uuid(),client_id uuid not null references public.mvp_clients(id),field text not null,
  dismissed_at timestamptz not null default clock_timestamp(),dismissed_by uuid references auth.users(id) on delete set null
);
create index if not exists client_suggestion_dismissals_field_idx on public.client_suggestion_dismissals(client_id,field);
alter table public.client_consent_history enable row level security;
alter table public.client_profile_requests enable row level security;
alter table public.client_suggestion_dismissals enable row level security;
revoke all on public.client_consent_history,public.client_profile_requests,public.client_suggestion_dismissals from public,anon,authenticated;

create or replace function public.sync_client_profile()
returns trigger language plpgsql security definer set search_path='' as $$
declare entry record;old_values jsonb;next_values jsonb;state text;consent_changed boolean;begin
  if tg_op='UPDATE' then old_values:=public.client_profile_values(old);end if;
  next_values:=public.client_profile_values(new);
  if jsonb_typeof(new.field_states) is distinct from 'object' or exists(select from jsonb_object_keys(new.field_states) k where not next_values?k) then
    raise exception 'Invalid client information states' using errcode='22023';end if;
  for entry in select * from jsonb_each(next_values) loop
    state:=new.field_states->>entry.key;
    if state is null or tg_op='UPDATE' and entry.value is distinct from old_values->entry.key and new.field_states->entry.key is not distinct from old.field_states->entry.key then
      state:=case when entry.value='null'::jsonb then 'not_asked' else 'provided' end;
    end if;
    if state not in ('provided','not_asked','declined','pending_update')
      or state='provided' and entry.value='null'::jsonb or state in ('not_asked','declined') and entry.value<>'null'::jsonb then
      raise exception 'Information state does not match the provided value' using errcode='22023';end if;
    new.field_states:=jsonb_set(new.field_states,array[entry.key],to_jsonb(state));
  end loop;
  if new.birthday is not null and (not isfinite(new.birthday) or new.birthday>(statement_timestamp() at time zone 'America/Guayaquil')::date or new.birthday<date '1900-01-01') then
    raise exception 'Review the birthday' using errcode='22023';end if;
  if tg_op='INSERT' and new.marketing_consent='not_asked' then
    new.marketing_consent:=case when new.contact_opt_in then 'authorized' when new.contact_opt_in=false then 'rejected' else 'not_asked' end;
  elsif tg_op='UPDATE' and new.marketing_consent=old.marketing_consent and new.contact_opt_in is distinct from old.contact_opt_in then
    new.marketing_consent:=case when new.contact_opt_in then 'authorized' when new.contact_opt_in=false and old.marketing_consent='authorized' then 'revoked'
      when new.contact_opt_in=false then 'rejected' when old.marketing_consent in ('rejected','revoked') then old.marketing_consent else 'not_asked' end;
  end if;
  new.contact_opt_in:=case new.marketing_consent when 'authorized' then true when 'not_asked' then null else false end;
  consent_changed:=case when tg_op='INSERT' then new.marketing_consent<>'not_asked' else new.marketing_consent is distinct from old.marketing_consent end;
  if consent_changed then
    new.consent_recorded_at:=clock_timestamp();new.consent_recorded_by:=auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists natgold_client_profile_sync on public.mvp_clients;
create trigger natgold_client_profile_sync before insert or update on public.mvp_clients for each row execute function public.sync_client_profile();
create or replace function public.audit_client_consent()
returns trigger language plpgsql security definer set search_path='' as $$ begin
  if tg_op='INSERT' and new.marketing_consent<>'not_asked' or tg_op='UPDATE' and new.marketing_consent is distinct from old.marketing_consent then
    insert into public.client_consent_history(client_id,previous_state,new_state,recorded_by)
      values(new.id,case when tg_op='UPDATE' then old.marketing_consent end,new.marketing_consent,auth.uid());end if;
  return new;
end $$;
drop trigger if exists natgold_client_consent_audit on public.mvp_clients;
create trigger natgold_client_consent_audit after insert or update on public.mvp_clients for each row execute function public.audit_client_consent();

create or replace function public.save_client_profile(p_id uuid,p_patch jsonb,p_expected_updated_at timestamptz,p_confirm_overwrite boolean,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_client public.mvp_clients%rowtype;draft public.mvp_clients%rowtype;prior public.client_profile_requests%rowtype;payload jsonb;entry record;begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['visit_registration','basic_customer_history']);
  if p_id is null or p_request is null or p_confirm_overwrite is null or jsonb_typeof(p_patch) is distinct from 'object' or octet_length(p_patch::text)>10000
    or exists(select from jsonb_object_keys(p_patch) k where k not in ('name','phone','acquisition_channel','age','interest','birthday','sector','cut_frequency_days','preferences','preferred_barber_id','marketing_consent','field_states')) then
    raise exception 'Review the client information' using errcode='22023';end if;
  payload:=jsonb_build_object('client',p_id,'patch',p_patch,'expected',p_expected_updated_at,'confirm_overwrite',p_confirm_overwrite);
  perform pg_advisory_xact_lock(hashtextextended('natgold-client-profile-request:'||p_request,0));
  select * into prior from public.client_profile_requests where id=p_request;
  if found then
    if prior.actor_id is distinct from auth.uid() or prior.client_id is distinct from p_id or prior.request is distinct from payload then raise exception 'Client request identity changed' using errcode='40001';end if;
    return prior.result;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-client:'||p_id,0));
  select * into current_client from public.mvp_clients where id=p_id for update;
  if found and (current_client.merged_into is not null or p_expected_updated_at is distinct from current_client.updated_at) or not found and p_expected_updated_at is not null then
    raise exception 'Client record changed' using errcode='40001';end if;
  draft:=current_client;
  if draft.id is null then draft.id:=p_id;draft.acquisition_channel:='unknown';draft.marketing_consent:='not_asked';draft.field_states:='{}';end if;
  -- A patch changes only explicitly submitted fields. Closed sections never erase stored data.
  draft:=jsonb_populate_record(draft,p_patch-'field_states');
  draft.name:=nullif(btrim(draft.name),'');draft.phone:=public.mvp_phone(draft.phone);draft.interest:=nullif(btrim(draft.interest),'');
  draft.sector:=nullif(btrim(draft.sector),'');draft.preferences:=nullif(btrim(draft.preferences),'');
  draft.acquisition_channel:=coalesce(nullif(draft.acquisition_channel,''),'unknown');
  if p_patch?'field_states' then
    if jsonb_typeof(p_patch->'field_states') is distinct from 'object' then raise exception 'Invalid client information states' using errcode='22023';end if;
    draft.field_states:=draft.field_states||(p_patch->'field_states');end if;
  if current_client.id is null and draft.name is null then raise exception 'A name is required for quick registration' using errcode='22023';end if;
  if draft.marketing_consent is null or draft.marketing_consent not in ('not_asked','authorized','rejected','revoked') then raise exception 'Review the marketing consent' using errcode='22023';end if;
  if draft.marketing_consent='authorized' and draft.phone is null then raise exception 'A phone is required for authorized promotions' using errcode='22023';end if;
  if not p_confirm_overwrite and current_client.id is not null then
    for entry in select * from jsonb_each(p_patch-'field_states') loop
      if to_jsonb(current_client)->entry.key not in ('null'::jsonb,'"unknown"'::jsonb,'"not_asked"'::jsonb)
        and to_jsonb(current_client)->entry.key is distinct from to_jsonb(draft)->entry.key then
        raise exception 'Confirm changes to existing client information' using errcode='22023';end if;
    end loop;
    if exists(select from jsonb_each(draft.field_states) s where current_client.field_states->>s.key='declined'
      and (s.value<>'"declined"'::jsonb or public.client_profile_values(current_client)->s.key is distinct from public.client_profile_values(draft)->s.key)) then
      raise exception 'Confirm changes to existing client information' using errcode='22023';end if;
  end if;
  if current_client.id is null then
    insert into public.mvp_clients(id,name,phone,acquisition_channel,age,interest,birthday,sector,cut_frequency_days,preferences,preferred_barber_id,marketing_consent,field_states)
      values(p_id,draft.name,draft.phone,draft.acquisition_channel,draft.age,draft.interest,draft.birthday,draft.sector,draft.cut_frequency_days,draft.preferences,draft.preferred_barber_id,draft.marketing_consent,draft.field_states) returning * into draft;
  else
    update public.mvp_clients set name=draft.name,phone=draft.phone,acquisition_channel=draft.acquisition_channel,age=draft.age,interest=draft.interest,
      birthday=draft.birthday,sector=draft.sector,cut_frequency_days=draft.cut_frequency_days,preferences=draft.preferences,preferred_barber_id=draft.preferred_barber_id,
      marketing_consent=draft.marketing_consent,field_states=draft.field_states,updated_at=greatest(clock_timestamp(),current_client.updated_at+interval '1 microsecond')
      where id=p_id returning * into draft;
  end if;
  insert into public.client_profile_requests(id,client_id,actor_id,request,result) values(p_request,p_id,auth.uid(),payload,to_jsonb(draft));
  return to_jsonb(draft);
end $$;

create or replace function public.merge_clients(p_id uuid,p_source uuid,p_target uuid,p_source_updated timestamptz,p_target_updated timestamptz,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.mvp_clients%rowtype;t public.mvp_clients%rowtype;prior public.client_merges%rowtype;r record;combined public.mvp_clients%rowtype;entry record;begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['basic_customer_history']);
  if p_id is null or p_source is null or p_target is null or p_source=p_target or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then raise exception 'Revisa las fichas y el motivo de consolidación.' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-client-merge',0));
  select * into prior from public.client_merges where id=p_id;
  if found then
    if (prior.source_id,prior.target_id,prior.reason) is distinct from (p_source,p_target,btrim(p_reason)) then raise exception 'Merge identity already used' using errcode='40001';end if;
    return (select to_jsonb(c) from public.mvp_clients c where id=p_target);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-client:'||least(p_source,p_target),0));
  perform pg_advisory_xact_lock(hashtextextended('natgold-client:'||greatest(p_source,p_target),0));
  select * into s from public.mvp_clients where id=p_source for update;select * into t from public.mvp_clients where id=p_target for update;
  if s.id is null or t.id is null or s.merged_into is not null or t.merged_into is not null or s.updated_at is distinct from p_source_updated or t.updated_at is distinct from p_target_updated then
    raise exception 'Las fichas cambiaron. Actualiza ambas antes de consolidar.' using errcode='40001';end if;
  if s.phone is not null and t.phone is not null and s.phone<>t.phone then raise exception 'Las fichas tienen teléfonos diferentes. Verifica la identidad antes de consolidar.' using errcode='22023';end if;
  insert into public.client_merges(id,source_id,target_id,reason,source_before,target_before,created_by) values(p_id,p_source,p_target,btrim(p_reason),to_jsonb(s),to_jsonb(t),auth.uid());
  -- Solo se trasladan referencias: los importes, tasas y solicitudes originales de cobro no se reescriben.
  begin
    for r in select distinct n.nspname,c.relname,a.attname from pg_constraint fk join pg_class c on c.oid=fk.conrelid
      join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum=fk.conkey[1]
      where fk.contype='f' and fk.confrelid='public.mvp_clients'::regclass and n.nspname='public' and c.relname not in ('mvp_clients','client_merges') and cardinality(fk.conkey)=1 loop
      execute format('update %I.%I set %I=$1 where %I=$2',r.nspname,r.relname,r.attname,r.attname) using p_target,p_source;
    end loop;
  exception when unique_violation then raise exception 'Hay beneficios o campañas que se superponen. Deben conciliarse antes de consolidar las fichas.' using errcode='22023';end;
  update public.mvp_clients set merged_into=p_target,phone=null,contact_opt_in=null,name=coalesce(name,'Ficha consolidada'),updated_at=clock_timestamp() where id=p_source;
  -- Conservar datos voluntarios y negativas al consolidar una misma persona, por decisión manual.
  combined:=t;
  for entry in select * from jsonb_each(public.client_profile_values(s)) loop
    if public.client_profile_values(t)->entry.key='null'::jsonb and t.field_states->>entry.key<>'declined' then
      if entry.value<>'null'::jsonb then
        combined:=jsonb_populate_record(combined,jsonb_build_object(entry.key,entry.value));
        combined.field_states:=jsonb_set(combined.field_states,array[entry.key],s.field_states->entry.key);
      elsif s.field_states->>entry.key in ('declined','pending_update') then
        combined.field_states:=jsonb_set(combined.field_states,array[entry.key],s.field_states->entry.key);
      end if;
    end if;
  end loop;
  combined.marketing_consent:=case when 'revoked' in (t.marketing_consent,s.marketing_consent) then 'revoked'
    when 'rejected' in (t.marketing_consent,s.marketing_consent) then 'rejected'
    when t.marketing_consent='authorized' and s.marketing_consent='authorized' and combined.phone is not null then 'authorized' else 'not_asked' end;
  update public.mvp_clients set name=coalesce(t.name,s.name),phone=combined.phone,acquisition_channel=combined.acquisition_channel,age=combined.age,interest=combined.interest,
    birthday=combined.birthday,sector=combined.sector,cut_frequency_days=combined.cut_frequency_days,preferences=combined.preferences,preferred_barber_id=combined.preferred_barber_id,
    field_states=combined.field_states,marketing_consent=combined.marketing_consent,updated_at=clock_timestamp() where id=p_target returning * into t;
  return to_jsonb(t);
end $$;

create or replace function public.get_client_profile(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['basic_customer_history','visit_registration']);
  return (select to_jsonb(c) from public.mvp_clients c where id=p_client and merged_into is null);
end $$;
create or replace function public.get_client_preferred_barbers()
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['basic_customer_history','visit_registration']);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) from public.mvp_barbers where active);
end $$;
create or replace function public.client_crm_suggestions_enabled()
returns boolean language plpgsql stable security definer set search_path='' as $$ declare allowed boolean;begin
  if to_regclass('public.commercial_business_modules') is null then return false;end if;
  -- La licencia es del negocio. Recepción recibe solo una sugerencia, nunca los reportes privados del dueño.
  execute $query$select exists(select from public.commercial_business_modules b join public.commercial_modules m on m.code=b.module_code
    where b.business_id=public.commercial_business_id() and m.code='advanced_crm' and m.active and m.implemented and m.development_status='production_ready'
      and 'crm_insights'=any(b.features) and exists(select from public.panel_modules where key='module_advanced_crm' and enabled)
      and (b.access_status='purchased' or b.access_status='trial_active' and b.trial_started_at<=clock_timestamp() and b.trial_ends_at>clock_timestamp()))$query$ into allowed;
  return coalesce(allowed,false);
end $$;
create or replace function public.get_client_enrichment_suggestion(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$ declare c public.mvp_clients%rowtype;candidate_field text;begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['visit_registration','basic_customer_history']);
  if not public.client_crm_suggestions_enabled() then return null;end if;
  select * into c from public.mvp_clients where id=p_client and merged_into is null;
  if not found or c.marketing_consent in ('rejected','revoked') then return null;end if;
  foreach candidate_field in array array['phone','acquisition_channel','cut_frequency_days','preferences'] loop
    if c.field_states->>candidate_field in ('not_asked','pending_update') and not exists(select from public.client_suggestion_dismissals d where d.client_id=c.id and d.field=candidate_field) then
      return jsonb_build_object('field',candidate_field,'message',case candidate_field when 'phone' then 'Si el cliente desea, puedes completar su celular.'
        when 'acquisition_channel' then 'Puedes consultar cómo conoció la barbería.' when 'cut_frequency_days' then 'Puedes registrar cada cuántos días suele cortarse.'
        else 'Puedes actualizar sus preferencias si desea compartirlas.' end);end if;
  end loop;
  return null;
end $$;
create or replace function public.dismiss_client_enrichment_suggestion(p_client uuid,p_field text)
returns void language plpgsql security definer set search_path='' as $$ begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['visit_registration','basic_customer_history']);
  if p_field is null or p_field not in ('phone','acquisition_channel','cut_frequency_days','preferences') or not exists(select from public.mvp_clients where id=p_client and merged_into is null) then raise exception 'Invalid suggestion' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('natgold-client-suggestion:'||p_client,0));
  insert into public.client_suggestion_dismissals(client_id,field,dismissed_by) select p_client,p_field,auth.uid()
    where not exists(select from public.client_suggestion_dismissals where client_id=p_client and field=p_field);
end $$;

create or replace function public.get_client_observed_patterns(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['basic_customer_history','visit_registration']);
  if not exists(select from public.mvp_clients where id=p_client and merged_into is null) then raise exception 'Client not found' using errcode='P0002';end if;
  return (with sales as materialized(select * from public.mvp_sales where client_id=p_client and voided_at is null),
    visits as materialized(select coalesce(order_id,id) as id,min(created_at) as date,sum(amount) as amount,bool_and(time_recorded) as time_recorded from sales group by 1),
    services as(select service_name as name,count(*) as units,sum(amount) as amount from sales where item_kind='service' group by service_name order by units desc,amount desc,service_name limit 5),
    barbers as(select barber_id,max(barber_name) as name,count(*) as units from sales where barber_id is not null and item_kind='service' group by barber_id order by units desc,max(created_at) desc,barber_id limit 1),
    hours as(select extract(hour from(date at time zone 'America/Guayaquil'))::integer as hour,count(*) as visits from visits where time_recorded group by 1 order by visits desc,hour limit 3),
    methods as(select payment_method,count(distinct coalesce(order_id,id)) as visits from sales group by payment_method)
    select jsonb_build_object('visits',count(*),'first_visit',min(date),'last_visit',max(date),'total_spent',coalesce(sum(amount),0),'average_ticket',coalesce(round(avg(amount),2),0),
      'actual_frequency_days',case when count(*)>1 then round(extract(epoch from(max(date)-min(date)))/86400/(count(*)-1),1) end,
      'top_services',(select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) from services s),'most_visited_barber',(select to_jsonb(b) from barbers b),
      'usual_hours',(select coalesce(jsonb_agg(to_jsonb(h)),'[]'::jsonb) from hours h),'payment_methods',(select coalesce(jsonb_agg(to_jsonb(m) order by payment_method),'[]'::jsonb) from methods m),
      'note','Patrones observados en ventas válidas; no son preferencias declaradas. Importes sin propinas. Horarios solo de registros con hora conocida.') from visits);
end $$;

create or replace function public.prepare_client_welcome(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$ declare c public.mvp_clients%rowtype;message text;begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['basic_customer_history','visit_registration']);
  select * into c from public.mvp_clients where id=p_client and merged_into is null;
  if not found or c.marketing_consent<>'authorized' or c.contact_opt_in is not true or c.phone is null then
    raise exception 'An authorized consent and valid phone are required for the welcome' using errcode='42501';end if;
  message:='Hola '||coalesce(c.name,'')||', gracias por visitar NATGOLD Barbershop. ¡Será un gusto atenderte de nuevo!';
  return jsonb_build_object('phone',trim(leading '+' from c.phone),'message',message,'automatic_delivery',false);
end $$;

revoke all on function public.client_profile_values(public.mvp_clients),public.sync_client_profile(),public.audit_client_consent(),public.client_crm_suggestions_enabled(),
  public.save_client_profile(uuid,jsonb,timestamptz,boolean,uuid),public.get_client_profile(uuid),public.get_client_preferred_barbers(),public.get_client_enrichment_suggestion(uuid),
  public.dismiss_client_enrichment_suggestion(uuid,text),public.get_client_observed_patterns(uuid),public.prepare_client_welcome(uuid) from public,anon,authenticated;
grant execute on function public.save_client_profile(uuid,jsonb,timestamptz,boolean,uuid),public.get_client_profile(uuid),public.get_client_preferred_barbers(),public.get_client_enrichment_suggestion(uuid),
  public.dismiss_client_enrichment_suggestion(uuid,text),public.get_client_observed_patterns(uuid),public.prepare_client_welcome(uuid) to authenticated;
insert into public.natgold_schema_versions(version) values('20261220_progressive_clients') on conflict do nothing;
notify pgrst,'reload schema';
commit;
