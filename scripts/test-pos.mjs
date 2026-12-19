import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();let checks=0;const sql=(s,args=[])=>db.query(s,args);
const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const uid=n=>`20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
async function as(n,fn){await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[n?uid(n):'']);await db.exec('set role '+(n?'authenticated':'anon'));return fn();}
async function denied(s,args=[],code='42501'){await assert.rejects(sql(s,args),e=>e.code===code,s);checks++;}
try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  for(const file of ['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql','panel-operaciones.sql',
    'panel-configuracion.sql','panel-fidelidad.sql','panel-campanas.sql','panel-reportes.sql','panel-basico.sql','panel-oro-canales.sql',
    'panel-equipo.sql','panel-administracion.sql','panel-ventas.sql'])await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  for(const n of [1,2,3])await sql('insert into auth.users(id,email) values($1,$2)',[uid(n),`user${n}@test.invalid`]);
  await sql('insert into public.campaign_owners values($1)',[uid(1)]);
  await sql('insert into public.reception_staff values($1),($2)',[uid(2),uid(3)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50),($2,'Aaron',40)",[uid(10),uid(11)]);
  await sql("insert into public.mvp_services(id,slug,name,duration_minutes,price) values(50,'corte-plus','Corte Plus',35,null)");
  await sql("insert into public.mvp_services(id,slug,name,duration_minutes,price) values(51,'barba-corte-anterior','Corte + barba normal',45,9)");
  await sql(`insert into public.mvp_sales(id,service_id,service_name,barber_id,barber_name,amount,payment_method,channel,commission_percent,commission_amount)
    values($1,50,'Corte histórico',$2,'Darling',10,'cash','unknown',50,5)`,[uid(20),uid(10)]);
  if(process.env.NATGOLD_POS_DEBUG)await writeFile('.test-artifacts/pos-core-order.sql',await value("select pg_get_functiondef('public.record_mvp_order(uuid,uuid,text,text,boolean,jsonb)'::regprocedure) as value"));
  const migration=await readFile(new URL('../panel-caja-rapida.sql',import.meta.url),'utf8');
  const signatures=['record_mvp_order(uuid,uuid,text,text,boolean,jsonb)',
    'record_mvp_sale(uuid,integer,uuid,numeric,text,text,uuid,text,boolean)','mvp_order_summary(uuid,boolean)'];
  const originalDefinitions=await Promise.all(signatures.map(signature=>value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signature])));
  const unknownDefinition=originalDefinitions[0].replace("'Barber must be active'","'Custom barber validation'");
  await db.exec(unknownDefinition);
  await assert.rejects(db.exec(migration),e=>e.code==='P0001'&&e.message.includes('barbero de la orden')
    &&e.detail.includes(signatures[0])&&e.hint.includes('pg_get_functiondef'));checks++;
  await db.exec('rollback');
  check(await value("select exists(select from information_schema.columns where table_schema='public' and table_name='mvp_services' and column_name='pos_key') as value"),false,'Unknown guards roll back the whole migration, including catalog columns');
  check(await value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signatures[0]]),unknownDefinition,'Unknown business logic is not replaced');
  const variants=[['original',s=>s],['reformatted',s=>s.replace(/\r/g,'').replace(/^ +/gm,'\t').replace(/ = /g,'=').replace(/, /g,',')],
    ['CRLF',s=>s.replace(/\r/g,'').replace(/^ +/gm,'      ').replace(/\n/g,'\r\n')],
    ['uppercase',s=>s.replace(/\b(if|then|end|perform|select|from|where|and|or|not|is|null|using|errcode|for|share|into|begin|raise|exception|round|coalesce|public)\b/g,s=>s.toUpperCase())]];
  // Test the failing upgrade before testing the new checkout: remote SQL editors need not preserve indentation.
  for(const [label,format] of variants){
    for(const definition of originalDefinitions)await db.exec(format(definition));
    await db.exec(migration);
    const installed=await Promise.all(signatures.map(signature=>value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signature])));
    check(installed[0].includes('pos_validate_seller')&&installed[0].includes('pos_validate_price'),true,`${label}: both order validators are installed`);
    check(installed[0].includes('require_operational_gold_campaign')&&installed[0].includes('original_staff')&&installed[0].includes('item_kind'),true,`${label}: campaign, access and product guards remain`);
    check(installed[1].includes('coalesce(barber.commission_percent,0)'),true,`${label}: products without a seller have zero commission`);
    check(installed[2].includes("'cash_received'")&&installed[2].includes("'tip'")&&installed[2].includes("'time_recorded'"),true,`${label}: receipt preserves historical metadata`);
    await db.exec(migration);
    check(await Promise.all(signatures.map(signature=>value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signature]))),installed,`${label}: reapplying does not rewrite functions`);
  }
  const priceOnly=originalDefinitions[0].replace(/if line\.promotion_id is null and not owner_access and configured is distinct from line\.amount then\s+raise exception 'Use the configured price' using errcode = '42501';\s+end if;/,
    'if line.promotion_id is null then perform public.pos_validate_price(line.service_id,line.barber_id,line.amount,configured); end if;');
  assert.notEqual(priceOnly,originalDefinitions[0]);await db.exec(priceOnly);await db.exec(migration);
  check((await value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signatures[0]])).includes('pos_validate_seller'),true,'A preexisting price validator does not skip the seller upgrade');
  const sellerOnly=originalDefinitions[1].replace(/if service.id is null or barber.id is null then/,
    'perform public.pos_validate_seller(p_service_id,p_barber_id); if service.id is null then');
  assert.notEqual(sellerOnly,originalDefinitions[1]);await db.exec(sellerOnly);await db.exec(migration);
  check((await value('select pg_get_functiondef($1::regprocedure) as value',['public.'+signatures[1]])).includes('coalesce(barber.commission_percent,0)'),true,'A preexisting seller validator does not skip the commission upgrade');
  check(Number(await value('select amount as value from public.mvp_sales where id=$1',[uid(20)])),10);
  check(Number(await value('select commission_amount as value from public.mvp_sales where id=$1',[uid(20)])),5,'Historical snapshots are unchanged');
  check(await value("select count(*)::int as value from public.mvp_services where lower(name)='corte plus'"),1);
  check(await value("select price as value from public.mvp_services where id=50"),null,'No fixed service price is introduced');
  check(await value("select count(*)::int as value from public.mvp_services where name='Corte + barba normal'"),1,'Alias matching handles punctuation without duplicating the service');
  check(Number(await value("select price as value from public.mvp_services where id=51")),9,'Existing package tariff is preserved');
  check(await value("select active as value from public.mvp_services where pos_key='corte-vip'"),false,'Conflicting VIP stays pending');
  const ids={};for(const r of (await sql('select id,pos_key from public.mvp_services where pos_key is not null')).rows)ids[r.pos_key]=r.id;
  const line=(key,amount,barber=uid(10),extra={})=>({service_id:ids[key],barber_id:barber,amount,promotion_id:null,choices:{},note:'',as_extra:false,...extra});
  const record=`select public.record_pos_checkout($1,null,$2,'unknown',false,$3::jsonb,$4,$5,null,null,$6,$7) as value`;
  let saleNumber=100;
  const checkout=(lines,{tip=0,received=null,method='cash',draft=null,revision=null,id=uid(saleNumber++)}={})=>
    value(record,[id,method,JSON.stringify(lines),tip,received,draft,revision]);
  await as(2,async()=>{
    const catalog=await value('select public.get_pos_catalog() as value');check(catalog.pos_ready,true);
    check(catalog.services.find(s=>s.id===ids.cafe).seller_required,false);
    check(catalog.services.find(s=>s.id===50).seller_required,true);
    check(catalog.services.every(s=>s.product_commission_percent===null),true,'Reception never receives product commission percentages');
    const a=await checkout([line('corte-plus',5,uid(10),{choices:{drink:'water'}})],{received:10});
    check([a.amount,a.cash_received,a.cash_change],[5,10,5],'A: service checkout and cash change');
    check(a.lines[0].combo_details.included.some(i=>i.key==='water'),true);
    const b=await checkout([line('classic-men',5,uid(11)),line('lavado-capilar',1.5,uid(11)),line('cafe',.75,null)],{received:10});
    check([b.amount,b.lines.length,b.cash_change],[7.25,3,2.75],'B: mixed checkout');check(b.commission_amount,null);
    const c=await checkout([line('cafe',.75,null),line('cafe',.75,null),line('capuchino',2,null)],{received:5});
    check([c.amount,c.lines.length],[3.5,3],'C: product-only sale needs no barber when commission is zero');
    const combo=line('corte-premium',8,uid(10),{choices:{finish:'brows',drink:'coffee'}});
    const d=await checkout([combo],{received:10,tip:1});check([d.amount,d.tip,d.cash_change,d.lines.length],[8,1,1,1],'D: combo choices are not additional sales');
    check(d.lines[0].combo_details.included.some(i=>i.key==='wash'),true);
    await assert.rejects(checkout([combo,line('lavado-capilar',1.5)],{received:10}),e=>e.code==='22023');checks++;
    const paidExtra=await checkout([combo,line('lavado-capilar',1.5,uid(10),{as_extra:true})],{received:10});check(paidExtra.amount,9.5);
    await assert.rejects(checkout([line('corte-premium',8,uid(10),{choices:{drink:'coffee'}})],{received:10}),e=>e.code==='22023');checks++;
    const e=await checkout([line('decoloracion-mechas',45)],{received:50});check(e.amount,45,'E: applied variable price is a snapshot');
    await assert.rejects(checkout([line('decoloracion-mechas',30)],{received:50}),e=>e.code==='42501');checks++;
    await assert.rejects(checkout([line('classic-men',5)],{received:4}),e=>e.code==='22023');checks++;
    await assert.rejects(checkout([line('classic-men',5,null)],{received:10}),e=>e.code==='22023');checks++;
    await assert.rejects(checkout([line('cafe',.5,null)],{received:1}),e=>e.code==='42501');checks++;
    const before=await value("select public.get_my_checkout_activity((now() at time zone 'America/Guayaquil')::date,(now() at time zone 'America/Guayaquil')::date) as value");
    const payload={client:null,lines:[{id:'draft-line',serviceId:50,amount:'5',quantity:1,choices:{drink:'water'}}],barberId:uid(10)};
    const draft=await value("select public.save_pos_draft($1,null,'pending',$2::jsonb) as value",[uid(200),JSON.stringify(payload)]);
    await denied("select public.save_pos_draft($1,null,'draft',$2::jsonb)",[uid(201),JSON.stringify({...payload,lines:[{...payload.lines[0],amount:5}]})],'22023');
    check(draft.revision,1);check((await value('select public.get_pos_drafts() as value')).drafts.length,1);
    check(await value("select public.save_pos_draft($1,null,'pending',$2::jsonb) as value",[draft.id,JSON.stringify(payload)]),draft,'A lost draft confirmation can be retried without duplication');
    check(await value("select public.get_my_checkout_activity((now() at time zone 'America/Guayaquil')::date,(now() at time zone 'America/Guayaquil')::date) as value"),before,'Drafts generate no revenue or commission');
    await denied("select public.save_pos_draft($1,0,'draft',$2::jsonb)",[draft.id,JSON.stringify(payload)],'40001');
    const f=await checkout([line('classic-men',5)],{received:10,draft:draft.id,revision:1,id:uid(210)});
    check((await value('select public.get_pos_drafts() as value')).drafts.length,0,'F: successful checkout closes its draft atomically');
    const retry=await checkout([line('classic-men',5)],{received:10,draft:draft.id,revision:1,id:uid(210)});check(retry,f,'Retry succeeds after the draft has disappeared');
    check(await value('select public.find_pos_order($1) as value',[f.id]),f,'The cashier can resolve a lost confirmation by its exact identifier');
    await assert.rejects(checkout([line('classic-men',5)],{received:20,draft:draft.id,revision:1,id:uid(210)}),e=>e.code==='40001');checks++;
    await assert.rejects(checkout([line('classic-men',5)],{received:10,draft:draft.id,revision:1}),e=>e.code==='42501');checks++;
    const next=await value("select public.save_pos_draft($1,null,'draft',$2::jsonb) as value",[uid(220),JSON.stringify(payload)]);
    const changed={...payload,barberId:uid(11)};
    const updated=await value("select public.save_pos_draft($1,1,'draft',$2::jsonb) as value",[next.id,JSON.stringify(changed)]);
    check(updated.revision,2);
    check(await value("select public.save_pos_draft($1,1,'draft',$2::jsonb) as value",[next.id,JSON.stringify(changed)]),updated,'Updating a draft also supports an immutable retry');
    await as(3,async()=>{
      await denied('select public.find_pos_order($1)',[f.id]);
      check((await value('select public.get_pos_drafts() as value')).drafts.length,0);
      await denied('select public.delete_pos_draft($1,1)',[next.id],'40001');
      await denied("select public.save_pos_draft($1,1,'draft',$2::jsonb)",[next.id,JSON.stringify(payload)]);
      await assert.rejects(checkout([line('classic-men',5)],{received:10,draft:next.id,revision:1}),e=>e.code==='42501');checks++;
    });
  });
  await as(1,async()=>{
    const ledger=await value("select public.get_mvp_commission_ledger((now() at time zone 'America/Guayaquil')::date,(now() at time zone 'America/Guayaquil')::date,$1) as value",[uid(10)]);
    check(ledger.lines.some(l=>l.combo_details?.choices?.finish==='brows'&&l.commission_amount===4),true,'Combo commission is computed once');
    const items=await value('select public.get_pos_catalog() as value');check(items.services.find(i=>i.pos_key==='decoloracion-mechas').price,null);
    check(items.services.find(i=>i.pos_key==='decoloracion-mechas').reference_price,40);
    const rows=await value('select public.get_pos_recent_orders() as value');check(rows.length>0,true);
    const saved=await value(`select public.save_pos_catalog_item($1,'cafe','Café',0,true,4.99,'product',10,'drinks','fixed',.75,null,true,null) as value`,[ids.cafe]);
    check([saved.price,saved.price_mode,saved.product_commission_percent],[4.99,'fixed',10]);
  });
  await as(2,async()=>{
    const catalog=await value('select public.get_pos_catalog() as value');check(catalog.services.find(s=>s.id===ids.cafe).seller_required,true);
    await assert.rejects(checkout([line('cafe',4.99,null)],{received:5}),e=>e.code==='22023');checks++;
    const sale=await checkout([line('cafe',4.99)],{received:5});check(sale.amount,4.99);
    await denied(`select public.save_pos_catalog_item($1,'cafe','Café',0,true,1,'product',0,'drinks','fixed',1,null,false,null)`,[ids.cafe]);
  });
  for(const n of [0])await as(n,async()=>{await denied('select public.get_pos_catalog()');await denied('select public.get_pos_drafts()');});
  await as(2,async()=>{await denied('select * from public.pos_checkout_drafts');await denied('select public.pos_combo_snapshot(50,\'{}\')');});
  console.log(`POS: ${checks} checks passed.`);
}catch(e){console.error('POS test failed:',e.message,e.code??'',e.where??'',e.query?.slice(0,300)??'');process.exitCode=1;}
finally{await db.close();}
