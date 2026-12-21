import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
let fixture;let checks=0;const check=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
const reject=async(fn,code)=>{await assert.rejects(fn,e=>!code||e.code===code);checks++;};
try{
  fixture=await commercialFixture({progressiveClients:true});const{db,sql,value,as,configure}=fixture;
  const save=(n,patch,expected=null,confirm=false,op=n+1000)=>value('select public.save_client_profile($1,$2::jsonb,$3,$4,$5) as value',[uid(n),JSON.stringify(patch),expected,confirm,uid(op)]);
  let quick,declined,rejected,full;
  await as(3,async()=>{
    quick=await save(100,{name:'Ana'});check(quick.phone,null);check(quick.marketing_consent,'not_asked');check(quick.field_states.phone,'not_asked');
    check(await save(100,{name:'Ana'}),quick,'A lost save response never creates a duplicate');
    declined=await save(101,{name:'Juan',field_states:{phone:'declined'}});check(declined.phone,null);check(declined.field_states.phone,'declined');
    rejected=await save(102,{name:'Luis',phone:'0991234567',marketing_consent:'rejected'});check(rejected.contact_opt_in,false);
    await reject(()=>value('select public.prepare_client_welcome($1) as value',[rejected.id]),'42501');
    full=await save(103,{name:'María Pérez',phone:'0991234568',marketing_consent:'authorized',birthday:'1992-03-02',sector:'Centro',cut_frequency_days:21,preferences:'Tijera, sin fragancias',preferred_barber_id:uid(10),acquisition_channel:'referral'});
    check(full.field_states.preferences,'provided');check(full.contact_opt_in,true);check(full.preferred_barber_id,uid(10));
    check((await value('select public.prepare_client_welcome($1) as value',[full.id])).automatic_delivery,false);
    await reject(()=>save(104,{phone:'0991234569'}),'22023');
    await reject(()=>save(104,{name:'Inválido',phone:'Sin celular'}),'23514');
    await reject(()=>save(104,{name:'Inválido',marketing_consent:'authorized'}),'22023');
    await reject(()=>save(104,{name:'Inválido',birthday:'2099-01-01'}),'22023');
    await reject(()=>save(104,{name:'Inválido',sector:'Centro',field_states:{sector:'declined'}}),'22023');
    await reject(()=>save(104,{name:'Inválido',features:['crm_insights']}),'22023');
    await reject(()=>save(104,{name:'Luis',phone:'0991234567'}),'23505');
    // Same names never identify or merge people.
    check((await save(105,{name:'Luis'})).id,uid(105));
    const updated=await save(100,{sector:'Norte'},quick.updated_at,false,1200);check(updated.name,'Ana');check(updated.sector,'Norte');
    await reject(()=>save(100,{name:'Ana García'},updated.updated_at,false,1201),'22023');
    await reject(()=>save(100,{sector:'Sur'},quick.updated_at,true,1202),'40001');
    quick=await save(100,{name:'Ana García'},updated.updated_at,true,1203);check(quick.sector,'Norte');
    await reject(()=>save(101,{phone:'0991234570'},declined.updated_at,false,1204),'22023');
    check(await value('select public.get_client_enrichment_suggestion($1) as value',[quick.id]),null,'Basic registration never needs a CRM license');
  });
  await as(0,()=>reject(()=>value('select public.get_client_profile($1) as value',[quick.id]),'42501'));
  await as(4,()=>reject(()=>save(110,{name:'No autorizado'}),'42501'));
  await as(3,()=>reject(()=>sql("update public.mvp_clients set marketing_consent='authorized' where id=$1",[rejected.id]),'42501'));
  await configure('advanced_crm',{commercial_visible:true,activation_price:30},1300);
  await as(2,async()=>{const quote=await value("select public.get_commercial_trial_quote('advanced_crm') as value");await value('select public.start_commercial_trial($1,$2) as value',[quote.id,uid(1301)]);});
  await as(3,async()=>{
    check((await value('select public.get_client_enrichment_suggestion($1) as value',[quick.id])).field,'phone');
    check((await value('select public.get_client_enrichment_suggestion($1) as value',[declined.id])).field,'acquisition_channel','Never ask again for a declined phone');
    check(await value('select public.get_client_enrichment_suggestion($1) as value',[rejected.id]),null,'Rejected marketing is never used to prompt again');
    await value('select public.dismiss_client_enrichment_suggestion($1,$2) as value',[quick.id,'phone']);
    check((await value('select public.get_client_enrichment_suggestion($1) as value',[quick.id])).field,'acquisition_channel');
    full=await save(103,{marketing_consent:'revoked'},full.updated_at,true,1302);check(full.contact_opt_in,false);check(full.marketing_consent,'revoked');
    await reject(()=>value('select public.prepare_client_welcome($1) as value',[full.id]),'42501');
    // Legacy callers cannot turn a refusal into unknown by submitting a blank consent.
    await as(2,()=>value('select to_jsonb(c) as value from public.save_mvp_client($1,$2,$3,null,$4,null,null,$5) c',[full.id,full.name,full.phone,full.acquisition_channel,full.updated_at]));
    await as(3,async()=>{});
    full=await value('select public.get_client_profile($1) as value',[full.id]);check(full.marketing_consent,'revoked');check(full.preferences,'Tijera, sin fragancias');
  });
  await db.exec('reset role');const service=await value("select id as value from public.mvp_services where pos_key='classic-men'");
  const sale=async(n,client)=>value("select public.complete_sale($1,$2,'cash','unknown',false,$3::jsonb,0,10,null,null) as value",[uid(n),client,JSON.stringify([{service_id:service,barber_id:uid(10),amount:6,choices:{}}])]);
  await as(3,async()=>{await sale(1400,quick.id);await sale(1401,quick.id);await sale(1402,null);
    const observed=await value('select public.get_client_observed_patterns($1) as value',[quick.id]);check(observed.visits,2);check(observed.total_spent,12);check(observed.average_ticket,6);check(observed.most_visited_barber.barber_id,uid(10));});
  await db.exec('reset role');check(Number(await value('select count(*) as value from public.mvp_clients')),5,'Occasional sales never create fake customer rows');
  const before=await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s');
  await sql("update public.commercial_business_modules set trial_started_at=now()-interval '31 days',trial_ends_at=clock_timestamp()-interval '1 microsecond'");
  await as(3,async()=>{check(await value('select public.get_client_enrichment_suggestion($1) as value',[quick.id]),null);check((await save(106,{name:'Cliente con prisa'})).name,'Cliente con prisa');
    quick=await save(100,{preferences:'Sin gel'},quick.updated_at,false,1403);check(quick.preferences,'Sin gel');
    check((await value('select public.get_client_observed_patterns($1) as value',[quick.id])).visits,2);});
  await db.exec('reset role');check(await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s'),before,'Profile enrichment and trial expiry never rewrite sales');
  check(Number(await value("select count(*) as value from public.client_consent_history where client_id=$1 and new_state='revoked'",[full.id])),1);
  let source,target;
  await as(3,async()=>{source=await save(107,{name:'Persona verificada',sector:'Centro',preferences:'Sin perfumes',field_states:{phone:'declined'}});target=await save(108,{name:'Persona verificada'});});
  await as(2,async()=>{
    const merged=await value('select public.merge_clients($1,$2,$3,$4,$5,$6) as value',[uid(1500),source.id,target.id,source.updated_at,target.updated_at,'Identidad comprobada manualmente']);
    check(merged.preferences,'Sin perfumes');check(merged.sector,'Centro');check(merged.field_states.phone,'declined','A manual consolidation also retains refusals');
  });
  await as(3,()=>reject(()=>save(107,{name:'Persona verificada',sector:'Centro',preferences:'Sin perfumes',field_states:{phone:'declined'}}),'40001'));
  await db.exec('reset role');await db.exec(await readFile(new URL('../panel-clientes-progresivos.sql',import.meta.url),'utf8'));
  check((await value('select to_jsonb(c) as value from public.mvp_clients c where id=$1',[declined.id])).field_states.phone,'declined','Reapplying never resets refusal metadata');
  console.log(`Progressive clients: ${checks} checks passed.`);
}catch(e){console.error('Progressive clients failed:',e.stack??e.message,e.code??'',e.where??'');process.exitCode=1;}finally{await fixture?.db.close();}
