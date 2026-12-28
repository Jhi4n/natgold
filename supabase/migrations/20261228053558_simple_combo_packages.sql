-- Aplicar AL FINAL, después de panel-pos-combos.sql y las actualizaciones ya instaladas.
-- Copia para SQL Editor de la migración generada con Supabase CLI.
-- Paquetes de un clic: no cambia precios, comisiones, elecciones antiguas ni ventas.
begin;
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261219_pos_combos') then
    raise exception 'Instala panel-pos-combos.sql antes de habilitar los paquetes simples.';end if;
end $$;

-- Un grupo sin selección describe una inclusión alternativa, no una elección inventada.
-- catalog_ids indica cobertura para evitar cobros duplicados, no consumo de cada opción.
create or replace function public.pos_package_component(p_group jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('key',p_group->>'key','group_key',p_group->>'key',
    'label',case when p_group->>'key'='cut' then 'Corte incluido'
      when jsonb_array_length(p_group->'options')=1 then p_group->'options'->0->>'label'
      else (p_group->>'label')||' ('||(select string_agg(value->>'label',' o ' order by ordinality) from jsonb_array_elements(p_group->'options') with ordinality)||')' end,
    'catalog_ids',coalesce((select jsonb_agg(distinct (value->>'catalog_id')::integer order by (value->>'catalog_id')::integer) from jsonb_array_elements(p_group->'options') where value->>'catalog_id' is not null),'[]'::jsonb))
$$;
revoke all on function public.pos_package_component(jsonb) from public,anon,authenticated;

create or replace function public.pos_combo_snapshot(p_service integer,p_choices jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare definition jsonb;g jsonb;option jsonb;included jsonb;choices jsonb:=coalesce(p_choices,'{}'::jsonb);package boolean;begin
  if jsonb_typeof(choices)<>'object' then raise exception 'Invalid combo choices' using errcode='22023';end if;
  select combo_definition,combo_tier is not null and combo_definition->>'selection_mode'='package' into definition,package from public.mvp_services where id=p_service;
  if definition is null then
    if choices<>'{}'::jsonb then raise exception 'This item has no choices' using errcode='22023';end if;return null;end if;
  if exists(select from jsonb_object_keys(choices) k where not exists(select from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) gr where gr->>'key'=k)) then
    raise exception 'Unknown combo choice' using errcode='22023';end if;
  included:=coalesce(definition->'included','[]'::jsonb);
  for g in select * from jsonb_array_elements(coalesce(definition->'groups','[]'::jsonb)) loop
    if choices?(g->>'key') then
      select o into option from jsonb_array_elements(g->'options') o where o->>'key'=choices->>(g->>'key');
      if option is null then raise exception 'Unknown combo choice' using errcode='22023';end if;
      -- Conservar elecciones explícitas de borradores/clientes de la versión anterior.
      included:=included||jsonb_build_array(option||jsonb_build_object('group_label',g->>'label','group_key',g->>'key'));
    elsif coalesce(package,false) then included:=included||jsonb_build_array(public.pos_package_component(g));
    else raise exception 'Complete combo choices' using errcode='22023';end if;
  end loop;
  return jsonb_build_object('included',included,'choices',choices,'selection_mode',case when package then 'package' else 'required' end);
end $$;
revoke all on function public.pos_combo_snapshot(integer,jsonb) from public,anon,authenticated;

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
      where (part->>'catalog_id')::integer=(line.value->>'service_id')::integer
        or coalesce(part->'catalog_ids','[]'::jsonb) @> jsonb_build_array((line.value->>'service_id')::integer)) then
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
do $$ begin
  if not exists(select from public.natgold_schema_versions where version='20261228_simple_combos') then
    update public.mvp_services set combo_definition=jsonb_set(combo_definition,'{selection_mode}','"package"'::jsonb)
      where combo_tier in (1,2,3);
  end if;
end $$;
revoke all on function public.record_pos_checkout(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer) from public,anon,authenticated;
insert into public.natgold_schema_versions(version) values('20261228_simple_combos') on conflict do nothing;
notify pgrst,'reload schema';
commit;
