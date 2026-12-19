import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();let checks=0;const sql=(s,args=[])=>db.query(s,args);const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
const uid=n=>`40000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const check=(a,b,msg)=>{assert.deepEqual(a,b,msg);checks++;};
async function as(n,fn){await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[n?uid(n):'']);await db.exec('set role '+(n?'authenticated':'anon'));return fn();}
async function denied(s,args=[],code='42501'){await assert.rejects(sql(s,args),e=>e.code===code);checks++;}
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
  for(const file of ['panel-operacion-avanzada.sql','panel-pagos-avanzados.sql','panel-clientes-avanzados.sql'])await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  for(const n of [1,2,3,4])await sql('insert into auth.users(id,email) values($1,$2)',[uid(n),`advanced${n}@test.invalid`]);
  await sql('insert into public.campaign_owners values($1)',[uid(1)]);await sql('insert into public.reception_staff values($1)',[uid(2)]);
  await sql("insert into public.panel_members(user_id,role) values($1,'admin')",[uid(4)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50),($2,'Aaron',40)",[uid(10),uid(11)]);
  await sql("insert into public.panel_members(user_id,role,barber_id) values($1,'barber',$2)",[uid(3),uid(10)]);
  const ids={};for(const row of (await sql('select id,pos_key from public.mvp_services where pos_key is not null')).rows)ids[row.pos_key]=row.id;
  const line={service_id:ids['classic-men'],barber_id:uid(10),amount:6,promotion_id:null,choices:{}};
  const checkout=(id,tip=0,allocations=[],lines=[line],client=null,received=20)=>value("select public.complete_sale($1,$5,'cash','unknown',false,$2::jsonb,$3,$6,null,null,null,null,$4::jsonb) as value",[id,JSON.stringify(lines),tip,JSON.stringify(allocations),client,received]);
  const statement=id=>value('select public.get_employee_statement($1) as value',[id]);
  let sale,commission,tipCredit;
  await as(2,async()=>{
    check((await value('select public.get_pos_catalog() as value')).checkout_api,'complete_sale');
    await denied("select public.record_mvp_order($1,null,'cash','unknown',false,$2::jsonb)",[uid(100),JSON.stringify([line])]);
    await denied("select public.record_mvp_checkout($1,null,'cash','unknown',false,$2::jsonb,0)",[uid(100),JSON.stringify([line])]);
    await denied("select public.record_sale($1,null,'cash','unknown',false,$2::jsonb,0,20,null,null,null,null)",[uid(100),JSON.stringify([line])]);
    await denied("select public.record_pos_checkout($1,null,'cash','unknown',false,$2::jsonb,0,20,null,null,null,null)",[uid(100),JSON.stringify([line])]);
    await denied("select public.record_mvp_sale($1,$2,$3,6,'cash','unknown',null,null,false)",[uid(100),ids['classic-men'],uid(10)]);
    await denied("select public.record_mvp_settlement($1,$2,$3::uuid[],null)",[uid(203),uid(10),[]]);
    await assert.rejects(checkout(uid(100),1),e=>e.code==='22023');checks++;
    sale=await checkout(uid(101),1.5,[{barber_id:uid(10),amount:1},{barber_id:uid(11),amount:.5}]);commission=sale.lines[0].id;
    check([sale.amount,sale.tip,sale.cash_change],[6,1.5,12.5]);
    check((await checkout(uid(101),1.5,[{barber_id:uid(11),amount:.5},{barber_id:uid(10),amount:1}])).id,sale.id,'Retry preserves a normalized tip distribution');
    await assert.rejects(checkout(uid(101),1.5,[{barber_id:uid(10),amount:1.5}]),e=>e.code==='40001');checks++;
    await denied('select public.get_employee_statement($1)',[uid(10)]);
    check((await value("select public.cancel_financial_attempt('sale',$1,'Revisar intento') as value",[uid(101)])).state,'confirmed','Resolving an existing sale returns its receipt');
    check((await value("select public.cancel_financial_attempt('sale',$1,'Revisar intento') as value",[uid(102)])).state,'cancelled');
    await denied("select public.cancel_financial_attempt('payment',$1,'No autorizado')",[uid(203)]);
    await denied('select * from public.cancelled_financial_attempts');
    await assert.rejects(checkout(uid(102)),e=>e.code==='40001');checks++;
    for(let n=0;n<55;n++)await value("select public.save_pos_draft($1,null,'draft',$2::jsonb) as value",[uid(300+n),JSON.stringify({client:null,lines:[{id:'line',serviceId:ids['classic-men'],amount:'6',quantity:1,choices:{}}]})]);
    const page=await value("select public.get_saved_sales('draft','',2,25) as value");check([page.total,page.draft_total,page.drafts.length],[55,55,5]);
  });
  await as(1,async()=>{
    const s=await statement(uid(10));check(s.balance,4);tipCredit=s.lines.find(row=>row.source_type==='credit').id;
    const allocations=[{source_type:'commission',source_id:commission,amount:2}];
    const pay=()=>value("select public.record_employee_payment($1,$2,'transfer','REF-1','Pago parcial',$3::jsonb) as value",[uid(200),uid(10),JSON.stringify(allocations)]);
    const p=await pay();check(p.amount,2);check(await pay(),p,'A payment retry does not debit twice');check((await statement(uid(10))).balance,2);
    const resolved=await value("select public.cancel_financial_attempt('payment',$1,'Revisar entrega') as value",[uid(200)]);
    check([resolved.state,resolved.record.id,resolved.record.amount],['confirmed',uid(200),2],'Resolving a confirmed payment preserves the original record');
    check((await value("select public.cancel_financial_attempt('payment',$1,'Revisar entrega') as value",[uid(204)])).state,'cancelled');
    await denied("select public.record_employee_payment($1,$2,'cash',null,null,$3::jsonb)",[uid(204),uid(10),JSON.stringify([{source_type:'commission',source_id:commission,amount:1}])],'40001');
    await denied("select public.record_employee_payment($1,$2,'cash',null,null,$3::jsonb)",[uid(200),uid(10),JSON.stringify(allocations)],'40001');
    await value("select public.record_employee_payment($1,$2,'cash',null,null,$3::jsonb)",[uid(201),uid(10),JSON.stringify([
      {source_type:'commission',source_id:commission,amount:1},{source_type:'credit',source_id:tipCredit,amount:1}])]);
    check((await statement(uid(10))).balance,0);
    await denied("select public.record_employee_payment($1,$2,'cash',null,null,$3::jsonb)",[uid(202),uid(10),JSON.stringify([{source_type:'commission',source_id:commission,amount:1}])],'22023');
    await value("select public.void_mvp_order($1,'Anulación de prueba')",[sale.id]);check((await statement(uid(10))).balance,-4);
    const adjust=(id,source,kind,amount)=>value("select public.resolve_employee_adjustment($1,$2,$3,$4,'cash','DEV-1','Resolución de prueba') as value",[id,source,kind,amount]);
    const a=await adjust(uid(210),commission,'cash_recovery',1);check(await adjust(uid(210),commission,'cash_recovery',1),a);check((await statement(uid(10))).balance,-3);
    await adjust(uid(211),commission,'waiver',2);check((await statement(uid(10))).balance,-1);
    await adjust(uid(212),tipCredit,'cash_recovery',1);check((await statement(uid(10))).balance,0);
    await assert.rejects(adjust(uid(213),commission,'waiver',1),e=>e.code==='22023');checks++;
    await denied('select * from public.employee_payments');
  });
  await as(3,async()=>{check((await statement(uid(10))).balance,0);await denied('select public.get_employee_statement($1)',[uid(11)]);});
  await as(0,()=>denied('select public.get_employee_statement($1)',[uid(10)]));
  await db.exec('reset role');
  await sql("insert into public.mvp_clients(id,name,phone,contact_opt_in) values($1,'Cliente duplicado',null,false),($2,'Cliente definitivo','+593999000001',true)",[uid(600),uid(601)]);
  const source=await value('select to_jsonb(c) as value from public.mvp_clients c where id=$1',[uid(600)]);
  const target=await value('select to_jsonb(c) as value from public.mvp_clients c where id=$1',[uid(601)]);
  await as(2,async()=>{await checkout(uid(602),0,[],[line],source.id);});
  await as(1,async()=>{
    const merge=()=>value('select public.merge_clients($1,$2,$3,$4,$5,$6) as value',[uid(603),source.id,target.id,source.updated_at,target.updated_at,'Duplicado revisado']);
    const merged=await merge();check([merged.phone,merged.contact_opt_in],['+593999000001',false]);check(await merge(),merged,'Consolidation retries preserve the original audit operation');
    check((await sql("select * from public.search_mvp_clients('Cliente duplicado')")).rows.length,0,'Archived clients disappear from selection');
    const history=await value('select public.get_mvp_client_history($1) as value',[target.id]);check(history.visits,1);
    await assert.rejects(checkout(uid(604),0,[],[line],source.id),e=>e.code==='22023');checks++;
    check((await checkout(uid(602),0,[],[line],source.id)).id,uid(602),'A historical retry still resolves after consolidation');
    const daily=await value("select public.get_daily_operation((now() at time zone 'America/Guayaquil')::date) as value");check(daily.paid_to_team,4,'Daily payments include partial advanced deliveries');
  });
  await as(2,()=>denied('select public.merge_clients($1,$2,$3,$4,$5,$6)',[uid(605),source.id,target.id,source.updated_at,target.updated_at,'No permitido']));
  await as(1,async()=>{
    const definition={included:[{key:'wash',label:'Lavado incluido',catalog_id:ids['lavado-capilar']}],groups:[]};
    const save=()=>value('select public.save_combo_definition($1,null,$2::jsonb) as value',[ids['classic-men'],JSON.stringify(definition)]);
    const saved=await save();check(await save(),saved,'Configuration retries preserve the intended composition');
    await denied('select public.save_combo_definition($1,null,$2::jsonb)',[ids['classic-men'],JSON.stringify({included:[],groups:[]})],'40001');
    const old=await value('select public.find_pos_order($1) as value',[sale.id]);check(old.lines[0].combo_details,null,'Old sales do not acquire a new composition');
  });
  await db.exec('reset role');
  await sql("select public.record_pos_checkout($1,null,'cash','unknown',false,$2::jsonb,1,20,null,null,null,null)",[uid(901),JSON.stringify([line])]);
  await as(1,async()=>{check((await checkout(uid(901),1)).id,uid(901),'An uncertain sale from the previous checkout API can be recovered without assigning its old tip');});
  await db.exec('reset role');
  check(await value("select count(*)::int as value from public.employee_credits where order_id=$1",[uid(901)]),0,'Recovery does not invent historical tip recipients');
  await sql("insert into public.mvp_clients(id,name,phone,contact_opt_in) values($1,'Origen con consentimiento','+593999000002',true),($2,'Destino sin consentimiento',null,null)",[uid(610),uid(611)]);
  const source2=await value('select to_jsonb(c) as value from public.mvp_clients c where id=$1',[uid(610)]);const target2=await value('select to_jsonb(c) as value from public.mvp_clients c where id=$1',[uid(611)]);
  await as(1,async()=>{const merged=await value('select public.merge_clients($1,$2,$3,$4,$5,$6) as value',[uid(612),source2.id,target2.id,source2.updated_at,target2.updated_at,'Identidad verificada']);check([merged.phone,merged.contact_opt_in],['+593999000002',null],'Moving a phone preserves constraints without granting marketing consent');});
  await as(2,async()=>{for(let n=0;n<3;n++)await checkout(uid(920+n),0,[],Array.from({length:n===2?15:20},()=>line),null,120);});
  await as(4,async()=>{
    check((await value('select public.get_panel_access() as value')).role,'admin','The operating administrator uses the same advanced account functions');
    const first=await value('select public.get_employee_statement($1,0,25,true) as value',[uid(10)]);
    const second=await value('select public.get_employee_statement($1,1,25,true) as value',[uid(10)]);
    const third=await value('select public.get_employee_statement($1,2,25,true) as value',[uid(10)]);
    const ids=[...first.lines,...second.lines,...third.lines].map(l=>l.id);check(new Set(ids).size,first.total,'Every pending commission is reachable without the old ledger cap');
    const source=third.lines.find(l=>l.balance>0);
    const p=await value("select public.record_employee_payment($1,$2,'cash',null,'Pago desde pagina posterior',$3::jsonb) as value",[uid(923),uid(10),JSON.stringify([{source_type:source.source_type,source_id:source.id,amount:.01}])]);
    check(p.amount,.01,'The administrator can pay a source reached on a later page');check((await statement(uid(10))).balance,first.balance-.01);
    await denied("select public.record_mvp_settlement($1,$2,$3::uuid[],null)",[uid(924),uid(10),[source.id]]);
  });
  await db.exec('reset role');
  const before=await value("select jsonb_build_object('sales',(select jsonb_agg(to_jsonb(s) order by id) from public.mvp_sales s),'payments',(select jsonb_agg(to_jsonb(p) order by id) from public.employee_payments p),'credits',(select jsonb_agg(to_jsonb(c) order by id) from public.employee_credits c)) as value");
  for(const file of ['panel-operacion-avanzada.sql','panel-pagos-avanzados.sql','panel-clientes-avanzados.sql'])await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  check(await value("select jsonb_build_object('sales',(select jsonb_agg(to_jsonb(s) order by id) from public.mvp_sales s),'payments',(select jsonb_agg(to_jsonb(p) order by id) from public.employee_payments p),'credits',(select jsonb_agg(to_jsonb(c) order by id) from public.employee_credits c)) as value"),before,'Reapplying the advanced migrations preserves all financial snapshots');
  check(await value("select has_function_privilege('authenticated','public.record_sale(uuid,uuid,text,text,boolean,jsonb,numeric,numeric,text,text,uuid,integer)','EXECUTE') as value"),false,'Reapplying the base never reopens the intermediate writer after payments are enabled');
  console.log(`Advanced operations: ${checks} checks passed.`);
}catch(e){console.error('Advanced operations failed:',e.message,e.code??'',e.where??'',e.detail??'');process.exitCode=1;}finally{await db.close();}
