import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();let checks=0;
const sql=(s,args=[])=>db.query(s,args);const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
const uid=n=>`50000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
async function as(n,fn){await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[n?uid(n):'']);await db.exec('set role '+(n?'authenticated':'anon'));return fn();}
async function denied(fn,code){await assert.rejects(fn,e=>!code||e.code===code);checks++;}
try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  for(const file of ['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql','panel-operaciones.sql','panel-configuracion.sql','panel-fidelidad.sql',
    'panel-campanas.sql','panel-reportes.sql','panel-basico.sql','panel-oro-canales.sql','panel-equipo.sql','panel-administracion.sql','panel-ventas.sql','panel-caja-rapida.sql',
    'panel-operacion-avanzada.sql','panel-pagos-avanzados.sql','panel-clientes-avanzados.sql'])await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  for(const n of [1,2,3])await sql('insert into auth.users(id,email) values($1,$2)',[uid(n),`combo${n}@test.invalid`]);
  await sql("insert into public.panel_members(user_id,role) values($1,'admin')",[uid(1)]);await sql('insert into public.reception_staff values($1)',[uid(2)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50)",[uid(10)]);
  await sql("insert into public.panel_members(user_id,role,barber_id) values($1,'barber',$2)",[uid(3),uid(10)]);
  const ids={};for(const row of (await sql('select id,pos_key from public.mvp_services')).rows)ids[row.pos_key]=row.id;
  const line=(key,amount,choices={},extra=false)=>({service_id:ids[key],barber_id:uid(10),amount,promotion_id:null,choices,as_extra:extra});
  const sale=(id,lines)=>value("select public.complete_sale($1,null,'cash','unknown',false,$2::jsonb,0,100,null,null) as value",[uid(id),JSON.stringify(lines)]);
  let historical;await as(2,async()=>{historical=await sale(100,[line('corte-premium',8,{drink:'coffee',finish:'beard'})]);});
  await db.exec('reset role');await sql('insert into public.mvp_barber_prices(barber_id,service_id,price) values($1,$2,77)',[uid(10),ids['corte-premium']]);
  const migration=await readFile(new URL('../panel-pos-combos.sql',import.meta.url),'utf8');await db.exec(migration);
  for(const row of (await sql('select id,pos_key from public.mvp_services')).rows)ids[row.pos_key]=row.id;
  await as(2,async()=>{
    const catalog=await value('select public.get_pos_catalog() as value');const combos=catalog.services.filter(s=>s.combo_tier).sort((a,b)=>a.combo_tier-b.combo_tier);
    check(combos.map(s=>[s.pos_key,s.price,s.price_mode,s.active]),[['corte-plus',5,'fixed',true],['corte-premium',8,'fixed',true],['corte-vip',15,'fixed',true]]);
    check((await sale(100,[line('corte-premium',8,{drink:'coffee',finish:'beard'})])).lines[0].combo_details,historical.lines[0].combo_details,'A pre-upgrade confirmation keeps its original snapshot');
    await denied(()=>sale(101,[line('corte-plus',5,{drink:'water'})]),'22023');
    await denied(()=>sale(102,[line('corte-plus',6,{cut:'classic',drink:'water'})]),'22023');
    const plus=await sale(103,[line('corte-plus',5,{cut:'scissors',drink:'tea'})]);check([plus.amount,plus.commission_amount],[5,null],'Reception records the combo without exposing commissions');
    check(plus.lines[0].combo_details.choices.cut,'scissors');check(plus.lines[0].combo_details.included.some(part=>part.group_label==='Tipo de corte'&&part.catalog_id===ids['corte-tijera']),true);
    const premium=await sale(104,[line('corte-premium',8,{cut:'fade',drink:'coffee',finish:'beard'})]);check([premium.amount,premium.subtotal,premium.discount],[8,8,0],'A barber override never changes a closed combo or invents a discount');
    await denied(()=>sale(105,[line('corte-premium',8,{cut:'fade',drink:'coffee',finish:'beard'}),line('fade',5)]),'22023');
    const extra=await sale(106,[line('corte-premium',8,{cut:'fade',drink:'coffee',finish:'beard'}),line('fade',5,{},true)]);check(extra.amount,13);
    await denied(()=>sale(107,[line('corte-vip',15,{cut:'mullet',drink:'water',facial:'facial'})]),'22023');
    const vip=await sale(108,[line('corte-vip',15,{cut:'mullet',drink:'water',facial:'facial',massage:'massage'})]);check(vip.amount,15);
    check(vip.lines[0].combo_details.included.some(part=>part.catalog_id===ids['agua-mineral']),true);
    await denied(()=>sql('select public.record_mvp_order($1,null,\'cash\',\'unknown\',false,$2::jsonb)',[uid(109),JSON.stringify([line('corte-plus',5,{})])]),'42501');
  });
  await as(1,async()=>{
    await denied(()=>sale(110,[line('corte-plus',0,{cut:'classic',drink:'water'})]),'22023');
    await denied(()=>sql('select combo_definition from public.mvp_services where id=$1',[ids['corte-plus']]),'42501');
    check((await value('select public.find_pos_order($1) as value',[uid(104)])).commission_amount,4,'The actual commission is computed from the combo price');
  });
  await as(3,()=>denied(()=>sale(111,[line('corte-plus',5,{cut:'classic',drink:'water'})]),'42501'));
  await as(0,()=>denied(()=>value('select public.get_pos_catalog() as value'),'42501'));
  await db.exec('reset role');check(await value('select count(*)::int as value from public.mvp_orders'),5,'Rejected checkouts leave no orphan orders');const before=await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s');
  const definition=await value('select combo_definition as value from public.mvp_services where id=$1',[ids['corte-plus']]);
  await as(1,async()=>{const updated={...definition,included:[...definition.included,{key:'custom_note',label:'Complemento configurado'}]};
    check((await value('select public.save_combo_definition($1,$2::jsonb,$3::jsonb) as value',[ids['corte-plus'],JSON.stringify(definition),JSON.stringify(updated)])).combo_definition,updated,'The editor can save a closed combo containing a scissors technique with its own standalone inclusions');
    await value('select public.save_combo_definition($1,$2::jsonb,$3::jsonb) as value',[ids['corte-plus'],JSON.stringify(updated),JSON.stringify(definition)]);
  });
  await as(1,()=>denied(()=>value('select public.save_combo_definition($1,$2::jsonb,$3::jsonb) as value',[ids['corte-plus'],JSON.stringify(definition),JSON.stringify({...definition,groups:definition.groups.filter(g=>g.key!=='cut')})]),'22023'));
  await db.exec('reset role');await sql("update public.mvp_services set price=6 where pos_key='corte-plus'");await db.exec(migration);
  check(Number(await value("select price as value from public.mvp_services where pos_key='corte-plus'")),6,'Reapplying the migration preserves later catalog changes');
  check(await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s'),before,'History is never rewritten');
  check(await value("select has_function_privilege('authenticated','public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)','EXECUTE') as value"),false);
  console.log(`POS combos: ${checks} checks passed.`);
}catch(e){console.error('POS combos failed:',e.stack??e.message,e.code??'',e.where??'');process.exitCode=1;}finally{await db.close();}
