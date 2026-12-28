import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
const api='https://natgold-commercial-test.supabase.co';let fixture;let browser;let activePage;let checks=0;let queue=Promise.resolve();let setReturning=new Set();let compositeReturning=new Set();
const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/commercial-ui-cache',server:{host:'127.0.0.1',port:4182,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
const sequential=fn=>{const result=queue.then(fn);queue=result.catch(()=>{});return result;};
function session(n){return{access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(n),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:uid(n),email:`module${n}@test.invalid`,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};}
async function prepare(n,hash='impulsa',mobile=false){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000}});await context.addInitScript(s=>localStorage.setItem('sb-natgold-commercial-test-auth-token',JSON.stringify(s)),session(n));
  const page=await context.newPage();activePage=page;const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(`${api}/**`,async route=>{const req=route.request();const path=new URL(req.url()).pathname;
    if(path.startsWith('/auth/')){await route.fulfill({json:path.includes('/token')?session(n):session(n).user});return;}
    if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
    if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
    const name=path.split('/').at(-1);const body=req.postDataJSON()??{};calls.push({name,body});
    if(!/^[a-z_]+$/.test(name)||Object.keys(body).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test route'}});return;}
    try{const result=await sequential(()=>fixture.as(n,async()=>{const args=Object.values(body).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);const call=`public.${name}(${Object.keys(body).map((k,i)=>`${k}=>$${i+1}`).join(',')})`;
      const result=await fixture.sql(compositeReturning.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`,args);return setReturning.has(name)?result.rows.map(r=>r.value):result.rows[0]?.value;}));
      await route.fulfill({json:result??null});
    }catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message,details:e.detail??null}});}
  });
  await page.goto(`http://127.0.0.1:4182/?panel=1#${hash}`);await page.getByRole('button',{name:'Cerrar sesión',exact:true}).waitFor();return{page,context,errors,calls};
}
async function expire(code){await sequential(async()=>{await fixture.db.exec('reset role');await fixture.sql("update public.commercial_business_modules set trial_started_at=now()-interval '31 days',trial_ends_at=clock_timestamp()-interval '1 microsecond' where module_code=$1",[code]);await fixture.sql("update public.module_trial_history set started_at=now()-interval '31 days',ends_at=clock_timestamp()-interval '1 microsecond' where module_code=$1",[code]);});}
try{
  fixture=await commercialFixture();const {db,sql,value,as}=fixture;
  const service=await value("select id as value from public.mvp_services where pos_key='classic-men'");await sql("insert into public.mvp_clients(id,name) values($1,'Cliente de prueba modular')",[uid(20)]);
  await as(2,async()=>{for(const n of [700,701])await value("select public.complete_sale($1,$2,'cash','unknown',false,$3::jsonb,0,10,null,null) as value",[uid(n),uid(20),JSON.stringify([{service_id:service,barber_id:uid(10),amount:6,choices:{}}])]);});
  await db.exec('reset role');setReturning=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));compositeReturning=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  {
    const{page,context,errors,calls}=await prepare(2);await page.getByRole('heading',{name:'Las herramientas aparecerán cuando estén listas',exact:true}).waitFor();
    check(await page.getByRole('article',{name:'Inventario',exact:true}).count(),0);check(await page.locator('.admin-nav-desktop').getByRole('link',{name:'Plataforma comercial',exact:true}).count(),0);
    await page.goto('http://127.0.0.1:4182/?panel=1#plataforma');await page.getByRole('heading',{name:'Inicio',exact:true}).waitFor();check(await page.getByRole('heading',{name:'Plataforma comercial privada',exact:true}).count(),0,'The platform URL cannot mount the private view for the owner');
    await page.goto('http://127.0.0.1:4182/?panel=1#impulsa/inventory');await page.getByRole('heading',{name:'Herramienta no disponible',exact:true}).waitFor();check(calls.some(c=>c.name==='get_commercial_platform'),false);check(errors,[]);await context.close();
  }
  await fixture.configure('advanced_commissions',{commercial_visible:true,activation_price:40},750);
  {
    const{page,context,errors,calls}=await prepare(1,'advanced_comissions');
    await page.getByRole('heading',{name:'Gestión avanzada de comisiones',exact:true}).waitFor();
    await expect(page).toHaveURL('http://127.0.0.1:4182/?panel=1#impulsa/advanced_commissions');
    check(await page.locator('.admin-nav-desktop a[aria-current="page"]').textContent(),'Impulsa tu negocio','The shared misspelled URL opens the actual commission module');
    await page.evaluate(()=>{window.location.hash='advanced_commissions';});
    await expect(page).toHaveURL('http://127.0.0.1:4182/?panel=1#impulsa/advanced_commissions');
    check(calls.some(c=>c.name==='start_commercial_trial'),false,'Resolving an alias never activates a trial');
    await page.evaluate(()=>{window.location.hash='advanced_crm';});
    await expect(page).toHaveURL('http://127.0.0.1:4182/?panel=1#impulsa/advanced_crm');
    await page.evaluate(()=>{window.location.hash='commercial_intelligence';});
    await expect(page).toHaveURL('http://127.0.0.1:4182/?panel=1#impulsa/commercial_intelligence');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(1,'plataforma');const row=page.locator('tbody tr').filter({hasText:'Inteligencia comercial'}).first();await row.getByRole('button',{name:'Configurar oferta',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Configurar oferta: Inteligencia comercial',exact:true});await dialog.getByLabel('Precio de activación (USD)',{exact:true}).fill('25');await dialog.getByLabel('Tipo de contratación',{exact:true}).selectOption('monthly');await dialog.getByLabel('Importe recurrente (USD)',{exact:true}).fill('10');
    await dialog.getByLabel('Reportes',{exact:true}).fill('3');await dialog.getByLabel('Autorizar presentación comercial al dueño',{exact:true}).check();await dialog.getByLabel('Motivo del cambio',{exact:true}).fill('Oferta lista para evaluacion');await dialog.getByRole('button',{name:'Guardar oferta comercial',exact:true}).click();await dialog.waitFor({state:'hidden'});
    await row.getByRole('button',{name:'Probar internamente',exact:true}).click();const preview=page.getByRole('dialog',{name:'Prueba interna: Inteligencia comercial',exact:true});await preview.getByRole('button',{name:'Generar reporte',exact:true}).click();await preview.locator('.commercial-report-metrics').getByText('$12,00',{exact:true}).waitFor();
    check(await sequential(async()=>{await db.exec('reset role');return Number(await value('select count(*) as value from public.module_trial_history'));}),0,'An internal preview does not start the customer trial');
    await preview.getByRole('button',{name:'Cerrar ventana',exact:true}).click();check(errors,[]);await page.screenshot({path:'.test-artifacts/commercial-platform.png',fullPage:true});await context.close();
  }
  let originalQuote;
  {
    const{page,context,errors,calls}=await prepare(2);const card=page.getByRole('article',{name:'Inteligencia comercial',exact:true});await card.getByRole('button',{name:'Ver vista previa',exact:true}).click();const preview=page.getByRole('dialog',{name:'Vista previa de Inteligencia comercial',exact:true});await preview.getByRole('button',{name:'Cerrar vista previa',exact:true}).click();
    check(calls.some(c=>c.name==='start_commercial_trial'),false,'Browsing an offer cannot activate it');await card.getByRole('button',{name:'Probar gratis durante 30 días',exact:true}).click();let modal=page.getByRole('dialog',{name:'Confirmar prueba de Inteligencia comercial',exact:true});await modal.getByText('No se realizará ningún cobro automático. Al finalizar la prueba, podrás decidir si deseas contratar el módulo.',{exact:true}).waitFor();
    await modal.getByRole('button',{name:'Volver sin activar',exact:true}).click();check(calls.some(c=>c.name==='start_commercial_trial'),false);
    await card.getByRole('button',{name:'Probar gratis durante 30 días',exact:true}).click();modal=page.getByRole('dialog',{name:'Confirmar prueba de Inteligencia comercial',exact:true});await modal.getByRole('button',{name:'Confirmar e iniciar prueba',exact:true}).click();await modal.waitFor({state:'hidden'});await card.getByRole('link',{name:'Abrir herramienta',exact:true}).waitFor();originalQuote=calls.find(c=>c.name==='start_commercial_trial').body.p_quote;
    check(calls.filter(c=>c.name==='start_commercial_trial').length,1);await card.getByRole('link',{name:'Abrir herramienta',exact:true}).click();const workspace=page.locator('.commercial-report-workspace');await workspace.getByRole('button',{name:'Generar reporte',exact:true}).click();await workspace.locator('.commercial-report-metrics').getByText('$12,00',{exact:true}).waitFor();
    check(await workspace.getByText('Reportes utilizados: 1 de 3 en este período de acceso.',{exact:true}).count(),1);
    await page.goto('http://127.0.0.1:4182/?panel=1#ventas');await expect(page.getByRole('button',{name:'Esta semana',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Esta semana',exact:true}).click();
    await expire('commercial_intelligence');await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(page.getByRole('button',{name:'Semana: no incluido en el paquete actual',exact:true})).toBeDisabled();check(await page.getByRole('button',{name:'Mes: no incluido en el paquete actual',exact:true}).isDisabled(),true,'Expiry removes the old extended sales capability too');
    await page.goto('http://127.0.0.1:4182/?panel=1#impulsa/commercial_intelligence');await page.getByRole('heading',{name:'Tu prueba ha finalizado',exact:true}).waitFor();check(await page.getByRole('button',{name:'Generar reporte',exact:true}).count(),0);await page.getByRole('heading',{name:'Último análisis guardado',exact:true}).waitFor();
    await page.evaluate(()=>{Date.now=()=>0;localStorage.removeItem('natgold-license-changed');});
    const code=await page.evaluate(async({quote,id})=>{const {panelRpc}=await import('/src/panelAccess.ts');try{await panelRpc('start_commercial_trial',{p_quote:quote,p_request:id});return 'unexpected';}catch(e){return e.code;}},{quote:originalQuote,id:uid(800)});check(code,'22023','Changing the device clock cannot restart a server trial');
    await page.getByRole('button',{name:'Solicitar activación del módulo',exact:true}).click();const purchase=page.getByRole('dialog',{name:'Solicitar activación de Inteligencia comercial',exact:true});await purchase.getByRole('button',{name:'Enviar solicitud de activación',exact:true}).click();await purchase.waitFor({state:'hidden'});
    check(calls.some(c=>c.name==='request_commercial_purchase'),true);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(5,'impulsa/commercial_intelligence',true);await page.getByRole('heading',{name:'Tu prueba ha finalizado',exact:true}).waitFor();check(await page.getByRole('button',{name:'Probar gratis durante 30 días',exact:true}).count(),0,'A new administrator and browser share the same business eligibility');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:'.test-artifacts/commercial-expired-mobile.png',fullPage:true});check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(3,'advanced_comissions');await page.getByRole('group',{name:'Catálogo de caja',exact:true}).waitFor();check(await page.locator('.admin-nav-desktop').getByRole('link',{name:'Impulsa tu negocio',exact:true}).count(),0);
    check(calls.some(c=>c.name==='get_commercial_center'||c.name==='get_commercial_platform'),false,'Commercial aliases preserve role restrictions');
    await page.getByLabel('Buscar servicio o producto',{exact:true}).fill("Café");await page.getByRole('group',{name:'Catálogo de caja',exact:true}).getByRole('button',{name:/^Café/}).click();await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(1,'plataforma');const section=page.locator('section').filter({has:page.getByRole('heading',{name:'Solicitudes de contratación',exact:true})}).last();await section.getByRole('button',{name:'Revisar contratación',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Revisar contratación',exact:true});
    await dialog.getByLabel('Motivo de la decisión',{exact:true}).fill('Contratacion confirmada manualmente');await dialog.getByRole('button',{name:'Confirmar decisión de plataforma',exact:true}).click();await dialog.waitFor({state:'hidden'});
    check(await sequential(async()=>{await db.exec('reset role');return Number(await value('select count(*) as value from public.commercial_financial_entries'));}),0,'Approving a license never fabricates a payment');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(5,'impulsa/commercial_intelligence');const workspace=page.locator('.commercial-report-workspace');await workspace.getByRole('button',{name:'Generar reporte',exact:true}).click();await workspace.locator('.commercial-report-metrics').getByText('$12,75',{exact:true}).waitFor();
    check(await page.getByRole('heading',{name:'Último análisis guardado',exact:true}).count(),1,'Trial data is still available after purchase');check(errors,[]);await context.close();
  }
  console.log(`Commercial UI: ${checks} checks passed with real PostgreSQL RPCs.`);
}catch(e){await activePage?.screenshot({path:'.test-artifacts/commercial-ui-failure.png',fullPage:true}).catch(()=>{});console.error('Commercial UI failed:',e.stack??e.message);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await fixture?.db.close();}
