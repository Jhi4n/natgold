import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
const api='https://natgold-focus-test.supabase.co';let fixture,browser,page;let queue=Promise.resolve();let checks=0;
const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const network={access:'ok',catalog:'ok',delay:0};const calls=[];const errors=[];
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/pos-focus-cache',server:{host:'127.0.0.1',port:4184,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
function sequential(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
try{
  fixture=await commercialFixture({progressiveClients:true});const{db,sql,value,as}=fixture;
  const sets=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));
  const composites=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const session={access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(3),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:uid(3),email:'focus@test.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};
  await context.addInitScript(s=>{if(location.origin==='http://127.0.0.1:4184')localStorage.setItem('sb-natgold-focus-test-auth-token',JSON.stringify(s));},session);
  page=await context.newPage();await page.clock.install();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
  await context.route(`${api}/**`,async route=>{const req=route.request();const path=new URL(req.url()).pathname;
    if(path.startsWith('/auth/')){await route.fulfill({json:path.includes('/token')?session:session.user});return;}
    if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
    if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
    const name=path.split('/').pop();const body=req.postDataJSON()??{};calls.push(name);
    if(!/^[a-z_]+$/.test(name)||Object.keys(body).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test request'}});return;}
    if(name==='get_panel_access'&&network.access==='offline'||name==='get_pos_catalog'&&network.catalog==='offline'){await route.abort('failed');return;}
    if(name==='get_panel_access'&&network.access==='malformed'){await route.fulfill({json:null});return;}
    if(name==='get_pos_catalog'&&network.delay)await new Promise(resolve=>setTimeout(resolve,network.delay));
    try{const data=await sequential(()=>as(3,async()=>{const args=Object.values(body).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);const call=`public.${name}(${Object.keys(body).map((key,i)=>`${key}=>$${i+1}`).join(',')})`;const rows=await sql(composites.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`,args);return sets.has(name)?rows.rows.map(r=>r.value):rows.rows[0]?.value;}));await route.fulfill({json:data??null});}
    catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message}});}
  });
  const catalog=()=>page.getByRole('group',{name:'Catálogo de caja',exact:true});
  async function regainFocus(){const pending=page.waitForResponse(r=>r.url().endsWith('/rpc/get_panel_access'));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await pending;}
  const stored=()=>page.evaluate(()=>{const key=Object.keys(localStorage).find(key=>key.startsWith('natgold-workspace:'));return key?JSON.parse(localStorage.getItem(key)):null;});
  await page.goto('http://127.0.0.1:4184/?panel=1#registrar');await catalog().waitFor();await page.getByRole('button',{name:'Sin barbero',exact:true}).click();
  await page.getByRole('button',{name:'Transferencia',exact:true}).click();await page.getByLabel('Referencia de pago (opcional)',{exact:true}).fill('Solo datos iniciales');
  await page.reload();await catalog().waitFor();check(await page.getByRole('button',{name:'Sin barbero',exact:true}).getAttribute('aria-pressed'),'true');
  check(await page.getByRole('button',{name:'Transferencia',exact:true}).getAttribute('aria-pressed'),'true','Payment choice survives even before adding an item');check(await page.getByLabel('Referencia de pago (opcional)',{exact:true}).inputValue(),'Solo datos iniciales');
  await page.getByRole('button',{name:'Efectivo',exact:true}).click();await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('20');await page.getByRole('button',{name:'Bebidas y snacks',exact:true}).click();await catalog().getByRole('button',{name:'Café',exact:true}).click();
  await page.getByRole('button',{name:'Combos NATGOLD',exact:true}).click();const plus=page.getByRole('article',{name:'Corte Plus',exact:true});await plus.getByRole('button',{name:/^Agregar Corte Plus/}).click();
  await plus.getByRole('radio',{name:'Classic Men',exact:true}).check();await plus.getByRole('radio',{name:'Agua',exact:true}).check();
  await page.evaluate(()=>{window.__posNode=document.querySelector('.quick-pos');window.__comboNode=document.querySelector('.quick-combo-card[aria-label="Corte Plus"]');window.__removed=0;window.__loadingSeen=false;
    new MutationObserver(records=>{for(const record of records)for(const node of record.removedNodes)if(node===window.__comboNode||node.contains?.(window.__comboNode))window.__removed++;if(document.body.textContent.includes('Cargando catálogo…'))window.__loadingSeen=true;}).observe(document.querySelector('.admin-main'),{childList:true,subtree:true});});
  await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});await dialog.getByLabel('Nombre',{exact:true}).fill('Cliente sin terminar');
  network.delay=350;const refreshed=page.waitForResponse(r=>r.url().endsWith('/rpc/get_pos_catalog'));await regainFocus();await refreshed;
  check(await dialog.getByLabel('Nombre',{exact:true}).inputValue(),'Cliente sin terminar');check(await plus.getByRole('radio',{name:'Agua',exact:true}).isChecked(),true);check(await page.getByRole('button',{name:'Sin barbero',exact:true}).getAttribute('aria-pressed'),'true','A single active barber does not replace the explicit unassigned choice on focus');
  check(await page.evaluate(()=>window.__removed),0,'A background refresh never removes the combo editor');check(await page.evaluate(()=>window.__loadingSeen),false);
  // Transient access/catalog failures must not destroy the workspace or the open form.
  network.access='offline';network.catalog='offline';await new Promise(resolve=>setTimeout(resolve,1100));await page.evaluate(()=>{window.dispatchEvent(new Event('natgold-access-changed'));window.dispatchEvent(new Event('online'));});
  await page.getByText('No se pudieron actualizar los permisos.',{exact:false}).waitFor();await page.getByText('No se pudo actualizar el catálogo.',{exact:false}).waitFor();
  check(await dialog.getByLabel('Nombre',{exact:true}).inputValue(),'Cliente sin terminar');check(await page.evaluate(()=>document.querySelector('.quick-pos')===window.__posNode),true,'Temporary permission read failures never remount Registrar');
  network.access='malformed';await regainFocus();check(await dialog.getByLabel('Nombre',{exact:true}).inputValue(),'Cliente sin terminar','An invalid refresh response cannot erase confirmed access');
  network.access='ok';network.catalog='ok';network.delay=0;await regainFocus();await expect(page.getByText('No se pudieron actualizar los permisos.',{exact:false})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Guardar y continuar venta',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.getByRole('button',{name:'Darling',exact:true}).click();await plus.getByRole('button',{name:/^Agregar Corte Plus/}).click();
  await page.getByLabel('Propina (USD)',{exact:true}).fill('1.5');await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();await page.getByLabel('Empleado 1',{exact:true}).selectOption(uid(10));
  await page.getByRole('button',{name:'Transferencia',exact:true}).click();await page.getByLabel('Referencia de pago (opcional)',{exact:true}).fill('FOCUS-123');await page.locator('.quick-note summary').click();await page.locator('.quick-note textarea').fill('Conservar esta observación');
  const before=await stored();check(before.payload.lines.length,2);check(before.received,'20');check(before.payload.tip,'1.5');check(before.payload.reference,'FOCUS-123');
  // Periodic refresh and a visibility transition use the same live workspace.
  const periodic=page.waitForResponse(r=>r.url().endsWith('/rpc/get_pos_catalog'));await page.clock.fastForward(61000);await periodic;
  check((await stored()).payload,before.payload);check(await page.evaluate(()=>document.querySelector('.quick-pos')===window.__posNode),true);
  const visibleRefresh=page.waitForResponse(r=>r.url().endsWith('/rpc/get_pos_catalog'));await page.clock.fastForward(1100);await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));delete document.visibilityState;
  });await visibleRefresh;
  check((await stored()).payload,before.payload);check(await page.getByRole('button',{name:'Transferencia',exact:true}).getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>{location.hash='clientes';});await page.getByRole('heading',{name:'Clientes',exact:true}).waitFor();await page.evaluate(()=>{location.hash='registrar';});await catalog().waitFor();check((await stored()).payload,before.payload);
  await page.reload();await catalog().waitFor();check((await stored()).payload,before.payload,'A real reload restores line ids, prices, customer, staff, payment, tips and notes');check(await page.getByLabel('Referencia de pago (opcional)',{exact:true}).inputValue(),'FOCUS-123');
  await page.goto('about:blank');await page.goBack();await catalog().waitFor();check((await stored()).payload,before.payload,'Leaving the website and going back preserves the pending sale');
  // An actual role revocation is still applied; only transport errors retain the last valid view.
  await sequential(async()=>{await db.exec('reset role');await sql('delete from public.reception_staff where user_id=$1',[uid(3)]);});await regainFocus();await page.getByRole('heading',{name:'Acceso pendiente',exact:true}).waitFor();check(await page.locator('.quick-pos').count(),0);
  await sequential(async()=>{await db.exec('reset role');await sql('insert into public.reception_staff values($1)',[uid(3)]);});await regainFocus();await catalog().waitFor();check((await stored()).payload,before.payload,'Authorized access restoration recovers the draft without charging');
  check(await sequential(async()=>{await db.exec('reset role');return Number(await value('select count(*) as value from public.mvp_orders'));}),0);check(errors,[]);
  console.log(`POS focus/recovery UI: ${checks} checks passed with real PostgreSQL RPCs.`);await context.close();
}catch(e){await page?.screenshot({path:'.test-artifacts/pos-focus-failure.png',fullPage:true}).catch(()=>{});console.error('POS focus/recovery failed:',e.stack??e.message);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await fixture?.db.close();}
