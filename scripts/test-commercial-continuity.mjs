import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
let fixture;let checks=0;
const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const reject=async(fn,code)=>{await assert.rejects(fn,e=>!code||e.code===code);checks++;};
try{
  fixture=await commercialFixture();let {db,sql,value,as,configure}=fixture;
  await configure('advanced_crm',{commercial_visible:true,activation_price:30,default_limits:{reports:5,automations:1,messages:0}},300);
  await configure('advanced_commissions',{commercial_visible:true,activation_price:40},301);
  await configure('inventory',{development_status:'demo_ready',commercial_visible:true,activation_price:20},302);
  await reject(()=>configure('advanced_crm',{implemented:true},303),'22023');
  await reject(()=>configure('advanced_crm',{offered_features:['commercial_reports']},304),'22023');
  await reject(()=>configure('advanced_crm',{default_limits:{messages:-1}},305),'22023');
  let staleQuote;await as(2,async()=>{
    const center=await value('select public.get_commercial_center() as value');
    check(center.modules.find(m=>m.code==='inventory').trial_available,false,'A static demo is not an operational trial');
    check(center.modules.some(m=>m.code==='whatsapp_marketing'),false,'Unprepared integrations remain hidden');
    await reject(()=>value("select public.get_commercial_trial_quote('inventory') as value"),'42501');
    await reject(()=>value("select public.queue_commercial_demo('inventory',$1) as value",[uid(306)]),'22023');
    await reject(()=>sql("insert into public.module_usage_events(business_id,module_code,user_id,event_type,operation_id) select id,'advanced_crm',$1,'report_generated',$2 from public.commercial_businesses",[uid(2),uid(307)]),'42501');
    staleQuote=await value("select public.get_commercial_trial_quote('advanced_crm') as value");
  });
  await configure('advanced_crm',{activation_price:35},308);
  await as(2,()=>reject(()=>value('select public.start_commercial_trial($1,$2) as value',[staleQuote.id,uid(309)]),'40001'));
  await as(2,async()=>{for(const code of ['advanced_crm','advanced_commissions']){
    const q=await value('select public.get_commercial_trial_quote($1) as value',[code]);
    await value('select public.start_commercial_trial($1,$2) as value',[q.id,uid(code==='advanced_crm'?310:311)]);
  }});
  await db.exec('reset role');
  const business=await value('select id as value from public.commercial_businesses');
  const service=await value("select id as value from public.mvp_services where pos_key='classic-men'");
  await sql("insert into public.mvp_clients(id,name) values($1,'Cliente recurrente'),($2,'Cliente sin visitas')",[uid(20),uid(21)]);
  await sql("update public.mvp_loyalty_reward_settings set enabled=true,paid_services=1,reward_label='Beneficio original',started_at=now()-interval '1 day'");
  const from=await value("select ((now() at time zone 'America/Guayaquil')::date-6)::text as value");
  const to=await value("select (now() at time zone 'America/Guayaquil')::date::text as value");
  await as(2,async()=>{
    for(const n of [320,321])await value("select public.complete_sale($1,$2,'cash','unknown',false,$3::jsonb,0,10,null,null) as value",[uid(n),uid(20),JSON.stringify([{service_id:service,barber_id:uid(10),amount:6,choices:{}}])]);
    await as(1,()=>value('select public.redeem_mvp_loyalty_reward($1,$2) as value',[uid(322),uid(20)]));
    await as(2,async()=>{});
    const crm=await value("select public.get_commercial_report('advanced_crm',$1,$2,$3,false) as value",[from,to,uid(323)]);
    check(crm.metrics.clients_analysed,2);check(crm.metrics.returning_clients,1);check(crm.metrics.without_visits,1);
    check(crm.metrics.benefits_used,1);check(crm.metrics.recovered_clients,null,'No invented recovered customers or marketing attribution');
    const commissions=await value("select public.get_commercial_report('advanced_commissions',$1,$2,$3,false) as value",[from,to,uid(324)]);
    check(commissions.metrics.commissions,6);check(commissions.metrics.current_balance,6);check(commissions.metrics.paid_in_period,0);
    const statement=await value('select public.get_employee_statement($1) as value',[uid(10)]);
    const source=statement.lines.find(line=>line.source_type==='commission'&&line.balance>=2);
    await value("select public.record_employee_payment($1,$2,'cash',null,'Entrega parcial',$3::jsonb) as value",[uid(340),uid(10),JSON.stringify([{source_type:'commission',source_id:source.id,amount:2}])]);
    await reject(()=>value("select public.get_commercial_report('advanced_crm',$1,$2,$3,true) as value",[from,to,uid(325)]),'42501');
    await value("select public.queue_commercial_demo('advanced_crm',$1) as value",[uid(326)]);
    await reject(()=>value("select public.queue_commercial_demo('advanced_crm',$1) as value",[uid(327)]),'54000');
  });
  await db.exec('reset role');
  const originalRewards=await value('select jsonb_agg(to_jsonb(r)) as value from public.mvp_loyalty_rewards r');
  await sql("update public.commercial_business_modules set trial_started_at=now()-interval '31 days',trial_ends_at=clock_timestamp()-interval '1 microsecond' where module_code='advanced_crm'");
  await sql("update public.module_trial_history set started_at=now()-interval '31 days',ends_at=clock_timestamp()-interval '1 microsecond' where module_code='advanced_crm'");
  await as(1,async()=>{
    const progress=await value('select public.get_mvp_client_rewards($1) as value',[uid(20)]);check(progress.available,1,'Issued base loyalty benefits outlive advanced trials');
    await value('select public.redeem_mvp_loyalty_reward($1,$2) as value',[uid(328),uid(20)]);
    check((await value('select public.get_mvp_client_rewards($1) as value',[uid(20)])).available,0,'Original redemption remains operational after expiry');
  });
  await configure('advanced_crm',{activation_price:99,default_limits:{reports:1,messages:200}},329);
  let purchase;await as(2,async()=>{
    const commissionReport=await value("select public.get_commercial_report('advanced_commissions',$1,$2,$3,false) as value",[from,to,uid(341)]);
    check(commissionReport.metrics.paid_in_period,2,'Advanced analysis reads actual partial employee payments');
    check(commissionReport.metrics.current_balance,4,'Employee balance remains separate from generated commissions');
    purchase=await value("select public.request_commercial_purchase('advanced_crm','Continuar',$1) as value",[uid(330)]);
    check(purchase.terms.activation_price,35,'Purchase honors the trial price accepted before the catalog changed');
    check(purchase.terms.limits.messages,0,'Later catalog changes never silently expand external costs');
    check((await value("select public.get_commercial_trial_results('advanced_crm') as value")).last_report.metrics.benefits_used,1,'The stored final report is retained without recalculating expired analytics');
  });
  await as(1,async()=>{
    await value('select public.resolve_commercial_purchase($1,true,$2,$3) as value',[purchase.id,'Acuerdo confirmado',uid(331)]);
    await value('select public.set_commercial_access_status($1,$2,$3,$4,$5) as value',[business,'advanced_crm','suspended','Suspension autorizada',uid(332)]);
  });
  await as(2,()=>reject(()=>value("select public.get_commercial_report('advanced_crm',$1,$2,$3,false) as value",[from,to,uid(333)]),'42501'));
  await as(1,async()=>{
    const resumed=await value('select public.set_commercial_access_status($1,$2,$3,$4,$5) as value',[business,'advanced_crm','resume','Reactivar contrato original',uid(334)]);
    check(resumed.state,'purchased');
  });
  await as(2,async()=>{
    const module=(await value('select public.get_commercial_center() as value')).modules.find(m=>m.code==='advanced_crm');
    check(module.conversion_terms.activation_price,35,'The owner sees the agreed contract price, not a later catalog price');
    const report=await value("select public.get_commercial_report('advanced_crm',$1,$2,$3,false) as value",[from,to,uid(335)]);
    check(report.metrics.benefits_used,2);check(report.usage.limit,5,'Purchase recovers the accepted configuration');
    await value("select public.queue_commercial_demo('advanced_commissions',$1) as value",[uid(336)]);
  });
  await db.exec('reset role');
  await sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:'service_role'})]);await db.exec('set role service_role');
  const worker=await value('select public.process_commercial_jobs(20) as value');
  check(worker.processed_demos,1);check(worker.external_messages,0);check(worker.external_cost,0);
  await db.exec('reset role');check(await value('select status as value from public.commercial_jobs where id=$1',[uid(326)]),'paused','Old trial jobs never silently restart with a purchase');
  check(await value('select jsonb_agg(to_jsonb(r)) as value from public.mvp_loyalty_rewards r where id=$1',[uid(322)]),originalRewards,'Original benefit record is not rewritten');
  check(Number(await value('select amount as value from public.employee_payments where id=$1',[uid(340)])),2,'License changes preserve employee payments');
  const occurred=await value('select now()::text as value');
  await as(1,async()=>{
    for(const [kind,amount,n] of [['revenue',35,337],['external_cost',2,338]])await value('select public.record_commercial_financial_entry($1,$2,$3,$4,$5,$6,$7,$8) as value',[business,'advanced_crm',kind,amount,'Referencia de prueba','Movimiento real registrado',occurred,uid(n)]);
    const platform=await value('select public.get_commercial_platform() as value');
    check(platform.metrics.recorded_revenue,35);check(platform.metrics.recorded_external_cost,2);
  });
  await db.exec('reset role');
  await sql("update public.panel_modules set enabled=true where key='extended_sales_analysis'");
  await db.exec(await readFile(new URL('../panel-modulos-comerciales.sql',import.meta.url),'utf8'));
  await as(2,async()=>{
    check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,false,'A raw legacy flag enabled after installation cannot grant new commercial access');
  });
  await as(2,()=>value("select public.queue_commercial_demo('advanced_commissions',$1) as value",[uid(339)]));
  await db.exec('reset role');await sql('delete from public.panel_members where user_id=$1',[uid(2)]);
  await as(1,async()=>{
    check((await value('select public.process_commercial_jobs(20) as value')).processed_demos,0,'The worker rechecks a revoked actor before processing');
    check((await value('select public.get_commercial_platform() as value')).jobs.find(j=>j.id===uid(339)).status,'paused');
  });
  await db.close();fixture=await commercialFixture({legacyExtended:true});({db,sql,value,as}=fixture);
  await as(2,async()=>{
    check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,true,'Previously enabled analysis remains part of the paid base');
    check((await value('select public.get_panel_access() as value')).modules.commercial_reports,false,'Preserving base rights never grants new reports');
  });
  await db.exec('reset role');check(Number(await value('select count(*) as value from public.module_trial_history')),0,'Migration creates no fictitious trials');
  await db.exec(await readFile(new URL('../panel-modulos-comerciales.sql',import.meta.url),'utf8'));
  check(Number(await value('select count(*) as value from public.commercial_preserved_features')),1,'A repeated migration preserves the original snapshot');
  console.log(`Commercial continuity: ${checks} checks passed.`);
}catch(e){console.error('Commercial continuity failed:',e.stack??e.message,e.code??'',e.where??'');process.exitCode=1;}finally{await fixture?.db.close();}
