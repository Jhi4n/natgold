import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
const api='https://natgold-client-test.supabase.co';let fixture,browser,page;let queue=Promise.resolve();let checks=0;
const check=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/progressive-ui-cache',server:{host:'127.0.0.1',port:4183,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
function sequential(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
try{
  fixture=await commercialFixture({progressiveClients:true});const{db,sql,value,as,configure}=fixture;
  const setReturning=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));
  const composites=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  async function prepare(mobile=false){
    const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000}});
    const session={access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(3),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:uid(3),email:'reception@test.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};
    await context.addInitScript(s=>localStorage.setItem('sb-natgold-client-test-auth-token',JSON.stringify(s)),session);page=await context.newPage();const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));
    await context.route(`${api}/**`,async route=>{const request=route.request();const path=new URL(request.url()).pathname;
      if(path.startsWith('/auth/')){await route.fulfill({json:path.includes('/token')?session:session.user});return;}
      if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
      if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
      const name=path.split('/').pop();const body=request.postDataJSON()??{};calls.push({name,body});
      if(!/^[a-z_]+$/.test(name)||Object.keys(body).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test call'}});return;}
      try{const data=await sequential(()=>as(3,async()=>{const args=Object.values(body).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);const call=`public.${name}(${Object.keys(body).map((key,i)=>`${key}=>$${i+1}`).join(',')})`;const rows=await sql(composites.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`,args);return setReturning.has(name)?rows.rows.map(r=>r.value):rows.rows[0]?.value;}));await route.fulfill({json:data??null});}
      catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message}});}
    });
    await page.goto('http://127.0.0.1:4183/?panel=1#registrar');await page.getByRole('group',{name:'Catálogo de caja',exact:true}).waitFor();return{context,errors,calls};
  }
  async function newClient(name){await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});await dialog.getByLabel('Nombre',{exact:true}).fill(name);return dialog;}
  const clientRow=async name=>sequential(async()=>{await db.exec('reset role');return value('select to_jsonb(c) as value from public.mvp_clients c where name=$1',[name]);});
  async function save(dialog,name){await dialog.getByRole('button',{name:'Guardar y continuar venta',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.locator('.quick-selected-client').getByText(name,{exact:true}).waitFor();}
  const first=await prepare();
  const customerRow=page.getByRole('region',{name:'Cliente de la venta'}),barberRow=page.getByRole('region',{name:'Barbero responsable'});
  await customerRow.waitFor();await barberRow.waitFor();const customerBox=await customerRow.boundingBox(),barberBox=await barberRow.boundingBox();check(Math.abs(customerBox.x-barberBox.x)<2,true,'Client and barber are stacked and aligned');check(barberBox.y>=customerBox.y+customerBox.height-2,true,'Barber follows the client row');
  check(await page.getByLabel('Buscar cliente por nombre o celular',{exact:true}).evaluate(el=>el.getBoundingClientRect().height>=40),true,'Search target has readable size');
  await page.getByRole('button',{name:'Darling',exact:true}).click();await page.getByRole('group',{name:'Catálogo de caja',exact:true}).getByRole('button',{name:/^Café/}).click();await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('5');
  const lookup=page.getByLabel('Buscar cliente por nombre o celular',{exact:true});await lookup.fill('Cliente con prisa');await page.getByRole('button',{name:'Registrar nuevo cliente',exact:true}).waitFor();await lookup.press('Enter');let dialog=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});check(await dialog.getByLabel('Nombre',{exact:true}).inputValue(),'Cliente con prisa','The search term is reused without typing twice');check(await dialog.locator('details').evaluate(el=>el.open),false,'Enriched registration begins collapsed');
  await save(dialog,'Cliente con prisa');let saved=await clientRow('Cliente con prisa');check(saved.phone,null);check(saved.marketing_consent,'not_asked');check(saved.field_states.phone,'not_asked');
  check(await page.locator('.quick-cart-lines>li').count(),1);check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),'5');check(await page.getByRole('button',{name:'Darling',exact:true}).getAttribute('aria-pressed'),'true');check(await page.locator('.quick-barber-card[aria-pressed=true]').count(),1);
  await page.getByRole('button',{name:'Editar ficha',exact:true}).click();dialog=page.getByRole('dialog',{name:'Editar cliente de la venta',exact:true});await dialog.getByLabel('Celular',{exact:true}).fill('0992345678');await dialog.getByLabel('Permiso para promociones',{exact:true}).selectOption('rejected');await save(dialog,'Cliente con prisa');
  let updated=await clientRow('Cliente con prisa');check(updated.id,saved.id,'Repeated visits update the same entity');check(updated.marketing_consent,'rejected');check(await page.getByRole('complementary',{name:'Sugerencia de ficha'}).count(),0);
  await page.getByRole('button',{name:'Editar ficha',exact:true}).click();dialog=page.getByRole('dialog',{name:'Editar cliente de la venta',exact:true});await dialog.getByLabel('Permiso para promociones',{exact:true}).selectOption('authorized');await dialog.getByLabel('El cliente autoriza modificar los datos existentes.',{exact:true}).check();
  await dialog.locator('summary').click();await dialog.getByLabel('Sector',{exact:true}).fill('Centro');await dialog.getByLabel('Preferencias declaradas',{exact:true}).fill('Sin fragancias');await dialog.getByLabel('Barbero preferido',{exact:true}).selectOption(uid(10));await dialog.getByLabel('El cliente autoriza modificar los datos existentes.',{exact:true}).check();await save(dialog,'Cliente con prisa');
  updated=await clientRow('Cliente con prisa');check(updated.preferences,'Sin fragancias');check(updated.marketing_consent,'authorized');
  await page.locator('.quick-customer').getByText('Contacto manual autorizado',{exact:true}).click();await page.getByRole('button',{name:'Preparar bienvenida manual',exact:true}).click();await page.getByRole('link',{name:'Abrir WhatsApp y revisar',exact:true}).waitFor();check(first.calls.some(c=>c.name==='prepare_client_welcome'),true);
  await page.getByRole('button',{name:'Editar ficha',exact:true}).click();dialog=page.getByRole('dialog',{name:'Editar cliente de la venta',exact:true});await dialog.getByLabel('Permiso para promociones',{exact:true}).selectOption('revoked');await dialog.getByLabel('El cliente autoriza modificar los datos existentes.',{exact:true}).check();await save(dialog,'Cliente con prisa');
  check((await clientRow('Cliente con prisa')).marketing_consent,'revoked');
  // A duplicate phone must offer the existing identity without creating or updating a customer.
  dialog=await newClient('Posible duplicado');await dialog.getByLabel('Celular',{exact:true}).fill('0992345678');
  const useExisting=dialog.getByRole('button',{name:'Usar ficha de Cliente con prisa',exact:true});await useExisting.waitFor();
  check(await dialog.getByRole('button',{name:'Guardar y continuar venta',exact:true}).isDisabled(),true);await useExisting.click();await dialog.waitFor({state:'hidden'});
  check(await clientRow('Posible duplicado'),undefined);check((await clientRow('Cliente con prisa')).marketing_consent,'revoked');check(await page.locator('.quick-cart-lines>li').count(),1);
  await page.locator('.quick-customer').getByText('Contacto manual autorizado',{exact:true}).evaluate(el=>{if(!el.parentElement.open)el.click();});check(await page.getByRole('button',{name:'Preparar bienvenida manual',exact:true}).isDisabled(),true);check(await page.getByRole('link',{name:'Abrir WhatsApp y revisar',exact:true}).count(),0);
  await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();check(first.errors,[]);await first.context.close();

  // A paid/trial CRM may suggest once; declining a field is retained across visits.
  await sequential(()=>configure('advanced_crm',{commercial_visible:true,activation_price:30},1800));
  await sequential(()=>as(2,async()=>{const q=await value("select public.get_commercial_trial_quote('advanced_crm') as value");await value('select public.start_commercial_trial($1,$2) as value',[q.id,uid(1801)]);}));
  const second=await prepare(true);dialog=await newClient('Cliente reservado');await dialog.getByLabel('Prefiere no compartirlo',{exact:true}).check();await dialog.screenshot({path:'.test-artifacts/progressive-clients-mobile.png'});await save(dialog,'Cliente reservado');
  saved=await clientRow('Cliente reservado');check(saved.phone,null);check(saved.field_states.phone,'declined');
  const suggestion=page.getByRole('complementary',{name:'Sugerencia de ficha'});await suggestion.waitFor();check(await suggestion.textContent().then(s=>s.includes('cómo conoció')),true,'No request for a phone the client declined');await suggestion.getByRole('button',{name:'Descartar sugerencia',exact:true}).click();check(await suggestion.count(),0);
  await page.getByRole('group',{name:'Catálogo de caja',exact:true}).getByRole('button',{name:/^Café/}).click();await page.locator('.quick-mobile-total').click();await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();check(second.errors,[]);await second.context.close();
  const followed=await prepare();
  await page.getByRole('group',{name:'Catálogo de caja',exact:true}).getByRole('button',{name:/^Café/}).click();dialog=await newClient('Cliente que completa');await save(dialog,'Cliente que completa');
  const firstSuggestion=page.getByRole('complementary',{name:'Sugerencia de ficha'});await firstSuggestion.waitFor();await firstSuggestion.getByRole('button',{name:'Completar ficha',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Editar cliente de la venta',exact:true});await dialog.getByLabel('Celular',{exact:true}).fill('0992345679');await save(dialog,'Cliente que completa');
  check(await page.getByRole('complementary',{name:'Sugerencia de ficha'}).count(),0,'Completing one suggestion never starts another question during the same attention');
  check(await page.locator('.quick-cart-lines>li').count(),1);check(followed.errors,[]);await followed.context.close();
  await sequential(async()=>{await db.exec('reset role');await sql("update public.commercial_business_modules set trial_started_at=now()-interval '31 days',trial_ends_at=clock_timestamp()-interval '1 microsecond'");});
  const third=await prepare();await page.getByRole('group',{name:'Catálogo de caja',exact:true}).getByRole('button',{name:/^Café/}).click();
  const phoneLookup=page.getByLabel('Buscar cliente por nombre o celular',{exact:true});await phoneLookup.fill('0998765432');await page.getByRole('button',{name:'Registrar nuevo cliente',exact:true}).click();dialog=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});check(await dialog.getByLabel('Celular',{exact:true}).inputValue(),'0998765432','Phone search is reused');check(await dialog.getByLabel('Nombre',{exact:true}).inputValue(),'');await dialog.getByRole('button',{name:'Cerrar ventana',exact:true}).click();await dialog.waitFor({state:'hidden'});await phoneLookup.fill('');dialog=await newClient('Sin registrar');await dialog.getByRole('button',{name:'Continuar sin registrar cliente',exact:true}).click();check(await clientRow('Sin registrar'),undefined);
  dialog=await newClient('Después de la prueba');await save(dialog,'Después de la prueba');check(await page.getByRole('complementary',{name:'Sugerencia de ficha'}).count(),0);check(await page.locator('.quick-cart-lines>li').count(),1);
  await page.getByRole('button',{name:'Venta ocasional',exact:true}).click();await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();
  const occasional=await sequential(async()=>{await db.exec('reset role');return value('select to_jsonb(s) as value from public.mvp_sales s where order_id=(select id from public.mvp_orders order by created_at desc limit 1) limit 1');});check(occasional.client_id,null,'An occasional sale is a financial order without a fake client');check(Number(occasional.amount),.75,'Occasional revenue remains recorded');check(third.errors,[]);await third.context.close();
  console.log(`Progressive clients UI: ${checks} checks passed with real PostgreSQL RPCs.`);
}catch(e){await page?.screenshot({path:'.test-artifacts/progressive-ui-failure.png',fullPage:true}).catch(()=>{});console.error('Progressive clients UI failed:',e.stack??e.message);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await fixture?.db.close();}
