import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL semantics in an isolated, disposable database. No remote data.
const db = new PGlite();
const sql = (statement, args = []) => db.query(statement, args);
const value = async (statement, args) => (await sql(statement, args)).rows[0]?.value;
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const accounts = { superadmin: uid(1), owner: uid(2), reception: uid(3), outsider: uid(4) };
let checks = 0;
function check(actual, expected, message) { assert.deepEqual(actual, expected, message); checks++; }
async function as(role, action) {
  await db.exec('reset role');
  await sql("select set_config('request.jwt.claim.sub',$1,false)", [accounts[role] || '']);
  await db.exec(`set role ${role === 'anon' ? 'anon' : 'authenticated'}`);
  return action();
}
async function denied(statement, args = [], code = '42501') {
  await assert.rejects(sql(statement, args), error => error.code === code, statement); checks++;
}
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
  `);
  for (const [role, id] of Object.entries(accounts)) await sql('insert into auth.users values($1,$2)', [id, `${role}@test.invalid`]);
  const migrations = ['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql',
    'panel-operaciones.sql','panel-configuracion.sql','panel-fidelidad.sql','panel-campanas.sql','panel-reportes.sql'];
  for (const file of migrations) await db.exec(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
  await sql('insert into public.campaign_owners values($1)', [accounts.superadmin]);
  await sql('insert into public.reception_staff values($1)', [accounts.reception]);
  // An advanced sale predates the additive migration and must retain all snapshots.
  const barber = uid(10); const historical = uid(11);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Barbero de prueba',40)", [barber]);
  await sql(`insert into public.mvp_sales(id,service_id,service_name,barber_id,barber_name,amount,
    payment_method,channel,commission_percent,commission_amount) values($1,0,'Corte anterior',$2,'Barbero de prueba',20,'cash','web',40,8)`, [historical, barber]);
  const migration = await readFile(new URL('../panel-basico.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // Safe to apply twice, with historical rows present.
  await sql("insert into public.panel_members values($1,'owner')", [accounts.owner]);

  await as('superadmin', async () => {
    check((await value('select public.get_panel_access() as value')).role, 'superadmin', 'Legacy developer retains access');
    check(await value('select amount as value from public.mvp_sales where id=$1', [historical]).catch(() => 'private'), 'private', 'Direct sales remain private');
    await sql("select public.save_mvp_catalog_service(0,'corte','Corte de cabello',35,true,20)");
    await sql("select public.save_gold_campaign_draft(0,100,'Corte gratuito','Visita pagada desde la web, una participación por cliente.')");
    await sql('select public.approve_gold_campaign(1)');
    check(await value('select public.panel_can(\'commission_management\') as value'), true);
  });
  await db.exec('reset role');
  check(Number(await value('select amount as value from public.mvp_sales where id=$1',[historical])),20,'Historical amount retained');
  check(Number(await value('select commission_amount as value from public.mvp_sales where id=$1',[historical])),8,'Historical commission retained');
  const today = await value("select (now() at time zone 'America/Guayaquil')::date::text as value");
  const from = '2000-01-01';
  const visitId = uid(20); const secondVisit = uid(21); const anonymousId = uid(22);
  const record = `select public.record_basic_visit($1,0,$2,'cash',$3,$4,null,$5,$6,$7) as value`;
  const namedVisit = [visitId,15,'web','new','Cliente Uno','0999999999',true];
  await as('owner', async () => {
    const access = await value('select public.get_panel_access() as value');
    check(access.role,'owner');
    check(Object.entries(access.modules).filter(([,enabled]) => enabled).map(([key]) => key).sort(),
      ['basic_dashboard','visit_registration','basic_customer_history','website_impact','golden_customer_campaign'].sort());
    check((await value('select public.get_basic_catalog() as value')).services.length,6);
    await denied('select public.get_mvp_team()');
    await denied("select public.save_mvp_team_member('owner@test.invalid','superadmin')");
    await denied("select public.save_panel_module('advanced_sales',true)");
    await denied('select public.get_mvp_checkout_catalog()');
    await denied('select public.get_mvp_dashboard($1,$2)',[from,today]);
    await denied('select public.get_panel_dashboard($1,$2,$1,$2)',[from,today]);
    await denied('select public.get_mvp_commission_ledger($1,$2)',[from,today]);
    await denied('select public.get_mvp_barbers()');
    await denied('select public.search_mvp_clients()');
    await denied("select public.save_mvp_business_settings(0,'{}'::jsonb)");
    await denied('select * from public.mvp_clients');
    await denied('select * from public.mvp_sales');
    await denied('select * from public.basic_visit_records');
    await denied('select * from public.panel_members');
    check((await sql("update public.site_content set revision=revision+1 where id=1 returning id")).rows.length,0,'Direct content writes blocked');
    const saved = await value(record,namedVisit);
    check(saved.amount,15); check(saved.visit_type,'new'); check(saved.client_name,'Cliente Uno');
    const retry = await value(record,namedVisit);
    check(retry.id,visitId,'Retry returns same visit');
    await denied(record,[visitId,16,'web','new','Cliente Uno','0999999999',true],'40001');
    await value(record,[secondVisit,10,'web','returning','Cliente Uno','+593999999999',true]);
    check((await value('select public.search_basic_clients($1) as value',['0999999999'])).length,1,'Normalized phone reuses client');
    const progress = await value('select public.get_basic_gold_campaign() as value');
    check(progress.valid_visits,1,'Same client counts once per campaign');
    await value(record,[anonymousId,5,'instagram','new',null,null,false]);
    const impact = await value('select public.get_basic_impact($1,$2) as value',[today,today]);
    check(impact.visits,4,'Basic and advanced share the same ledger');
    check(impact.revenue,50); check(impact.web_revenue,45); check(impact.web_visits,3);
    check(impact.web_percentage,75); check(impact.new_clients,2); check(impact.returning_visits,1);
    check(impact.by_day.length,1); check(impact.by_day[0].web_visits,3);
    const filtered = await value("select public.get_basic_visits(p_channel=>'instagram') as value");
    check(filtered.total,1); check(filtered.entries[0].client_id,null,'Anonymous visit needs no personal data');
    const history = await value('select public.get_basic_visits(p_client_id=>$1) as value',[saved.client_id]);
    check(history.total,2,'Identified client history includes both visits');
    check(JSON.stringify(history).includes('commission'),false,'Basic history contains no commissions');
    const correct = 'select public.correct_basic_visit($1,$2,0,6,\'instagram\',\'returning\',\'card\',\'Importe corregido\')';
    await sql(correct,[anonymousId,filtered.entries[0].updated_at]);
    await denied(correct,[anonymousId,filtered.entries[0].updated_at],'40001');
    check((await value("select public.get_basic_visits(p_channel=>'instagram') as value")).entries[0].amount,6);
    await denied('select public.correct_basic_visit($1,$2,0,0,\'other\',\'new\',\'cash\',\'Quitar participación\')',[visitId,saved.updated_at],'22023');
    await denied(record,[uid(23),-1,'web','new',null,null,false],'22023');
    await denied(record,[uid(24),10.123,'web','new',null,null,false],'22023');
    await denied(record,[uid(25),10,'web','new',null,null,true],'22023');
    await denied(record,[uid(26),10,'unknown','new','Persona',null,true],'22023');
    await denied(record,[uid(27),0,'web','new','Persona',null,true],'22023');
    await denied("select public.claim_mvp_loyalty_card('bad','bad',true)");
    await denied("select public.get_mvp_loyalty_card('bad')");
  });
  await as('reception', async () => {
    check((await value('select public.get_panel_access() as value')).role,'reception','Legacy reception retained');
    await denied('select public.get_basic_impact($1,$2)',[today,today]);
    await denied('select public.get_panel_modules()');
    await denied('select public.get_mvp_checkout_catalog()');
    await denied('select public.record_gold_campaign_reward($1)',[visitId]);
    await denied('select public.correct_basic_visit($1,now(),0,9,\'web\',\'new\',\'cash\',\'Corrección\')',[visitId]);
    await denied(record,namedVisit);
    check((await value('select public.get_basic_visits() as value')).total,4,'Reception can consult all registered visits');
    const pending = await value(record,[uid(30),12,'web','new','Cliente Dos',null,false]);
    await sql('select public.confirm_basic_gold_visit($1)',[pending.id]);
    await sql('select public.confirm_basic_gold_visit($1)',[pending.id]);
    check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,2,'Manual confirmation is idempotent');
    await denied('select public.confirm_basic_gold_visit($1)',[historical],'22023');
  });
  await as('outsider', async () => {
    check((await value('select public.get_panel_access() as value')).role,null);
    for (const endpoint of ['get_basic_catalog','get_basic_visits','get_basic_gold_campaign','search_basic_clients']) {
      await denied(`select public.${endpoint}()`);
    }
    await denied(record,[uid(31),10,'web','new',null,null,false]);
  });
  await as('anon', async () => {
    await denied('select public.get_panel_access()');
    await denied('select public.get_basic_visits()');
    await denied('select * from public.gold_campaign_entries');
    await denied('select * from public.mvp_clients');
    const publicProgress = (await sql('select * from public.get_public_gold_campaign()')).rows[0];
    check(publicProgress.valid_visits,2);
    check(Object.keys(publicProgress).sort(),['status','valid_visits','target','prize','terms'].sort(),'Public campaign has no personal data');
    for (let i=0;i<3;i++) {
      await sql("select public.record_mvp_digital_event('mirror_qr')");
      await sql('select * from public.get_public_gold_campaign()');
    }
    check((await sql('select * from public.get_public_gold_campaign()')).rows[0].valid_visits,2,'QR and reload never count');
    check((await value('select public.get_public_panel_features() as value')).advanced_loyalty,false);
    await denied("select public.claim_mvp_loyalty_card('bad','bad')");
  });
  await as('superadmin', async () => {
    // Advanced functionality remains operational after creating basic visits.
    const order = await value(`select public.record_mvp_order($1,null,'cash','other',false,
      jsonb_build_array(jsonb_build_object('service_id',0,'barber_id',$2::text,'amount',20,'promotion_id',null))) as value`,[uid(40),barber]);
    check(order.amount,20); check(order.lines[0].commission_amount,8);
    check((await value('select public.get_mvp_checkout_catalog() as value')).barbers.length,1);
    const advanced = await value('select public.get_mvp_dashboard($1,$2) as value',[today,today]);
    check(advanced.after_commission,advanced.revenue-advanced.commissions,'Legacy totals include visits with no commission');
    const dashboard = await value('select public.get_panel_dashboard($1::date,$1::date,$1::date-1,$1::date-1) as value',[today]);
    check(dashboard.by_barber.some(row => row.name === 'Sin barbero registrado'),true);
    check(typeof await value('select public.get_mvp_commission_ledger($1,$2) as value',[today,today]),'object');
    const settlement = await value('select public.record_mvp_settlement($1,$2,$3,\'Liquidación de prueba\') as value',[uid(44),barber,[order.lines[0].id]]);
    check(settlement.amount,8,'Advanced settlement remains functional');
    await sql('select public.void_mvp_order($1,\'Registro de prueba\')',[uid(40)]);
    check((await value('select public.get_mvp_commission_ledger($1,$2) as value',[today,today])).voided_paid,8,'Voiding keeps settled commission');
    await sql("select public.save_panel_module('advanced_sales',true)");
  });
  await as('owner', async () => {
    check((await value('select public.get_mvp_checkout_catalog() as value')).services.length,6,'Enabling module unlocks existing endpoint');
    await denied('select public.get_mvp_commission_ledger($1,$2)',[today,today]);
    await denied("select public.save_mvp_team_member('owner@test.invalid','superadmin')");
  });
  await as('reception', async () => { await denied('select public.get_mvp_checkout_catalog()'); });
  await as('superadmin', async () => {
    await sql("select public.save_panel_module('advanced_sales',false)");
    await sql("select public.save_panel_module('visit_registration',false)");
  });
  await as('owner', async () => { await denied(record,[uid(41),10,'other','new',null,null,false]); });
  await as('superadmin', async () => {
    check((await value(record,[uid(42),10,'other','new',null,null,false])).amount,10,'Developer bypasses disabled modules');
    await sql("select public.save_panel_module('visit_registration',true)");
  });
  // Complete the real 100-participant campaign. No synthetic public progress.
  await as('reception', async () => {
    for (let i=3;i<=100;i++) await value(record,[uid(100+i),1,'web','new',`Participante ${i}`,`+59398${String(i).padStart(7,'0')}`,true]);
    const campaign = await value('select public.get_basic_gold_campaign() as value');
    check(campaign.valid_visits,100); check(campaign.winner_sale_id,uid(200));
    await denied(record,[uid(250),1,'web','new','Después de la meta',null,true],'22023');
    await denied('select public.record_gold_campaign_reward($1)',[uid(200)]);
  });
  await as('owner', async () => {
    check(await value('select public.record_gold_campaign_reward($1) as value',[uid(200)]),true,'Owner confirms actual delivery');
    check(await value('select public.record_gold_campaign_reward($1) as value',[uid(200)]),true,'Delivery retry is idempotent');
    check((await value('select public.get_basic_gold_campaign() as value')).rewarded_at !== null,true);
  });
  await db.exec('reset role');
  check(Number(await value('select count(*) as value from public.panel_visit_corrections')),1,'Correction audit retained');
  check(Number(await value('select count(*) as value from public.mvp_sales where order_id=$1 and commission_amount is null',[visitId])),1,'Basic visits create no commissions');
  // Reapplying with real visits must preserve configuration, roles and progress.
  await db.exec(migration);
  await as('owner', async () => { check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,100); });
  await as('superadmin', async () => {
    const campaign = await value('select public.get_gold_campaign_console() as value');
    check(await value('select public.restart_gold_campaign($1) as value',[campaign.revision]),true);
    const restarted = await value('select public.get_gold_campaign_console() as value');
    check(restarted.valid_visits,0); check(restarted.archive[0].valid_visits,100,'Archive retains completed campaign');
    await denied("select public.save_mvp_team_member('superadmin@test.invalid','none')",[],'22023');
    await sql("select public.save_mvp_team_member('owner@test.invalid','reception')");
  });
  await as('owner', async () => { check((await value('select public.get_panel_access() as value')).role,'reception','Role changes use current database membership'); });
  console.log(`Panel: ${checks} checks passed.`);
} catch (error) {
  console.error('Panel test failed:', error.message, error.code || '', error.where || '', error.query || '');
  process.exitCode = 1;
} finally { await db.close(); }
