-- Aplicar después de panel-operacion-avanzada.sql. Consolidación administrativa auditable.
begin;
alter table public.mvp_clients add column if not exists merged_into uuid references public.mvp_clients(id);
create index if not exists mvp_clients_current_idx on public.mvp_clients(created_at desc,id) where merged_into is null;
create table if not exists public.client_merges(id uuid primary key,source_id uuid not null references public.mvp_clients(id),target_id uuid not null references public.mvp_clients(id),
  reason text not null,source_before jsonb not null,target_before jsonb not null,created_at timestamptz not null default now(),created_by uuid references auth.users(id));
alter table public.client_merges enable row level security;
revoke all on public.client_merges from public,anon,authenticated;

create or replace function public.require_current_client_reference()
returns trigger language plpgsql security definer set search_path='' as $$
declare client uuid;begin
  client:=(to_jsonb(new)->>tg_argv[0])::uuid;
  if client is not null then
    perform pg_advisory_xact_lock(hashtextextended('natgold-client:'||client,0));
    if exists(select from public.mvp_clients where id=client and merged_into is not null) then
      raise exception 'La ficha se consolidó en otro cliente. Busca y selecciona la ficha vigente.' using errcode='22023';end if;
  end if;
  return new;
end $$;
-- Instala la misma guarda para ventas, fidelidad y campañas; nombres procedentes
-- exclusivamente del catálogo PostgreSQL, nunca del texto enviado por el cliente.
do $$ declare r record;begin
  for r in select distinct n.nspname,t.relname,a.attname from pg_constraint c join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace join pg_attribute a on a.attrelid=t.oid and a.attnum=c.conkey[1]
    where c.contype='f' and c.confrelid='public.mvp_clients'::regclass and n.nspname='public' and t.relname not in ('mvp_clients','client_merges') and cardinality(c.conkey)=1 loop
    execute format('drop trigger if exists natgold_current_client on %I.%I',r.nspname,r.relname);
    execute format('create trigger natgold_current_client before insert or update on %I.%I for each row execute function public.require_current_client_reference(%L)',r.nspname,r.relname,r.attname);
  end loop;
end $$;
revoke all on function public.require_current_client_reference() from public,anon,authenticated;
create or replace function public.prevent_merged_client_edit()
returns trigger language plpgsql security definer set search_path='' as $$ begin
  if old.merged_into is not null then raise exception 'La ficha está consolidada. Edita la ficha vigente.' using errcode='22023';end if;
  return new;
end $$;
drop trigger if exists natgold_archived_client on public.mvp_clients;
create trigger natgold_archived_client before update on public.mvp_clients for each row execute function public.prevent_merged_client_edit();
revoke all on function public.prevent_merged_client_edit() from public,anon,authenticated;

create or replace function public.search_mvp_clients(p_query text default '',p_limit integer default 30)
returns setof public.mvp_clients language plpgsql stable security definer set search_path='' as $$
declare search text:=lower(btrim(coalesce(p_query,'')));clean_phone text:=public.mvp_phone(p_query);begin
  perform public.require_mvp_staff();perform public.require_panel_module(array['advanced_sales','basic_customer_history','staff_checkout']);
  return query select c.* from public.mvp_clients c where c.merged_into is null and (search='' or strpos(lower(c.name),search)>0
    or (clean_phone~'^\+?[0-9]{1,15}$' and strpos(c.phone,trim(leading '+' from clean_phone))>0)
    or (clean_phone~'^0[0-9]{1,9}$' and c.phone like '+593'||substr(clean_phone,2)||'%'))
    order by c.created_at desc,c.id limit least(greatest(coalesce(p_limit,30),1),100);
end $$;

create or replace function public.merge_clients(p_id uuid,p_source uuid,p_target uuid,p_source_updated timestamptz,p_target_updated timestamptz,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.mvp_clients%rowtype;t public.mvp_clients%rowtype;prior public.client_merges%rowtype;r record;begin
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
  update public.mvp_clients set phone=coalesce(t.phone,s.phone),name=coalesce(t.name,s.name),
    contact_opt_in=case when t.contact_opt_in=false or s.contact_opt_in=false then false when t.contact_opt_in=true and s.contact_opt_in=true then true else null end,
    updated_at=clock_timestamp() where id=p_target returning * into t;
  return to_jsonb(t);
end $$;

create or replace function public.get_mvp_client_metrics()
returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  perform public.require_mvp_owner();perform public.require_panel_module(array['basic_customer_history']);
  return (with returning_clients as(select client_id from public.mvp_sales where voided_at is null and client_id is not null group by client_id having count(distinct coalesce(order_id,id))>1)
    select jsonb_build_object('registered',count(*),'new_this_month',count(*) filter(where c.created_at>=date_trunc('month',now() at time zone 'America/Guayaquil') at time zone 'America/Guayaquil'),
    'web_clients',count(*) filter(where c.acquisition_channel='web'),'returning',count(r.client_id))
    from public.mvp_clients c left join returning_clients r on r.client_id=c.id where c.merged_into is null);
end $$;
revoke all on function public.merge_clients(uuid,uuid,uuid,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.merge_clients(uuid,uuid,uuid,timestamptz,timestamptz,text) to authenticated;
insert into public.natgold_schema_versions(version) values('20261219_clients') on conflict do nothing;
notify pgrst,'reload schema';
commit;
