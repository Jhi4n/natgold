import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
let fixture;let checks=0;const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const reject=async(fn,code)=>{await assert.rejects(fn,e=>!code||e.code===code);checks++;};
try{
  fixture=await commercialFixture();const {db,sql,value,as,configure}=fixture;
  await as(2,async()=>{
    check((await value('select public.get_commercial_center() as value')).modules,[],'No advanced offer is published or activated automatically');
    const access=await value('select public.get_panel_access() as value');check(access.modules.extended_sales_analysis,false);check(access.modules.commission_management,true);check(access.modules.staff_checkout,true);
    await reject(()=>value('select public.get_commercial_trial_quote($1) as value',['commercial_intelligence']),'42501');
    await reject(()=>sql("update public.commercial_business_modules set trial_ends_at=now()+interval '99 years'"),'42501');
    await reject(()=>value('select public.get_commercial_platform() as value'),'42501');
    await reject(()=>value("select public.get_commercial_report('commercial_intelligence',current_date,current_date,$1,false) as value",[uid(200)]),'42501');
  });
  await configure('commercial_intelligence',{commercial_visible:true,activation_price:25,recurring_price:10,billing_type:'monthly',default_limits:{reports:2,automations:2,messages:0}},100);
  await reject(()=>configure('inventory',{development_status:'production_ready',commercial_visible:true,activation_price:20},101),'22023');
  let quote;let trial;let business;let from;let to;
  await as(2,async()=>{
    const center=await value('select public.get_commercial_center() as value');business=center.business.id;check(center.modules.map(m=>m.code),['commercial_intelligence']);
    quote=await value("select public.get_commercial_trial_quote('commercial_intelligence') as value");check(quote.terms.trial_duration_days,30);
    check(Number(new Date(quote.estimated_end))-Number(new Date(quote.estimated_start)),30*86400000);
    check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,false,'Viewing a confirmation never starts the trial');
    trial=await value('select public.start_commercial_trial($1,$2) as value',[quote.id,uid(201)]);check(trial.state,'trial_active');
    check((await value('select public.start_commercial_trial($1,$2) as value',[quote.id,uid(201)])).trial_started_at,trial.trial_started_at,'A lost response never restarts the clock');
    check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,true);
    await reject(()=>value('select public.start_commercial_trial($1,$2) as value',[quote.id,uid(202)]),'22023');
  });
  await as(5,()=>reject(()=>value("select public.get_commercial_trial_quote('commercial_intelligence') as value"),'22023'));
  await as(3,async()=>{await reject(()=>value('select public.get_commercial_center() as value'),'42501');await reject(()=>value('select public.start_commercial_trial($1,$2) as value',[quote.id,uid(203)]),'42501');});
  await as(4,()=>reject(()=>value('select public.get_commercial_notifications() as value'),'42501'));
  await as(0,()=>reject(()=>value('select public.get_commercial_center() as value'),'42501'));
  await db.exec('reset role');from=await value("select ((now() at time zone 'America/Guayaquil')::date-6)::text as value");to=await value("select (now() at time zone 'America/Guayaquil')::date::text as value");
  const service=await value("select id as value from public.mvp_services where pos_key='classic-men'");
  await sql("insert into public.mvp_clients(id,name) values($1,'Cliente real de pruebas')",[uid(20)]);
  await as(2,async()=>{for(const n of [210,211])await value("select public.complete_sale($1,$2,'cash','unknown',false,$3::jsonb,0,10,null,null) as value",[uid(n),uid(20),JSON.stringify([{service_id:service,barber_id:uid(10),amount:6,choices:{}}])]);});
  let report;await as(2,async()=>{
    report=await value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(220)]);check(report.metrics.revenue,12);check(report.metrics.sales_analysed,2);
    check(await value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(220)]),report,'Repeated report confirmation consumes one unit');
    await value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(221)]);
    await reject(()=>value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(222)]),'54000');
    await value("select public.queue_commercial_demo('commercial_intelligence',$1) as value",[uid(230)]);
    const notifications=await value('select public.get_commercial_notifications() as value');check(notifications.unread,1);
    await value('select public.read_commercial_notification($1) as value',[notifications.items[0].id]);check((await value('select public.get_commercial_notifications() as value')).unread,0);
  });
  await db.exec('reset role');const before=await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s');
  await sql("update public.commercial_business_modules set trial_started_at=now()-interval '31 days',trial_ends_at=clock_timestamp()-interval '1 microsecond' where module_code='commercial_intelligence'");
  await sql("update public.module_trial_history set started_at=now()-interval '31 days',ends_at=clock_timestamp()-interval '1 microsecond' where module_code='commercial_intelligence'");
  trial.trial_started_at=(await value("select public.commercial_module_snapshot('commercial_intelligence') as value")).trial_started_at;
  await as(2,async()=>{
    check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,false,'The server blocks expiration before a scheduled sweep');
    await reject(()=>value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(223)]),'42501');
    await reject(()=>value('select public.get_mvp_dashboard($1,$2) as value',[from,to]),'42501');
    check((await value('select public.get_panel_access() as value')).modules.commission_management,true);
    check((await value('select public.get_employee_statement($1) as value',[uid(10)])).balance,6);
    check((await value("select public.get_commercial_trial_results('commercial_intelligence') as value")).last_report.metrics.revenue,12,'Historical trial results remain available');
    await reject(()=>value('select public.extend_commercial_trial($1,$2,3,$3,$4) as value',[business,'commercial_intelligence','Intento del cliente',uid(240)]),'42501');
  });
  await as(1,async()=>{check((await value('select public.process_commercial_jobs(20) as value')).processed_demos,0);const platform=await value('select public.get_commercial_platform() as value');check(platform.jobs.find(j=>j.id===uid(230)).status,'paused');});
  await as(3,()=>reject(()=>value('select public.process_commercial_jobs(20) as value'),'42501'));
  await as(1,async()=>{
    const result=await value('select public.extend_commercial_trial($1,$2,3,$3,$4) as value',[business,'commercial_intelligence','Extension autorizada',uid(241)]);check(result.state,'trial_active');check(result.trial_started_at,trial.trial_started_at);
    check((await value('select public.extend_commercial_trial($1,$2,3,$3,$4) as value',[business,'commercial_intelligence','Extension autorizada',uid(241)])).trial_ends_at,result.trial_ends_at);
  });
  await as(2,()=>reject(()=>value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(224)]),'54000'));
  let purchase;await as(2,async()=>{purchase=await value("select public.request_commercial_purchase('commercial_intelligence','Deseo continuar',$1) as value",[uid(250)]);check(purchase.status,'pending');
    await reject(()=>value("select public.resolve_commercial_purchase($1,true,'Autoaprobacion',$2) as value",[purchase.id,uid(251)]),'42501');});
  await as(1,async()=>{check((await value('select public.resolve_commercial_purchase($1,true,$2,$3) as value',[purchase.id,'Contrato confirmado manualmente',uid(252)])).status,'approved');});
  await as(2,async()=>{check((await value('select public.get_commercial_center() as value')).modules[0].state,'purchased');check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,true);
    check((await value('select public.get_commercial_report($1,$2,$3,$4,false) as value',['commercial_intelligence',from,to,uid(253)])).metrics.revenue,12);});
  await as(1,async()=>{const platform=await value('select public.get_commercial_platform() as value');check(platform.metrics.trial_conversions,1);check(platform.metrics.recorded_revenue,0,'Licensing never invents a payment');
    await value('select public.set_commercial_access_status($1,$2,$3,$4,$5) as value',[business,'commercial_intelligence','suspended','Suspension de prueba',uid(254)]);});
  await as(2,async()=>{check((await value('select public.get_panel_access() as value')).modules.extended_sales_analysis,false);check((await value('select public.get_panel_access() as value')).modules.staff_checkout,true);});
  await db.exec('reset role');check(await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s'),before,'Trial lifecycle never rewrites sales');
  await db.exec(await readFile(new URL('../panel-modulos-comerciales.sql',import.meta.url),'utf8'));
  check(Number(await value('select count(*) as value from public.module_trial_history')),1,'Migration repetition never creates another trial');
  console.log(`Commercial modules: ${checks} checks passed.`);
}catch(e){console.error('Commercial modules failed:',e.stack??e.message,e.code??'',e.where??'',e.cause?.message??'');process.exitCode=1;}finally{await fixture?.db.close();}
