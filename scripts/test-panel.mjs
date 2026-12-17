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
async function as(role, action, sessionId = null) {
  await db.exec('reset role');
  await sql("select set_config('request.jwt.claim.sub',$1,false)", [accounts[role] || '']);
  await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ session_id: sessionId })]);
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
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,
      encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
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
  const channelMigration = await readFile(new URL('../panel-oro-canales.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // Safe to apply twice, with historical rows present.
  await db.exec(channelMigration);
  await db.exec(channelMigration);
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
    await denied(record,[uid(26),10,'invalid-channel','new','Persona',null,true],'22023');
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
  // Every basic arrival channel is eligible. Test both registration and manual
  // history confirmation, preserving web attribution and the existing dates.
  await db.exec('reset role');
  await db.exec('begin');
  try {
    let firstClient;
    const priorImpact = await as('owner', () => value('select public.get_basic_impact($1,$2) as value',[today,today]));
    const expectFailure = async (statement, args, code='42501', detail) => {
      await db.exec('savepoint gold_validation_error');
      try {
        await assert.rejects(sql(statement,args),error => error.code===code && (!detail || error.detail===detail));
        checks++;
      } finally {
        await db.exec('rollback to savepoint gold_validation_error');
        await db.exec('release savepoint gold_validation_error');
      }
    };
    const allChannels = ['web','google','instagram','tiktok','referral','regular','other','unknown'];
    await as('reception', async () => {
      const before = await value('select public.get_basic_gold_campaign() as value');
      for (const [index, channel] of allChannels.entries()) {
        const direct = await value(record,[uid(600+index),1,channel,'new',`Canal directo ${index}`,null,true]);
        check(direct.channel,channel,'Registration retains actual arrival channel');
        const pending = await value(record,[uid(700+index),1,channel,'new',`Canal manual ${index}`,null,false]);
        firstClient ??= pending.client_id;
        await sql('select public.confirm_basic_gold_visit($1)',[pending.id]);
        await sql('select public.confirm_basic_gold_visit($1)',[pending.id]);
      }
      check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,before.valid_visits+16,'All channels count once per confirmed client');
    });
    await as('owner', async () => {
      const impact = await value('select public.get_basic_impact($1,$2) as value',[today,today]);
      check(impact.web_visits,priorImpact.web_visits+2,'Other campaign channels never become web visits');
      check(impact.web_revenue,priorImpact.web_revenue+2,'Web revenue keeps original attribution');
      const duplicate = await value("select public.record_basic_visit($1,0,1,'cash','instagram','returning',$2) as value",[uid(720),firstClient]);
      await expectFailure('select public.confirm_basic_gold_visit($1)',[duplicate.id],'22023','GOLD_CUSTOMER_ALREADY_PARTICIPATING');
    });
    await db.exec('reset role');
    check(await value('select gold_eligible as value from public.mvp_sales where id=$1',[uid(720)]),false,'Duplicate manual confirmation leaves sale unmarked');
    // Channel corrections remain audited and must not invalidate participation.
    const editable = await value('select to_jsonb(v) as value from public.basic_visit_records v where id=$1',[uid(600)]);
    await as('owner', async () => {
      await sql("select public.correct_basic_visit($1,$2,0,1,'instagram','new','cash','Canal corregido')",[editable.id,editable.updated_at]);
      check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,18);
    });
    const pendingId = uid(721);
    await as('owner', async () => { await value(record,[pendingId,1,'instagram','new','Pendiente de campaña',null,false]); });
    await db.exec('reset role');
    const approved = await value('select approved_at as value from public.gold_campaign where id=1');
    const expectReason = async reason => {
      await as('owner', async () => {
        await expectFailure('select public.confirm_basic_gold_visit($1)',[pendingId],'22023',reason);
      });
      await db.exec('reset role');
    };
    await sql('update public.gold_campaign set approved_at=null where id=1');
    await expectReason('GOLD_CAMPAIGN_NOT_PUBLISHED');
    await sql('update public.gold_campaign set approved_at=$1,ended_at=now() where id=1',[approved]);
    await expectReason('GOLD_CAMPAIGN_CLOSED');
    await sql('update public.gold_campaign set ended_at=null where id=1');
    await sql("update public.mvp_sales set created_at=$1::timestamptz-interval '1 minute' where id=$2",[approved,pendingId]);
    await expectReason('GOLD_VISIT_BEFORE_CAMPAIGN');
    await sql('update public.mvp_sales set created_at=clock_timestamp() where id=$1',[pendingId]);
    await sql('update public.gold_campaign set target=18 where id=1');
    await expectReason('GOLD_CAMPAIGN_GOAL_REACHED');
    await sql('update public.gold_campaign set target=100 where id=1');
    await as('anon', async () => {
      check((await sql('select * from public.get_public_gold_campaign()')).rows[0].valid_visits,18,'Public count includes confirmed visits from every channel');
      await expectFailure('select public.confirm_basic_gold_visit($1)',[pendingId]);
    });
    await as('superadmin', async () => {
      await expectFailure(`select public.record_mvp_order($1,$2,'cash','instagram',true,
        jsonb_build_array(jsonb_build_object('service_id',0,'barber_id',$3::text,'amount',20,'promotion_id',null)))`,[uid(722),firstClient,barber],'22023');
    });
  } finally { await db.exec('rollback'); await db.exec('reset role'); }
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
  await db.exec(channelMigration);
  await as('owner', async () => { check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,100); });
  // Validate the manual cleanup against the same real PostgreSQL fixture, then
  // roll it back so the remaining campaign/archive tests retain their data.
  const cleanupSource = await readFile(new URL('../limpiar-pruebas-panel-basico.sql', import.meta.url), 'utf8');
  const cleanup = cleanupSource
    .replace("usuario uuid := '8a355455-2a82-46cf-88ae-0b81ab55c98a';", `usuario uuid := '${accounts.reception}';`)
    .replace('fecha_inicio timestamptz := null;', "fecha_inicio timestamptz := '2000-01-01T00:00:00Z';")
    .replace(/^begin;\r?\n/m, '').replace(/commit;\s*$/i, '');
  await db.exec('reset role');
  await db.exec('begin');
  try {
    await sql("update public.mvp_clients set created_at='1999-01-01T00:00:00Z' where name='Cliente Dos'");
    await db.exec(cleanup);
    check(Number(await value('select count(*) as value from public.mvp_orders where registered_by=$1 and basic_visit',[accounts.reception])),0,'Cleanup removes only selected basic visits');
    check(Number(await value('select count(*) as value from public.mvp_sales where id=$1',[historical])),1,'Cleanup keeps advanced sales');
    check(Number(await value('select commission_amount as value from public.mvp_sales where id=$1',[historical])),8,'Cleanup keeps advanced commissions');
    check(Number(await value('select count(*) as value from public.mvp_orders where id=$1',[visitId])),1,'Cleanup keeps other users visits');
    check(Number(await value('select count(*) as value from public.panel_members')),1,'Cleanup preserves access');
    check(Number(await value('select count(*) as value from public.panel_visit_corrections')),1,'Cleanup keeps unrelated corrections');
    check(Number(await value('select count(*) as value from public.mvp_clients where name=\'Participante 100\'')),0,'Cleanup removes unused test client');
    check(Number(await value('select count(*) as value from public.mvp_clients where name=\'Cliente Dos\'')),1,'Cleanup preserves preexisting client without remaining visits');
    check((await sql('select rewarded_at,ended_at,winner_sale_id from public.gold_campaign')).rows[0],
      { rewarded_at: null, ended_at: null, winner_sale_id: null },'Cleanup clears test winner and delivery together');
    check((await sql('select * from public.gold_campaign_progress(100)')).rows[0].valid_visits,1,'Cleanup keeps other users participation');
    check((await sql('select * from natgold_pruebas_resultado')).rows[0].visitas_eliminadas,99);
  } finally { await db.exec('rollback'); }
  await db.exec('begin');
  try {
    await sql("update public.mvp_orders set created_at='1999-01-01T00:00:00Z' where id=$1",[uid(30)]);
    await db.exec(cleanup);
    check(Number(await value('select count(*) as value from public.mvp_orders where id=$1',[uid(30)])),1,'Cleanup preserves visits before cutoff');
  } finally { await db.exec('rollback'); }
  try {
    await assert.rejects(db.exec(cleanupSource), error => error.code === 'P0001' && error.message.includes('fecha_inicio'));
    checks++;
  } finally { await db.exec('rollback'); }
  await as('superadmin', async () => {
    const campaign = await value('select public.get_gold_campaign_console() as value');
    check(await value('select public.restart_gold_campaign($1) as value',[campaign.revision]),true);
    const restarted = await value('select public.get_gold_campaign_console() as value');
    check(restarted.valid_visits,0); check(restarted.archive[0].valid_visits,100,'Archive retains completed campaign');
    await denied("select public.save_mvp_team_member('superadmin@test.invalid','none')",[],'22023');
    await sql("select public.save_mvp_team_member('owner@test.invalid','reception')");
  });
  await as('owner', async () => { check((await value('select public.get_panel_access() as value')).role,'reception','Role changes use current database membership'); });
  await db.exec('reset role');
  await db.exec('begin');
  try {
    await assert.rejects(db.exec(cleanup), error => error.code === 'P0001' && error.message.includes('archivada'));
    checks++;
  } finally { await db.exec('rollback'); }
  check(Number(await value('select count(*) as value from public.gold_campaign_archive')),1,'Cleanup cannot erase archived campaigns');

  const employeeMigration = await readFile(new URL('../panel-equipo.sql', import.meta.url), 'utf8');
  await db.exec(employeeMigration);
  await db.exec(employeeMigration);
  Object.assign(accounts, { admin: uid(501), barber: uid(502), otherBarber: uid(503), newReception: uid(516) });
  const otherProfile = uid(504);
  const firstSession = uid(505);
  const nextSession = uid(506);
  const developerSession = uid(507);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Otro barbero',50)", [otherProfile]);
  await sql("insert into auth.users(id,email,encrypted_password) values($1,'admin@test.invalid','temporary-admin')", [accounts.admin]);
  // Auth sets trusted app metadata after inserting the user, inside its transaction.
  await sql(`update auth.users set raw_app_meta_data='{"natgold_employee":{"role":"admin"}}' where id=$1`, [accounts.admin]);
  const provision = `insert into auth.users(id,email,encrypted_password,raw_app_meta_data)
    values($1,$2,'temporary-barber',jsonb_build_object('natgold_employee',jsonb_build_object('role','barber','barber_id',$3::uuid)))`;
  await sql(provision,[accounts.barber,'barber@test.invalid',barber]);
  await sql(provision,[accounts.otherBarber,'otherbarber@test.invalid',otherProfile]);
  await sql(`insert into auth.users(id,email,encrypted_password,raw_app_meta_data)
    values($1,'nueva-recepcionista@test.invalid','temporary-reception','{"natgold_employee":{"role":"reception","barber_id":null}}')`,[accounts.newReception]);
  await denied(provision,[uid(508),'duplicate@test.invalid',barber],'23505');
  check((await sql("select id from auth.users where email='duplicate@test.invalid'")).rows.length,0,'Duplicate profile rolls back Auth record');
  await sql("insert into auth.sessions values($1,$2,now()-interval '1 hour'),($3,$4,now())",[firstSession,accounts.admin,developerSession,accounts.superadmin]);
  await as('superadmin', async () => {
    await sql('select public.authorize_panel_provisioning()');
    const team = await value('select public.get_panel_team() as value');
    check(team.members.find(member => member.id === accounts.admin).password_pending,true);
    check(team.members.find(member => member.id === accounts.barber).barber_id,barber);
    const receptionist = team.members.find(member => member.id === accounts.newReception);
    check([receptionist.team_role,receptionist.barber_id,receptionist.password_pending],['reception',null,true],'Reception can be provisioned without a barber profile');
    check(JSON.stringify(team).includes('temporary'),false,'Team listing never returns credentials');
  }, developerSession);
  await as('newReception', async () => {
    const access = await value('select public.get_panel_access() as value');
    check(access.password_state,'change_required');
    await denied('select public.get_basic_catalog()');
  });
  await as('admin', async () => {
    const access = await value('select public.get_panel_access() as value');
    check(access.password_state,'change_required'); check(access.role,null);
    await denied('select public.authorize_panel_provisioning()');
    await denied('select public.get_panel_team()');
    await denied('select public.get_mvp_commission_ledger($1,$2)',[today,today]);
  }, firstSession);
  await db.exec('reset role');
  await sql("update auth.users set encrypted_password='newly-encrypted-temporary-hash' where id=$1",[accounts.admin]);
  await as('admin', async () => {
    check((await value('select public.get_panel_access() as value')).password_state,'change_required','Re-encryption does not activate the temporary password');
  }, firstSession);
  await db.exec('reset role');
  await sql("update auth.users set encrypted_password='chosen-admin',recovery_token='' where id=$1",[accounts.admin]);
  await sql('insert into auth.sessions values($1,$2,clock_timestamp())',[nextSession,accounts.admin]);
  await as('admin', async () => {
    check((await value('select public.get_panel_access() as value')).password_state,'sign_in_again');
    await denied('select public.get_panel_team()');
  }, firstSession);
  await as('admin', async () => {
    check((await value('select public.get_panel_access() as value')).role,'admin');
    await sql('select public.authorize_panel_provisioning()');
    await denied("select public.save_panel_team_member('superadmin@test.invalid','none')");
    await denied("select public.save_panel_team_member('outsider@test.invalid','superadmin')");
    await denied("select public.save_panel_team_member('admin@test.invalid','none')",[],'22023');
    await denied("select public.save_panel_module('advanced_sales',true)");
    await sql("select public.save_panel_team_member('outsider@test.invalid','reception')");
  }, nextSession);

  const checkout = `select public.record_mvp_order($1,null,'cash','unknown',false,
    jsonb_build_array(jsonb_build_object('service_id',0,'barber_id',$2::text,'amount',$3::numeric))) as value`;
  let paidLine;
  const receptionTotals = await as('reception', async () => {
    const initial = await value('select public.get_my_checkout_activity($1,$2) as value',[today,today]);
    const catalog = await value('select public.get_mvp_checkout_catalog() as value');
    check(catalog.barbers[0].commission_percent,null,'Reception cannot see the commission rate');
    const sale = await value(checkout,[uid(510),barber,20]);
    paidLine = sale.lines[0].id;
    check(sale.lines[0].commission_amount,null,'Reception receipt hides commissions');
    check((await value(checkout,[uid(510),barber,20])).id,sale.id,'Checkout retry returns the same sale');
    await denied(checkout,[uid(511),barber,1]);
    await denied('select public.get_mvp_orders($1,$2)',[today,today]);
    await denied('select public.get_my_barber_activity($1,$2)',[today,today]);
    await denied('select public.get_panel_team()');
    await denied('select public.authorize_panel_provisioning()');
    const activity = await value('select public.get_my_checkout_activity($1,$2) as value',[today,today]);
    check(activity.visits,initial.visits+1); check(activity.collected,initial.collected+20);
    return activity;
  });
  await as('outsider', async () => {
    check((await value('select public.get_my_checkout_activity($1,$2) as value',[today,today])).collected,0,'Other receptionist cannot see those receipts');
    await value(checkout,[uid(512),otherProfile,20]);
  });
  await as('reception', async () => {
    check(await value('select public.get_my_checkout_activity($1,$2) as value',[today,today]),receptionTotals);
  });
  await as('admin', async () => {
    const payment = await value('select public.record_mvp_settlement($1,$2,$3,null) as value',[uid(513),barber,[paidLine]]);
    check(payment.amount,8);
    await value('select public.record_mvp_settlement($1,$2,$3,null) as value',[uid(514),barber,[historical]]);
  }, nextSession);

  const barberSession = uid(515);
  await db.exec('reset role');
  await sql("update auth.users set encrypted_password='chosen-barber',recovery_token='' where id=$1",[accounts.barber]);
  await sql('insert into auth.sessions values($1,$2,clock_timestamp())',[barberSession,accounts.barber]);
  await as('barber', async () => {
    const access = await value('select public.get_panel_access() as value');
    check(Object.keys(access.modules).filter(key => access.modules[key]),['my_barber_activity']);
    const report = await value('select public.get_my_barber_activity($1,$2) as value',[today,today]);
    check(report.services,2); check(report.generated,16); check(report.paid,24); check(report.pending,0);
    check(report.lines.some(line => line.status==='voided_paid'),true);
    check(report.lines.some(line => line.commission===10),false,'Other barber commissions are excluded');
    check(JSON.stringify(report).includes('client'),false,'Personal report does not include customer data');
    await denied('select public.get_mvp_commission_ledger($1,$2,$3)',[today,today,otherProfile]);
    await denied('select public.get_my_checkout_activity($1,$2)',[today,today]);
    await denied('select public.search_basic_clients()');
    await denied('select * from public.panel_members');
  }, barberSession);
  await as('admin', async () => { await sql("select public.save_panel_team_member('barber@test.invalid','none')"); }, nextSession);
  await as('barber', async () => { await denied('select public.get_my_barber_activity($1,$2)',[today,today]); }, barberSession);
  // Upgrade to the single operational panel, keeping history and employee roles.
  await db.exec('reset role');
  accounts.legacyOwner=uid(800);
  await sql("insert into auth.users(id,email,encrypted_password) values($1,'propietario-anterior@test.invalid','existing-hash')",[accounts.legacyOwner]);
  await sql("insert into public.panel_members(user_id,role) values($1,'owner')",[accounts.legacyOwner]);
  const operationalMigration=await readFile(new URL('../panel-administracion.sql',import.meta.url),'utf8');
  await db.exec(operationalMigration);
  const checkoutDefinition=await value("select pg_get_functiondef('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)'::regprocedure) as value");
  await db.exec(operationalMigration);
  check(await value("select pg_get_functiondef('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)'::regprocedure) as value"),checkoutDefinition,'Reapplying the upgrade does not rewrite checkout logic again');
  check(await value('select encrypted_password as value from auth.users where id=$1',[accounts.legacyOwner]),'existing-hash','Upgrade preserves the existing password');
  await as('legacyOwner',async()=>{
    const access=await value('select public.get_panel_access() as value');
    check(access.role,'admin','Paid owner upgrades to the existing administrator role');
    check(access.modules.daily_operation,true); check(access.modules.advanced_analytics,false); check(access.modules.basic_dashboard,false);
  });
  let baseline;
  await as('admin',async()=>{
    baseline=await value('select public.get_daily_operation($1) as value',[today]);
    await denied(record,[uid(801),10,'other','new',null,null,false]);
    await denied('select public.get_basic_impact($1,$2)',[today,today]);
    await denied('select public.get_panel_dashboard($1::date,$1::date,$1::date-1,$1::date-1)',[today]);
    await denied("select public.get_daily_operation('infinity'::date)",[],'22023');
    await denied('select public.get_daily_operation($1::date+1)',[today],'22023');
    const order=await value(checkout,[uid(810),barber,20]);
    const current=await value('select public.get_daily_operation($1) as value',[today]);
    check(current.revenue,baseline.revenue+20); check(current.commissions,baseline.commissions+8);
    check(current.after_commissions,baseline.after_commissions+12,'Daily remaining subtracts the automatic commission');
    check(current.services,baseline.services+1); check(current.visits,baseline.visits+1);
    check(current.pending_commissions,baseline.pending_commissions+8);
    check(current.by_payment.find(p=>p.payment_method==='cash').amount,
      (baseline.by_payment.find(p=>p.payment_method==='cash')?.amount||0)+20);
    const payment=await value('select public.record_mvp_settlement($1,$2,$3,null) as value',[uid(811),barber,[order.lines[0].id]]);
    check(payment.amount,8);
    await value('select public.record_mvp_settlement($1,$2,$3,null) as value',[uid(811),barber,[order.lines[0].id]]);
    const settled=await value('select public.get_daily_operation($1) as value',[today]);
    check(settled.after_commissions,current.after_commissions,'Paying a generated commission never subtracts it twice');
    check(settled.paid_to_team,baseline.paid_to_team+8); check(settled.pending_commissions,baseline.pending_commissions);
    await sql("select public.void_mvp_order($1,'Prueba de anulación')",[uid(810)]);
    const canceled=await value('select public.get_daily_operation($1) as value',[today]);
    check(canceled.revenue,baseline.revenue); check(canceled.commissions,baseline.commissions);
    check(canceled.paid_to_team,baseline.paid_to_team+8,'Paid cash remains recorded after a sale is voided');
    const beforeYesterday=await value('select public.get_daily_operation($1::date-1) as value',[today]);
    await value(`select public.record_mvp_order($1,null,'card','unknown',false,jsonb_build_array(
      jsonb_build_object('service_id',0,'barber_id',$2::text,'amount',20),
      jsonb_build_object('service_id',0,'barber_id',$2::text,'amount',10))) as value`,[uid(812),barber]);
    const multi=await value('select public.get_daily_operation($1) as value',[today]);
    check(multi.services,baseline.services+2); check(multi.visits,baseline.visits+1,'Multiple service lines count as one attention');
    check(multi.revenue,baseline.revenue+30); check(multi.commissions,baseline.commissions+12);
    check(multi.by_barber.find(b=>b.id===barber).services,(baseline.by_barber.find(b=>b.id===barber)?.services||0)+2);
    check(multi.recent_orders.some(o=>o.id===uid(812) && o.amount===30),true);
    await denied("select public.save_panel_module('daily_operation',false)");
    // Move the checkout to the previous local day, although its UTC date is today.
    await db.exec('reset role');
    await sql("update public.mvp_sales set created_at=$1::date::timestamp at time zone 'America/Guayaquil'-interval '1 second' where order_id=$2",[today,uid(812)]);
    await as('admin',async()=>{
      const localDay=await value('select public.get_daily_operation($1) as value',[today]);
      check(localDay.revenue,baseline.revenue,'Day boundaries use the shop timezone');
      const previous=await value('select public.get_daily_operation($1::date-1) as value',[today]);
      check(previous.revenue,beforeYesterday.revenue+30);
      check(previous.pending_commissions,localDay.pending_commissions,'Pending amounts are current totals regardless of the selected day');
    },nextSession);
  },nextSession);
  for(const restricted of ['reception','outsider','owner','barber','anon']) {
    await as(restricted,async()=>{await denied('select public.get_daily_operation($1)',[today]);},restricted==='barber'?barberSession:null);
  }
  await as('superadmin',async()=>{
    check(typeof await value('select public.get_daily_operation($1) as value',[today]),'object');
    await denied("select public.save_panel_team_member('outsider@test.invalid','owner')",[],'22023');
    const known=(await sql("select id from public.search_mvp_clients('Cliente Uno') limit 1")).rows[0];
    const c=await value('select public.get_gold_campaign_console() as value');
    await sql('select public.approve_gold_campaign($1)',[c.revision]);
    const goldOrder=await value(`select public.record_mvp_order($1,$2,'cash','instagram',true,jsonb_build_array(
      jsonb_build_object('service_id',0,'barber_id',$3::text,'amount',0),
      jsonb_build_object('service_id',0,'barber_id',$3::text,'amount',20))) as value`,[uid(813),known.id,barber]);
    check(goldOrder.channel,'instagram'); check(goldOrder.lines.filter(l=>l.gold_eligible).length,1);
    check(goldOrder.lines.find(l=>l.gold_eligible).amount,20,'Campaign uses a paid line when the first service is free');
    check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,1);
    await sql('select public.confirm_basic_gold_visit($1)',[uid(813)]);
    check((await value('select public.get_basic_gold_campaign() as value')).valid_visits,1,'History accepts the checkout ID without duplicating participation');
  },developerSession);
  await db.exec('reset role');
  const directorySql=await readFile(new URL('../usuarios-y-roles.sql',import.meta.url),'utf8');
  await db.exec(directorySql);
  await db.exec(directorySql);
  check(await value('select rol as value from public.usuarios_y_roles where uid=$1',[accounts.superadmin]),'superadmin','Directory uses the developer membership first');
  check(await value('select rol as value from public.usuarios_y_roles where uid=$1',[accounts.legacyOwner]),'admin');
  check(await value('select rol as value from public.usuarios_y_roles where uid=$1',[accounts.reception]),'reception');
  check(await value('select rol as value from public.usuarios_y_roles where uid=$1',[accounts.barber]),'sin_acceso','Revoked accounts appear without panel access');
  check(await value('select barbero as value from public.usuarios_y_roles where uid=$1',[accounts.otherBarber]),'Otro barbero');
  await sql("insert into public.panel_members(user_id,role) values($1,'reception')",[accounts.barber]);
  check(await value('select rol as value from public.usuarios_y_roles where uid=$1',[accounts.barber]),'reception','Directory reflects role changes immediately without metadata copies');
  for(const role of ['anon','admin','reception']) {
    await as(role,async()=>{await denied('select * from public.usuarios_y_roles');},role==='admin'?nextSession:null);
  }
  await db.exec('reset role');
  const salesMigration=await readFile(new URL('../panel-ventas.sql',import.meta.url),'utf8');
  await db.exec(salesMigration); await db.exec(salesMigration);
  const dashboard='select public.get_sales_dashboard($1,$2,null,null,null,null,0,20,\'newest\') as value';
  await as('admin',async()=>{
    check(await value("select public.panel_can('extended_sales_analysis') as value"),false,'Daily sales package is the default');
    await denied(dashboard,['2000-01-01',today]);
    await denied('select public.get_mvp_orders($1,$2)',['2000-01-01',today]);
    await denied('select public.get_mvp_dashboard($1,$2)',['2000-01-01',today]);
    await denied('select public.get_mvp_sales($1,$2)',['2000-01-01',today]);
    await denied(dashboard,[null,null],'22023');
    await denied(dashboard,['infinity','infinity'],'22023');
    await denied(dashboard,[today,'2999-01-01'],'22023');
    check(typeof await value(dashboard,[today,today]),'object');
    const customer=(await sql("select id from public.search_mvp_clients('Cliente Uno') limit 1")).rows[0];
    check(Array.isArray((await sql('select public.get_mvp_sales(null,null,null,$1)',[customer.id])).rows),true,'Individual customer history retains its full date scope');
    await denied('select public.sales_analysis_range($1,$2,null,null,null,null)',[today,today]);
  },nextSession);
  for(const restricted of ['anon','reception','barber','outsider']) await as(restricted,async()=>{
    await denied(dashboard,[today,today]);
  },restricted==='barber'?barberSession:null);
  await as('superadmin',async()=>{
    check(typeof await value(dashboard,['2000-01-01',today]),'object','Developer can inspect extended periods');
  },developerSession);

  // Synthetic row-level fixture, NOT a historical Excel import or demo data.
  // Reproduces the supplied accounting case entirely from individual checkouts.
  const fixtureDay='2026-12-10';
  const fixtureBarbers=[uid(901),uid(902),uid(903)];
  const services={};
  await as('superadmin',async()=>{
    for(const [i,name] of ['Darling','Aaron','Iker'].entries()) await sql('select public.save_mvp_barber($1,$2,true,50)',[fixtureBarbers[i],name]);
    for(const [slug,name,price,kind,percent] of [['test-premium','Premium prueba',8,'service',0],['test-plus','Plus prueba',7,'service',0],['test-cejas','Cejas prueba',1,'service',0],['test-producto','Producto prueba',3,'product',10]]) {
      const item=await value('select public.save_mvp_catalog_item(null,$1,$2,30,true,$3,$4,$5) as value',[slug,name,price,kind,percent]);
      services[slug]=item.id;
    }
  },developerSession);
  const fixtureOrders=[];
  const fixtureCheckout='select public.record_mvp_checkout($1,null,$2,\'walk_in\',false,$3::jsonb,$4) as value';
  await as('admin',async()=>{
    for(let i=0;i<15;i++) {
      const b=i<10?0:i<13?1:2;
      const premium=i<6 || i===10 || i===11 || i===13;
      const amount=i<9?7:i===9?8:i<12?10:8;
      const lines=[{service_id:services[premium?'test-premium':'test-plus'],barber_id:fixtureBarbers[b],amount}];
      if(i<2) lines.push({service_id:services['test-cejas'],barber_id:fixtureBarbers[b],amount:1});
      if(i===10) lines.push({service_id:services['test-producto'],barber_id:fixtureBarbers[b],amount:3});
      const args=[uid(920+i),i>=13?'transfer':'cash',JSON.stringify(lines),i===0?1:0];
      const order=await value(fixtureCheckout,args); fixtureOrders.push(order);
      if(i===10) {
        check(order.lines.find(l=>l.item_kind==='product').commission_amount,.3,'Product uses its catalog commission snapshot');
        check(await value(fixtureCheckout,args),order,'Retry includes tip in the idempotency contract');
        await denied(fixtureCheckout,[...args.slice(0,3),1],'40001');
      }
    }
    await denied(fixtureCheckout,[uid(940),'cash',JSON.stringify([{service_id:0,barber_id:fixtureBarbers[0],amount:1}]),-.01],'22023');
  },nextSession);
  await db.exec('reset role');
  // Test-only timestamps let this case coexist with other database checks.
  for(const [i,order] of fixtureOrders.entries()) {
    await sql("update public.mvp_sales set created_at=($2::date::timestamp+interval '9 hours'+$3*interval '20 minutes') at time zone 'America/Guayaquil' where order_id=$1",[order.id,fixtureDay,i]);
  }
  const fixtureDashboard=`select public.get_sales_dashboard($1,$1,$2,null,null,null,0,20,'newest') as value`;
  // Restrict via the unique fixture service prefix without using a client fixture.
  const fixtureQuery=`select public.get_sales_dashboard($1,$1,null,null,null,'prueba',0,20,'newest') as value`;
  await as('admin',async()=>{
    const data=await value(fixtureQuery,[fixtureDay]); const s=data.current;
    check([s.revenue,s.service_revenue,s.product_revenue,s.service_commissions,s.product_commissions,s.commissions,s.balance,s.tips,s.visits,s.average_ticket],
      [120,117,3,58.5,.3,58.8,61.2,1,15,8],'Totals come from line snapshots; tips are excluded from revenue');
    check(s.by_service.filter(x=>['Premium prueba','Plus prueba'].includes(x.name)).reduce((a,x)=>a+x.revenue,0),115);
    check(s.by_service.find(x=>x.name==='Cejas prueba').revenue,2);
    check(s.by_service.find(x=>x.name==='Premium prueba').quantity,9);
    check(s.by_service.find(x=>x.name==='Plus prueba').quantity,6);
    check(s.by_service.find(x=>x.name==='Cejas prueba').quantity,2);
    check(s.by_payment.map(p=>[p.payment_method,p.revenue]),[['cash',104],['transfer',16]]);
    check(s.by_barber.map(b=>[b.name,b.visits,b.revenue,b.commissions]),[['Darling',10,73,36.5],['Aaron',3,31,14.3],['Iker',2,16,8]]);
    check(s.series.reduce((a,b)=>a+b.revenue,0),120,'Chart and KPIs share selection');
    check(data.register.orders.reduce((a,o)=>a+o.amount,0),120,'Register and KPIs share selection');
    check(s.missing_tips,0); check(s.unidentified_visits,15);
    check(s.missing_commissions,0);
    const home=await value('select public.get_daily_operation($1) as value',[fixtureDay]);
    check(home.by_barber.filter(b=>fixtureBarbers.includes(b.id)).reduce((a,b)=>a+b.services,0),17,'Home service count excludes products without losing their revenue');
    const filtered=await value(fixtureDashboard,[fixtureDay,fixtureBarbers[1]]);
    check([filtered.current.revenue,filtered.current.visits,filtered.register.total],[31,3,3]);
    const combined=await value("select public.get_sales_dashboard($1,$1,$2,$3,'cash',null,0,20,'highest') as value",[fixtureDay,fixtureBarbers[1],services['test-producto']]);
    check([combined.current.revenue,combined.current.visits,combined.register.orders[0].amount],[13,1,13],'Combined filters include the complete checkout exactly once');
    const sorted=await value("select public.get_sales_dashboard($1,$1,null,null,null,'prueba',0,2,'highest') as value",[fixtureDay]);
    check(sorted.register.orders.map(o=>o.amount),[13,10],'Ordering is applied before pagination');
    const empty=await value("select public.get_sales_dashboard($1,$1,null,null,null,'no-such-fixture',0,20,'newest') as value",[fixtureDay]);
    check([empty.current.revenue,empty.current.average_ticket,empty.register.total],[0,0,0]);
    const product=fixtureOrders[10].lines.find(l=>l.item_kind==='product');
    await sql('select public.save_mvp_catalog_item($1,\'test-producto\',\'Producto renombrado\',30,true,10,\'product\',20)',[services['test-producto']]);
    const snapshot=await value(fixtureDashboard,[fixtureDay,fixtureBarbers[1]]);
    check(snapshot.current.product_commissions,.3,'Catalog changes do not rewrite commissions');
    check(snapshot.current.product_revenue,3,'Catalog changes do not rewrite prices');
    await denied('select public.save_mvp_catalog_item($1,\'test-producto\',\'Producto\',30,true,10,\'service\',0)',[services['test-producto']],'22023');
    const ledger=await value('select public.get_mvp_commission_ledger($1,$1,$2) as value',[fixtureDay,fixtureBarbers[1]]);
    check(ledger.lines.find(l=>l.id===product.id).commission_amount,.3,'Product commissions flow into the payout ledger');
    await sql('select public.void_mvp_order($1,\'Prueba de anulación\')',[fixtureOrders[0].id]);
    const voided=await value(fixtureDashboard,[fixtureDay,fixtureBarbers[0]]);
    check([voided.current.revenue,voided.current.visits,voided.current.tips,voided.register.total],[65,9,0,10],'Voiding excludes the checkout and its tip, preserves register trace');
  },nextSession);
  await as('reception',async()=>{
    const catalog=await value('select public.get_mvp_checkout_catalog() as value');
    check(catalog.services.find(s=>s.id===services['test-producto']).product_commission_percent,null,'Reception cannot see product commission rules');
    await denied('select product_commission_percent from public.mvp_services');
    check((await sql('select id,name,item_kind from public.mvp_services')).rows.length>0,true,'Reception retains readable service metadata');
    const lines=JSON.stringify([{service_id:services['test-producto'],barber_id:fixtureBarbers[0],amount:10}]);
    const order=await value(fixtureCheckout,[uid(950),'cash',lines,2]);
    check(order.commission_amount,null); check(order.tip,2); check(order.lines[0].item_kind,'product');
    await denied('select public.save_panel_module(\'extended_sales_analysis\',true)');
  });
  await as('superadmin',async()=>{
    await sql("select public.save_panel_module('extended_sales_analysis',true)");
  },developerSession);
  await as('admin',async()=>{
    check(typeof await value(dashboard,['2000-01-01',today]),'object','Future entitlement unlocks extended periods without code changes');
  },nextSession);
  await db.exec('reset role'); await db.exec(salesMigration);
  await as('admin',async()=>{check(await value("select public.panel_can('extended_sales_analysis') as value"),true,'Reapplying does not reset the purchased entitlement');},nextSession);
  console.log(`Panel: ${checks} checks passed.`);
} catch (error) {
  console.error('Panel test failed:', error.message, error.code || '', error.where || '', error.query?.slice(0,500) || '');
  process.exitCode = 1;
} finally { await db.close(); }
