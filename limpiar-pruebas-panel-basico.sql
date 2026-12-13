-- Ejecutar manualmente en Supabase SQL Editor, DESPUÉS de las pruebas.
-- Antes de empezar las pruebas, ejecuta SELECT now(); y guarda el resultado.
-- Sustituye NULL abajo por ese resultado entre comillas, por ejemplo:
-- fecha_inicio timestamptz := '2026-12-13 14:30:00-05';
-- Borra SOLO visitas básicas de la cuenta indicada desde esa fecha.
-- Conserva cuentas, permisos, configuración, ventas avanzadas y datos anteriores.
begin;

do $limpieza$
declare
  usuario uuid := '8a355455-2a82-46cf-88ae-0b81ab55c98a';
  fecha_inicio timestamptz := null;
  visitas_borradas integer;
  clientes_borrados integer;
begin
  if fecha_inicio is null or not isfinite(fecha_inicio) or fecha_inicio > now() then
    raise exception 'Configura fecha_inicio con la fecha y hora guardada ANTES de las pruebas.';
  end if;
  if not exists(select from auth.users where id=usuario) then
    raise exception 'La cuenta indicada no existe en Authentication.';
  end if;

  create temporary table natgold_pruebas_ordenes on commit drop as
    select id from public.mvp_orders
    where basic_visit and registered_by=usuario and created_at>=fecha_inicio;
  create temporary table natgold_pruebas_ventas on commit drop as
    select s.id,s.client_id from public.mvp_sales s
    join natgold_pruebas_ordenes o on o.id=s.order_id;

  -- No modificar campañas históricas ni liquidaciones comerciales.
  if exists(select from public.gold_campaign_entries e
    join natgold_pruebas_ventas v on v.id=e.sale_id
    join public.gold_campaign_archive a on a.cycle_id=e.cycle_id)
    or exists(select from public.gold_campaign_archive a
      join natgold_pruebas_ventas v on v.id=a.winner_sale_id) then
    raise exception 'Hay participaciones de estas pruebas en una campaña archivada. Revisa ese ciclo antes de limpiarlo.';
  end if;
  if exists(select from public.mvp_settlement_lines l
    join natgold_pruebas_ventas v on v.id=l.sale_id) then
    raise exception 'Una visita está vinculada a una liquidación. La limpieza se cancela.';
  end if;
  if exists(select from public.gold_campaign c
    join public.gold_campaign_entries e on e.cycle_id=c.cycle_id
    join natgold_pruebas_ventas v on v.id=e.sale_id
    where c.ended_at is not null and not exists(
      select from natgold_pruebas_ventas ganador where ganador.id=c.winner_sale_id)) then
    raise exception 'La campaña finalizada mezcla estas pruebas con otro cierre o ganador. Revisa ese ciclo antes de limpiarlo.';
  end if;

  -- Si el premio se entregó a un ganador de prueba, reabrir esa misma campaña.
  -- Se conservan su aprobación, meta, premio y condiciones.
  update public.gold_campaign set
    winner_sale_id=null,rewarded_at=null,rewarded_by=null,
    ended_at=null,ended_by=null,closing_count=null,revision=revision+1
    where winner_sale_id in(select id from natgold_pruebas_ventas);

  delete from public.gold_campaign_entries
    where sale_id in(select id from natgold_pruebas_ventas);
  delete from public.panel_visit_corrections
    where order_id in(select id from natgold_pruebas_ordenes);
  delete from public.mvp_sales
    where id in(select id from natgold_pruebas_ventas);
  delete from public.mvp_orders
    where id in(select id from natgold_pruebas_ordenes);
  get diagnostics visitas_borradas = row_count;

  -- Eliminar únicamente fichas nuevas utilizadas en estas pruebas que ya no
  -- tengan visitas, participaciones, tarjetas ni beneficios asociados.
  delete from public.mvp_clients c
    where c.id in(select client_id from natgold_pruebas_ventas)
      and c.created_at>=fecha_inicio
      and not exists(select from public.mvp_sales s where s.client_id=c.id)
      and not exists(select from public.gold_campaign_entries e where e.client_id=c.id)
      and not exists(select from public.mvp_loyalty_rewards r where r.client_id=c.id)
      and not exists(select from public.mvp_loyalty_cards t where t.client_id=c.id)
      and not exists(select from public.mvp_loyalty_codes a where a.client_id=c.id);
  get diagnostics clientes_borrados = row_count;

  create temporary table natgold_pruebas_resultado on commit drop as
    select visitas_borradas as visitas_eliminadas,clientes_borrados as clientes_eliminados;
end;
$limpieza$;

select * from natgold_pruebas_resultado;
commit;
