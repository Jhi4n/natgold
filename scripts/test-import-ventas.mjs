import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// SQL Editor import, tested only in a disposable local PostgreSQL database.
// Optional argument: path to a previous panel-ventas.sql to verify its upgrade.
// Second argument: optional previous import script to verify catalogue upgrades.
const db=new PGlite(); let checks=0;
const query=(text,args=[])=>db.query(text,args);
const value=async(text,args)=>(await query(text,args)).rows[0]?.value;
const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const batch='natgold-excel-2026-12-10';
const script=await readFile(new URL('../importar-ventas-2026-12-10.sql',import.meta.url),'utf8');
const developer='10000000-0000-4000-8000-000000000001';
try {
  await db.exec(`create role anon;create role authenticated;create schema auth;
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  const files=['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql','panel-operaciones.sql',
    'panel-configuracion.sql','panel-fidelidad.sql','panel-campanas.sql','panel-reportes.sql','panel-basico.sql',
    'panel-oro-canales.sql','panel-equipo.sql','panel-administracion.sql'];
  for(const file of files)await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  const salesSql=await readFile(process.argv[2]??new URL('../panel-ventas.sql',import.meta.url),'utf8');
  await db.exec(salesSql.replace(/^\uFEFF/,''));
  await query('insert into auth.users(id,email) values($1,\'developer@test.invalid\')',[developer]);
  await query('insert into public.campaign_owners values($1)',[developer]);
  await query("select set_config('request.jwt.claim.sub',$1,false)",[developer]);
  // Existing data must be reused or preserved, including differing live tariffs.
  await query("insert into public.mvp_clients(id,name,phone,contact_opt_in) values('10000000-0000-4000-8000-000000000002','DAIVER','+593962607556',false)");
  await query("insert into public.mvp_clients(id,name,phone) values('10000000-0000-4000-8000-000000000003','Otra persona','+593981086589')");
  await query("insert into public.mvp_barbers(id,name,commission_percent) values('10000000-0000-4000-8000-000000000004','Darling',60)");
  await query("insert into public.mvp_services(id,slug,name,duration_minutes,price) values(100,'corte-plus','Corte Plus',45,99)");
  if(process.argv[3])await db.exec((await readFile(process.argv[3],'utf8')).replace(/^\uFEFF/,''));

  await db.exec(script);
  const totals=await value(`with lines as(select s.* from public.mvp_sales s join public.mvp_orders o on o.id=s.order_id where o.request->>'import_batch'=$1),
    orders as(select * from public.mvp_orders where request->>'import_batch'=$1)
    select jsonb_build_object('visits',(select count(*) from orders),'lines',count(*),'revenue',sum(amount),'commissions',sum(commission_amount),
      'balance',sum(amount-commission_amount),'tips',(select sum(tip) from orders),'missing_tips',(select count(*) from orders where tip is null),
      'service_revenue',sum(amount) filter(where item_kind='service'),'products',sum(amount) filter(where item_kind='product'),
      'service_commissions',sum(commission_amount) filter(where item_kind='service'),'product_commissions',sum(commission_amount) filter(where item_kind='product'),
      'cash',sum(amount) filter(where payment_method='cash'),'transfer',sum(amount) filter(where payment_method='transfer')) as value from lines`,[batch]);
  check(totals,{visits:15,lines:18,revenue:120,commissions:58.8,balance:61.2,tips:1,missing_tips:5,service_revenue:117,products:3,
    service_commissions:58.5,product_commissions:.3,cash:104,transfer:16},'Actual individual Excel rows reconcile exactly');
  const report=await value("select public.get_sales_dashboard('2026-12-10','2026-12-10') as value");
  check(report.current.visits,15);check(report.current.revenue,120);check(report.current.average_ticket,8);
  check(report.current.untimed_visits,15);check(report.current.series,[],'Date-only imports never appear as midnight sales');
  check(report.register.orders.every(o=>o.time_recorded===false),true);
  check(report.current.by_barber.map(b=>[b.name,b.visits,b.revenue,b.commissions]),[['DARLING',10,73,36.5],['AARON',3,31,14.3],['IKER',2,16,8]]);
  check(report.current.by_service.map(s=>[s.name,s.quantity,s.revenue]).sort(),[
    ['Cejas',2,2],['Corte Plus',6,41],['Corte Premium',9,74],['Producto sin especificar (Excel)',1,3]].sort());
  const day=await value("select public.get_daily_operation('2026-12-10') as value");
  check([day.revenue,day.commissions,day.services,day.visits],[120,58.8,17,15]);
  check(day.recent_orders.every(o=>o.time_recorded===false),true);
  const shared=await query("select id,name,phone from public.mvp_clients where name in ('CESAR GONZALES','JOHAN GONZALES') order by name");
  check(shared.rows.length,2);check(shared.rows.every(c=>c.phone===null),true,'A shared phone does not merge people or assign ownership by guess');
  check(await value("select phone as value from public.mvp_clients where name='Otra persona'"),'+593981086589');
  check(await value("select phone as value from public.mvp_clients where name='MIGUEL'"),null,'A different existing phone owner is preserved');
  check(await value("select count(*)::integer as value from public.mvp_clients where name='DAIVER'"),1);
  check(await value("select contact_opt_in as value from public.mvp_clients where name='DAIVER'"),false,'Import does not create contact consent');
  check(Number(await value('select price as value from public.mvp_services where id=100')),99);
  check(Number(await value("select commission_percent as value from public.mvp_barbers where name='Darling'")),60,'Current commission configuration is not rewritten');
  check(await value("select count(*)::integer as value from public.mvp_services where slug in ('corte-premium','cejas') and active and price is null"),2,'Imported services are available with variable pricing');
  check(await value("select count(*)::integer as value from public.mvp_services where slug='producto-excel-sin-detalle' and not active and price is null"),1,'An unidentified product is not offered for new sales');
  check(await value("select count(*)::integer as value from public.mvp_sales where gold_eligible"),0);
  check(await value("select request->'source_row'->>'contacto' as value from public.mvp_orders where request->'source_row'->>'cliente'='JOHAN GONZALES'"),'0967645898');
  const client=await value("select id::text as value from public.mvp_clients where name='JOHAN GONZALES'");
  const history=await value('select public.get_mvp_client_history($1) as value',[client]);
  check(history.last_visit_time_recorded,false);check(history.services.every(s=>s.time_recorded===false),true);
  const token='a'.repeat(64);
  await query('insert into public.mvp_loyalty_cards(client_id,token_hash) values($1,sha256(convert_to($2,\'UTF8\')))',[client,token]);
  await query("select public.save_panel_module('advanced_loyalty',true)");
  const card=await value('select public.get_mvp_loyalty_card($1) as value',[token]);
  check(card.visits.every(v=>v.time_recorded===false),true,'Customer cards also preserve unknown visit times');
  const basic=await value("select public.get_basic_visits('2026-12-10','2026-12-10') as value");
  check(basic.entries.every(v=>v.time_recorded===false),true);
  const before=await value("select jsonb_build_object('orders',(select count(*) from public.mvp_orders),'lines',(select count(*) from public.mvp_sales),'clients',(select count(*) from public.mvp_clients)) as value");
  await db.exec(script);
  check(await value("select jsonb_build_object('orders',(select count(*) from public.mvp_orders),'lines',(select count(*) from public.mvp_sales),'clients',(select count(*) from public.mvp_clients)) as value"),before,'Re-executing does not duplicate or overwrite the import');
  // A second run also upgrades the inactive, unpriced catalogue from v1.
  await query("update public.mvp_services set active=false where slug in ('corte-premium','cejas')");
  await db.exec(script);
  check(await value("select count(*)::integer as value from public.mvp_services where slug in ('corte-premium','cejas') and active and price is null"),2);
  check(await value("select jsonb_build_object('orders',(select count(*) from public.mvp_orders),'lines',(select count(*) from public.mvp_sales),'clients',(select count(*) from public.mvp_clients)) as value"),before,'Catalogue activation does not duplicate previous records');
  const premium=await value("select id as value from public.mvp_services where slug='corte-premium'");
  for(const [i,amount] of [8,10].entries()) {
    const checkout=await value(`select public.record_mvp_checkout($1,null,'cash','unknown',false,
      jsonb_build_array(jsonb_build_object('service_id',$2::integer,'barber_id',$3::text,'amount',$4::numeric)),0) as value`,
      [`10000000-0000-4000-8000-00000000001${i}`,premium,'10000000-0000-4000-8000-000000000004',amount]);
    check(checkout.amount,amount,'Administrator records the actual price on every variable-price checkout');
    check(checkout.lines[0].commission_amount,amount*.6,'Commission uses the amount charged and current barber percentage');
  }
  check(await value("select price as value from public.mvp_services where id=$1",[premium]),null,'Individual checkouts never turn their amount into a fixed catalogue price');
  check(await value("select sum(s.amount)::numeric as value from public.mvp_sales s join public.mvp_orders o on o.id=s.order_id where o.request->>'import_batch'=$1",[batch]),'120.00','Original Excel amounts remain unchanged');
  // An annulled import stays annulled on replay.
  const firstOrder=await value("select id::text as value from public.mvp_orders where request->>'import_batch'=$1 and request->'source_row'->>'fila'='1'",[batch]);
  await query('select public.void_mvp_order($1,\'Revisión del registro histórico\')',[firstOrder]);
  await db.exec(script);
  check(await value('select bool_and(voided_at is not null) as value from public.mvp_sales where order_id=$1',[firstOrder]),true);
  // A different source cannot silently change the already imported records.
  await assert.rejects(db.exec(script.replace("(1,'DARLING','DAIVER'","(1,'DARLING','OTRO NOMBRE'")),/ya existe con otros datos/);checks++;
  await db.exec('rollback');
  check(await value("select count(*)::integer as value from public.mvp_orders where request->>'import_batch'=$1",[batch]),15);
  await db.exec('set role anon');
  await assert.rejects(query('select request from public.mvp_orders'),e=>e.code==='42501');checks++;
  await assert.rejects(query('select * from public.basic_visit_records'),e=>e.code==='42501');checks++;
  console.log(`Importación Excel: ${checks} checks passed${process.argv[2]?' (previous migration upgrade)':''}.`);
}catch(error){console.error('Import test failed:',error.message,error.code??'',error.where??'',error.query?.slice(0,350)??'');process.exitCode=1;}
finally{await db.close();}
