import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
const api='https://natgold-focus-test.supabase.co';let fixture,browser,page;let queue=Promise.resolve();let checks=0;
const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const errors=[];
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/simple-combos-ui-cache',server:{host:'127.0.0.1',port:4186,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
function sequential(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
try{
  fixture=await commercialFixture({progressiveClients:true});const{db,sql,value,as}=fixture;await db.exec(await readFile('panel-pos-combos-simples.sql','utf8'));
  const ids=Object.fromEntries((await sql('select pos_key,id from public.mvp_services')).rows.map(r=>[r.pos_key,r.id]));
  const sets=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));
  const composites=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const session={access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(3),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:uid(3),email:'focus@test.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};
  await context.addInitScript(s=>{if(location.origin==='http://127.0.0.1:4186')localStorage.setItem('sb-natgold-focus-test-auth-token',JSON.stringify(s));},session);
  page=await context.newPage();await page.clock.install();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
  await context.route(`${api}/**`,async route=>{const req=route.request();const path=new URL(req.url()).pathname;
    if(path.startsWith('/auth/')){await route.fulfill({json:path.includes('/token')?session:session.user});return;}
    if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
    if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
    const name=path.split('/').pop();const body=req.postDataJSON()??{};
    if(!/^[a-z_]+$/.test(name)||Object.keys(body).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test request'}});return;}
    try{const data=await sequential(()=>as(3,async()=>{const args=Object.values(body).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);const call=`public.${name}(${Object.keys(body).map((key,i)=>`${key}=>$${i+1}`).join(',')})`;const rows=await sql(composites.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`,args);return sets.has(name)?rows.rows.map(r=>r.value):rows.rows[0]?.value;}));await route.fulfill({json:data??null});}
    catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message}});}
  });
  const catalog=()=>page.getByRole('group',{name:'Catálogo de caja',exact:true});
  const stored=()=>page.evaluate(()=>{const key=Object.keys(localStorage).find(key=>key.startsWith('natgold-workspace:'));return key?JSON.parse(localStorage.getItem(key)):null;});
  await page.goto('http://127.0.0.1:4186/?panel=1#registrar');await catalog().waitFor();
  await page.getByRole('button',{name:'Darling',exact:true}).click();
  await page.getByRole('button',{name:'Combos NATGOLD',exact:true}).click();
  check(await page.locator('.quick-combo-card').count(),3);
  check(await page.locator('.quick-combo-card input').count(),0,'Packages have no option inputs');
  check(await page.locator('.quick-combo-card details').count(),0);
  for(const [key,name,price] of [['corte-plus','Corte Plus',5],['corte-premium','Corte Premium',8],['corte-vip','Corte VIP',15]]){
    const card=page.getByRole('article',{name,exact:true});
    check(await card.locator('.quick-package-inclusions').isVisible(),true);
    await card.getByRole('button',{name:new RegExp(`^Agregar ${name}`)}).click();
    await expect(page.locator('.quick-cart-lines > li')).toHaveCount(1);
    const state=await stored();check(state.payload.lines[0].choices,{});check(state.payload.lines[0].serviceId,ids[key]);
    if(key==='corte-plus'){
      await page.locator('.quick-cart-lines .quick-edit-price').click();const dialog=page.getByRole('dialog',{name,exact:true});
      check(await dialog.getByRole('radio').count(),0,'Editing a package never reintroduces option selectors');
      check(await dialog.getByLabel('Precio aplicado (USD)',{exact:true}).getAttribute('readonly'),'');
      await dialog.getByLabel('Observación del artículo (opcional)',{exact:true}).fill('Combo completo');
      await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();await dialog.waitFor({state:'hidden'});
    }
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill(String(price));
    const charge=page.getByRole('button',{name:/Cobrar y registrar/});await expect(charge).toBeEnabled();
    await page.reload();await catalog().waitFor();check((await stored()).payload.lines[0].choices,{},'Package survives reload');
    await charge.click();await page.getByRole('heading',{name:/Venta registrada con /i}).waitFor();
    await page.getByRole('button',{name:/Nueva venta/,exact:false}).last().click();
    await page.getByRole('button',{name:'Combos NATGOLD',exact:true}).click();
  }
  await sequential(async()=>{await db.exec('reset role');check(Number(await value('select count(*) as value from public.mvp_orders')),3);check(Number(await value('select sum(amount) as value from public.mvp_sales')),28);});
  check(errors,[]);await page.screenshot({path:'.test-artifacts/simple-combos-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('article',{name:'Corte Plus',exact:true}).getByRole('button',{name:/^Agregar Corte Plus/})).toBeVisible();
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mobile layout has no horizontal overflow');
  await page.screenshot({path:'.test-artifacts/simple-combos-mobile.png',fullPage:true});
  console.log(`Simple combos UI: ${checks} checks passed with real PostgreSQL RPCs.`);await context.close();
}catch(e){await page?.screenshot({path:'.test-artifacts/simple-combos-ui-failure.png',fullPage:true}).catch(()=>{});console.error(e.stack??e);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await fixture?.db.close();}
