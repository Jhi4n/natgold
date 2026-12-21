import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile,mkdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
// Real PostgreSQL RPCs behind a local HTTP adapter; never connects to live Supabase.
const db=new PGlite();const api='https://natgold-pos-test.supabase.co';let browser;let activePage;let checks=0;let queue=Promise.resolve();
let setReturning=new Set();
let compositeReturning=new Set();
const sql=(s,args=[])=>db.query(s,args);const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const focused=async(locator,message)=>{await expect(locator,message).toBeFocused();checks++;};
const uid=n=>`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/advanced-ui-cache',server:{host:'127.0.0.1',port:4181,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
function sequential(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
function session(n){return{access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(n),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,
  refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
  user:{id:uid(n),email:`pos${n}@test.invalid`,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};}
async function prepare(n,viewport,{loseReply=false,failBefore=''}={}){
  const context=await browser.newContext({viewport});await context.addInitScript(s=>localStorage.setItem('sb-natgold-pos-test-auth-token',JSON.stringify(s)),session(n));
  const page=await context.newPage();activePage=page;const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));let lost=false;
  await context.route(`${api}/**`,async route=>{const request=route.request();const path=new URL(request.url()).pathname;const body=request.postDataJSON();
    if(path.startsWith('/auth/')){await route.fulfill({json:session(n).user});return;}
    if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
    if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
    const name=path.split('/').pop();calls.push({name,body});
    if(name===failBefore&&!lost){lost=true;await route.abort('failed');return;}
    if(!/^[a-z_]+$/.test(name)||Object.keys(body??{}).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test route'}});return;}
    try{const data=await sequential(async()=>{await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);await db.exec('set role authenticated');
      const args=Object.values(body??{}).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);
      const call=`public.${name}(${Object.keys(body??{}).map((k,i)=>`${k}=>$${i+1}`).join(',')})`;
      const statement=compositeReturning.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`;
      const result=await sql(statement,args);return setReturning.has(name)?result.rows.map(r=>r.value):result.rows[0]?.value;});
      if(['complete_sale','record_employee_payment'].includes(name)&&loseReply&&!lost){lost=true;await route.abort('failed');return;}
      await route.fulfill({json:data??null});
    }catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message,details:e.detail??null}});}
  });
  await page.goto('http://127.0.0.1:4181/?panel=1#registrar');await page.getByRole('group',{name:'Catálogo de caja'}).waitFor();
  return{page,context,errors,calls};
}
async function add(page,name,amount,{drink,finish}={}){
  await page.getByRole('group',{name:'Catálogo de caja'}).getByRole('button',{name:new RegExp(name)}).click();
  if(amount!==undefined){const dialog=page.getByRole('dialog');await dialog.getByLabel('Precio aplicado (USD)',{exact:true}).fill(String(amount));
    if(drink)await dialog.getByLabel(drink,{exact:true}).check();if(finish)await dialog.getByLabel(finish,{exact:true}).check();
    await dialog.getByRole('button',{name:'Agregar a la venta',exact:true}).click();}
}
async function search(page,name){await page.getByLabel('Buscar servicio o producto',{exact:true}).fill(name);}
async function pay(page,received){await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill(String(received));await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();}
async function orderCount(){return sequential(async()=>{await db.exec('reset role');return Number(await value('select count(*) as value from public.mvp_orders'));});}
try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  for(const file of ['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql','panel-operaciones.sql','panel-configuracion.sql',
    'panel-fidelidad.sql','panel-campanas.sql','panel-reportes.sql','panel-basico.sql','panel-oro-canales.sql','panel-equipo.sql','panel-administracion.sql','panel-ventas.sql','panel-caja-rapida.sql','panel-operacion-avanzada.sql','panel-pagos-avanzados.sql','panel-clientes-avanzados.sql','panel-clientes-progresivos.sql'])
    await db.exec(await readFile(new URL('../'+file,import.meta.url),'utf8'));
  for(const n of [1,2])await sql('insert into auth.users(id,email) values($1,$2)',[uid(n),`pos${n}@test.invalid`]);
  await sql("insert into public.panel_members(user_id,role) values($1,'admin')",[uid(1)]);await sql('insert into public.reception_staff values($1)',[uid(2)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50),($2,'Aaron',40)",[uid(10),uid(11)]);
  setReturning=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));
  compositeReturning=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();
  browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  const desktop={width:1680,height:1050},mobile={width:390,height:844};
  let customerId;
  {
    const{page,context,errors}=await prepare(2,desktop);const before=await orderCount();const guide=page.getByRole('region',{name:'Guía de venta',exact:true});
    await guide.getByRole('heading',{name:'Agrega un servicio o producto',exact:true}).waitFor();
    check((await guide.textContent()).includes('Identificar al cliente es opcional.'),true,'The guide does not turn the optional client into a checkout requirement');
    await guide.getByRole('button',{name:'Buscar artículos',exact:true}).click();await focused(page.getByLabel('Buscar servicio o producto',{exact:true}));
    await add(page,'Classic Men',6);await guide.getByRole('heading',{name:'Completa los detalles',exact:true}).waitFor();
    await guide.getByRole('button',{name:'Ir al dato pendiente',exact:true}).click();const seller=page.getByLabel('Barbero para Classic Men',{exact:true});
    await focused(seller,'Guidance takes the operator to the missing professional');await seller.selectOption({label:'Darling'});
    await guide.getByRole('heading',{name:'Completa el cobro',exact:true}).waitFor();await guide.getByRole('button',{name:'Completar dato de cobro',exact:true}).click();
    await focused(page.getByLabel('Dinero recibido (USD)',{exact:true}));
    await page.getByLabel('Propina (USD)',{exact:true}).fill('1');await guide.getByRole('heading',{name:'Completa los detalles',exact:true}).waitFor();
    check((await guide.textContent()).includes('Asigna la propina completa'),true,'Adding a tip returns the guide to the required distribution');
    await guide.getByRole('button',{name:'Ir al dato pendiente',exact:true}).click();await focused(page.getByRole('button',{name:'Asignar a empleado',exact:true}));
    await page.screenshot({path:'.test-artifacts/sale-guide-details.png',fullPage:true});await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();await page.getByLabel('Empleado 1',{exact:true}).selectOption({label:'Darling'});
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('7');await guide.getByRole('heading',{name:'Lista para cobrar',exact:true}).waitFor();
    await guide.getByRole('button',{name:'Ir a cobrar',exact:true}).click();await focused(page.locator('#quick-checkout'));
    check(await orderCount(),before,'Following the guide never charges the customer automatically');
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();await page.getByRole('dialog',{name:'Cancelar venta',exact:true}).getByRole('button',{name:'Sí, cancelar venta',exact:true}).click();
    await guide.getByRole('heading',{name:'Agrega un servicio o producto',exact:true}).waitFor();check(await guide.locator('li[aria-current=step]').textContent(),'1Artículos','A new sale restarts the guide');
    await search(page,'cafe');await add(page,'Café');await page.getByRole('button',{name:'Transferencia',exact:true}).click();await guide.getByRole('heading',{name:'Lista para cobrar',exact:true}).waitFor();
    check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).count(),0,'Noncash payment does not add a cash instruction');
    await page.setViewportSize(mobile);await guide.getByRole('button',{name:'Ir a cobrar',exact:true}).click();await focused(page.locator('#quick-checkout'),'The guide opens the checkout on mobile');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:'.test-artifacts/sale-guide-mobile.png',fullPage:true});
    await page.locator('#quick-checkout').click();await guide.getByRole('heading',{name:'Venta registrada',exact:true}).waitFor();check(await guide.locator('li[data-state=complete]').count(),3,'Completion appears only after the server confirms the sale');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,mobile);const before=await orderCount();await page.getByRole('button',{name:'Aaron',exact:true}).click();
    await search(page,'Monster');await add(page,'Energizante Monster');await page.locator('.quick-mobile-total').click();
    await page.getByLabel('Propina (USD)',{exact:true}).fill('3');await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();
    await page.getByLabel('Empleado 1',{exact:true}).selectOption({label:'Aaron'});await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();
    await page.getByLabel('Empleado 2',{exact:true}).selectOption({label:'Darling'});await page.getByLabel('Propina 2 (USD)',{exact:true}).fill('2');
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('6');await page.locator('.quick-note summary').click();await page.getByLabel('Observación de la venta',{exact:true}).fill('Venta por revisar');
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();const confirmation=page.getByRole('dialog',{name:'Cancelar venta',exact:true});
    await confirmation.getByRole('button',{name:'Seguir editando',exact:true}).click();
    check([await page.locator('.quick-cart-lines > li').count(),await page.getByLabel('Propina (USD)',{exact:true}).inputValue(),await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue()],[1,'3','6'],'Declining cancellation preserves the complete cart');
    await page.getByRole('button',{name:'Quitar Energizante Monster',exact:true}).click();await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    await confirmation.getByRole('button',{name:'Sí, cancelar venta',exact:true}).click();
    await page.locator('.quick-mobile-total').click();
    const summary=page.getByRole('complementary',{name:'Cobro de la venta',exact:true});
    check([await page.getByLabel('Propina (USD)',{exact:true}).inputValue(),await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),await page.getByLabel('Observación de la venta',{exact:true}).inputValue()],['','',''],'Cancellation clears tip, received cash and note even without items');
    check(await page.getByRole('button',{name:'Sin barbero',exact:true}).getAttribute('aria-pressed'),'true');
    check(await summary.locator('.quick-total strong').last().textContent(),'$0,00');check(await summary.locator('#quick-checkout-issues').count(),0,'The old invalid tip distribution is cleared');
    await page.reload();await page.getByRole('group',{name:'Catálogo de caja',exact:true}).waitFor();check(await page.getByLabel('Propina (USD)',{exact:true}).inputValue(),'','The cancelled sale is not restored after reload');
    check(await orderCount(),before,'Cancelling an uncharged cart never creates a sale');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop);await page.getByRole('button',{name:'Darling',exact:true}).click();
    await add(page,'Classic Men',6);await page.getByRole('button',{name:'Aaron',exact:true}).click();await search(page,'lavado');await add(page,'Lavado capilar',6);
    await page.getByRole('button',{name:'Aplicar al carrito existente',exact:true}).click();await page.getByRole('button',{name:'Conservar asignaciones',exact:true}).click();
    await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});
    await dialog.getByLabel('Nombre',{exact:true}).fill('Cliente avanzado');await dialog.getByRole('button',{name:'Guardar y continuar venta',exact:true}).click();
    await page.locator('.quick-selected-client').getByText('Cliente avanzado',{exact:true}).waitFor();await page.keyboard.press('F2');
    await page.getByRole('dialog',{name:'Elegir cliente',exact:true}).getByRole('button',{name:'Conservar cliente actual',exact:true}).click();
    check(await page.locator('.quick-selected-client').getByText('Cliente avanzado',{exact:true}).count(),1,'Canceling client search preserves the selected client');
    await page.getByLabel('Propina (USD)',{exact:true}).fill('1.5');
    await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();await page.getByLabel('Empleado 1',{exact:true}).selectOption({label:'Darling'});await page.getByLabel('Propina 1 (USD)',{exact:true}).fill('1');
    await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();await page.getByLabel('Empleado 2',{exact:true}).selectOption({label:'Aaron'});await page.getByLabel('Propina 2 (USD)',{exact:true}).fill('.5');
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('20');
    page.on('dialog',d=>d.accept());await page.reload();await page.getByRole('group',{name:'Catálogo de caja',exact:true}).waitFor();
    check(await page.locator('.quick-cart-lines > li').count(),2,'Reload recovers an unpaid cart');
    check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),'20');check(await page.getByLabel('Propina 2 (USD)',{exact:true}).inputValue(),'.5');
    await page.setViewportSize(mobile);await page.locator('.quick-mobile-total').click();
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Explicit tip allocation fits the mobile checkout');
    await page.screenshot({path:'.test-artifacts/advanced-pos-mobile.png',fullPage:true});await page.setViewportSize(desktop);
    await page.screenshot({path:'.test-artifacts/advanced-pos-desktop.png',fullPage:true});
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();
    const body=calls.find(c=>c.name==='complete_sale').body;customerId=body.p_client_id;
    check(body.p_lines.map(line=>line.barber_id),[uid(10),uid(11)],'Professional selection applies only to future items');
    check(body.p_tip_allocations,[{barber_id:uid(10),amount:1},{barber_id:uid(11),amount:.5}]);check(customerId!==null,true);
    check(await page.locator('.quick-receipt-change strong').textContent(),'$6,50');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(1,desktop);await page.goto('http://127.0.0.1:4181/?panel=1#comisiones');
    await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Darling'});await page.getByRole('heading',{name:'Comisiones, propinas y ajustes',exact:true}).waitFor();
    const row=page.locator('tbody tr').filter({hasText:'Classic Men'});await row.getByRole('spinbutton').fill('2');
    await page.getByLabel('Forma de entrega',{exact:true}).selectOption('transfer');await page.getByLabel('Referencia',{exact:true}).fill('PAGO-1');
    await page.getByRole('button',{name:/Registrar entrega/}).click();await page.getByText('Pago registrado: $2,00 · Transferencia.',{exact:true}).waitFor();
    await page.locator('.ops-metrics').getByText('$2,00',{exact:true}).first().waitFor();
    check(await page.locator('.ops-metrics').getByText('$2,00',{exact:true}).count()>=1,true,'Partial payout updates the outstanding balance');
    const payment=calls.find(c=>c.name==='record_employee_payment').body;check(payment.p_allocations[0].amount,2);check(payment.p_method,'transfer');
    await page.screenshot({path:'.test-artifacts/advanced-payments-desktop.png',fullPage:true});
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,desktop);
    await page.evaluate(async()=>{const api=await import('/src/quickSaleApi.ts');const catalog=await api.readPosCatalog();const service=catalog.services.find(s=>s.pos_key==='classic-men');
      for(let i=0;i<55;i++)await api.savePosDraft(crypto.randomUUID(),null,'draft',{client:null,barberId:'',lines:[{id:crypto.randomUUID(),serviceId:service.id,barberId:'',amount:'6',quantity:1,choices:{},note:'',promotionId:'',asExtra:false}],payment:'cash',channel:'unknown',tip:'',reference:'',note:''});
    });
    await page.reload();await page.getByRole('button',{name:'Borradores (55)',exact:true}).click();const modal=page.getByRole('dialog',{name:'Ventas guardadas',exact:true});
    await modal.getByText('Página 1 · 55 ventas',{exact:true}).waitFor();check(await modal.getByRole('button',{name:'Recuperar venta',exact:true}).count(),25);
    await modal.getByRole('button',{name:'Siguiente',exact:true}).click();await modal.getByText('Página 2 · 55 ventas',{exact:true}).waitFor();
    await modal.getByRole('button',{name:'Siguiente',exact:true}).click();await modal.getByText('Página 3 · 55 ventas',{exact:true}).waitFor();
    check(await modal.getByRole('button',{name:'Recuperar venta',exact:true}).count(),5,'Saved sales beyond the former limit are reachable');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,desktop);await search(page,'cafe');await add(page,'Café');await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');
    page.on('dialog',d=>d.accept());await page.evaluate(()=>sessionStorage.clear());await page.reload();
    await page.getByRole('button',{name:/^Recuperar venta ocasional/}).click();check(await page.locator('.quick-cart-lines > li').count(),1,'A cart survives loss of session storage');
    const childPromise=context.waitForEvent('page');await page.evaluate(()=>window.open('/?panel=1#registrar','_blank'));const child=await childPromise;
    await child.getByRole('group',{name:'Catálogo de caja',exact:true}).waitFor();await page.getByText('Esta venta se abrió en otra pestaña. Continúa allí para evitar sobrescribirla.',{exact:true}).waitFor();
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).isDisabled(),true,'A second tab takes over instead of creating competing carts');
    await pay(child,1);check(await child.getByRole('region',{name:'Venta cobrada',exact:true}).count(),1);
    await context.addInitScript(()=>{window.print=()=>{if(parent!==window){parent.__printedTicket=document.body.innerText;dispatchEvent(new Event('afterprint'));}};});
    await child.keyboard.press('F7');await child.waitForFunction(()=>typeof window.__printedTicket==='string');const printed=await child.evaluate(()=>window.__printedTicket);
    check(printed.includes('NATGOLD BARBERSHOP')&&printed.includes('Café'),true,'The printable ticket includes the confirmed sale');
    check(printed.includes('CAJA RÁPIDA / REGISTRAR VENTA'),false,'The rest of the workspace is excluded from the printout');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(1,desktop);
    await page.evaluate(async()=>{const {saveClient}=await import('/src/operations.ts');await saveClient(crypto.randomUUID(),{name:'Duplicado avanzado',phone:null,contact_opt_in:false,acquisition_channel:'unknown',age:null,interest:null},null);});
    await page.goto('http://127.0.0.1:4181/?panel=1#clientes');await page.locator('.admin-view:not([hidden])').getByLabel('Buscar cliente por nombre o celular',{exact:true}).fill('Cliente avanzado');
    await page.getByRole('button',{name:'Cliente avanzado',exact:true}).click();await page.getByRole('button',{name:'Consolidar duplicado',exact:true}).click();
    const box=page.locator('.ops-confirm').filter({has:page.getByRole('heading',{name:'Consolidar en Cliente avanzado',exact:true})});
    await box.getByLabel('Buscar cliente por nombre o celular',{exact:true}).fill('Duplicado avanzado');await box.getByRole('button',{name:'Duplicado avanzado',exact:true}).click();
    await box.getByLabel('Motivo de consolidación',{exact:true}).fill('Misma persona verificada');await box.getByRole('button',{name:'Confirmar misma persona y consolidar',exact:true}).click();
    await box.waitFor({state:'hidden'});check(calls.find(c=>c.name==='merge_clients').body.p_target,customerId,'The operator confirms the keeper before consolidating');
    check(await page.evaluate(async()=>{const {searchClients}=await import('/src/operations.ts');return(await searchClients('Duplicado avanzado')).length;}),0);
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(1,desktop);await page.goto('http://127.0.0.1:4181/?panel=1#configuracion');
    await page.getByRole('button',{name:'Catálogo y pagos',exact:true}).click();
    await page.locator('tbody tr').filter({hasText:'Classic Men'}).getByRole('button',{name:'Composición',exact:true}).click();
    await page.getByRole('button',{name:'Añadir complemento incluido',exact:true}).click();
    await page.getByLabel('Complemento incluido 1',{exact:true}).fill('Lavado incluido');await page.getByLabel('Artículo de Complemento incluido 1',{exact:true}).selectOption({label:'Lavado capilar'});
    await page.getByRole('button',{name:'Guardar composición',exact:true}).click();await page.getByText('Composición actualizada para los siguientes cobros.',{exact:true}).waitFor();
    check(calls.find(c=>c.name==='save_combo_definition').body.p_definition.included[0].label,'Lavado incluido');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop,{failBefore:'complete_sale'});const before=await orderCount();
    await search(page,'cafe');await add(page,'Café');await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('button',{name:'Resolver intento no confirmado',exact:true}).waitFor();
    check(await page.getByRole('button',{name:'Cancelar',exact:true}).isDisabled(),true,'An uncertain charge cannot be discarded through the cart reset');
    await page.getByRole('button',{name:'Resolver intento no confirmado',exact:true}).click();
    await page.getByRole('dialog',{name:'Resolver intento de cobro',exact:true}).getByRole('button',{name:'Comprobar y resolver intento',exact:true}).click();
    await page.getByRole('button',{name:/^Cobrar y registrar/}).waitFor();check(await orderCount(),before,'Cancelling an absent attempt never creates a sale');
    check(await page.locator('.quick-cart-lines > li').count(),1,'The cart remains available after resolving an absent request');
    await pay(page,1);check(await orderCount(),before+1);check(calls.some(c=>c.name==='cancel_financial_attempt'),true);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,desktop,{loseReply:true});await search(page,'cafe');await add(page,'Café');await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.getByRole('button',{name:'Resolver intento no confirmado',exact:true}).click();const count=await orderCount();
    check(await page.getByRole('region',{name:'Guía de venta',exact:true}).getByRole('heading',{name:'Confirma el resultado del cobro',exact:true}).count(),1,'An uncertain response is never presented as a successful sale');
    await page.getByRole('dialog',{name:'Resolver intento de cobro',exact:true}).getByRole('button',{name:'Comprobar y resolver intento',exact:true}).click();
    await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();check(await orderCount(),count,'A committed request with a lost response resolves to its existing receipt');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(1,desktop,{loseReply:true});await page.goto('http://127.0.0.1:4181/?panel=1#comisiones');
    await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Darling'});const row=page.locator('tbody tr').filter({hasText:'Classic Men'});await row.getByRole('spinbutton').fill('.5');
    await page.getByRole('button',{name:/Registrar entrega/}).click();await page.getByRole('button',{name:'Resolver intento de pago',exact:true}).click();
    await page.getByRole('dialog',{name:'Resolver intento de pago',exact:true}).getByRole('button',{name:'Comprobar y resolver pago',exact:true}).click();
    await page.getByText('Pago registrado: $0,50 · Efectivo.',{exact:true}).waitFor();check(calls.filter(c=>c.name==='record_employee_payment').length,1,'A payment confirmation never repeats the delivery record');check(errors,[]);await context.close();
  }
  await sequential(async()=>{await db.exec('reset role');await db.exec(await readFile(new URL('../panel-pos-combos.sql',import.meta.url),'utf8'));});
  {
    const{page,context,errors,calls}=await prepare(2,{width:1366,height:900});const before=await orderCount();
    check(await page.getByRole('button',{name:'Combos NATGOLD',exact:true}).getAttribute('aria-pressed'),'true');
    check(await page.locator('.quick-combo-card h3').allTextContents(),['Corte Plus','Corte Premium','Corte VIP'],'Commercial bundles have a stable order');
    await page.getByRole('button',{name:'Darling',exact:true}).click();const plus=page.getByRole('article',{name:'Corte Plus',exact:true});
    await plus.getByRole('radio',{name:'Classic Men',exact:true}).check();await plus.getByRole('radio',{name:'Café',exact:true}).check();await plus.getByRole('button',{name:/^Agregar Corte Plus/}).click();
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$5,00');
    await page.getByRole('group',{name:'Sugerencias para esta venta',exact:true}).getByRole('button',{name:/Mejorar a Corte Premium/}).click();
    check(await page.locator('.quick-cart-lines > li').count(),1,'An upgrade replaces the source instead of duplicating it');check(await page.locator('.quick-total').textContent(),'Total a cobrar$8,00');
    const premium=page.getByRole('article',{name:'Corte Premium',exact:true});check(await premium.getByRole('radio',{name:'Classic Men',exact:true}).isChecked(),true);check(await premium.getByRole('radio',{name:'Café',exact:true}).isChecked(),true);
    await premium.getByRole('radio',{name:'Barba',exact:true}).check();await premium.getByRole('button',{name:/^Completar Corte Premium/}).click();
    await page.getByRole('group',{name:'Sugerencias para esta venta',exact:true}).getByRole('button',{name:/Mejorar a Corte VIP/}).click();
    const warning=page.getByRole('dialog',{name:'Revisar cambio de combo',exact:true});if(await warning.count())await warning.getByRole('button',{name:'Confirmar cambio de combo',exact:true}).click();
    const vip=page.getByRole('article',{name:'Corte VIP',exact:true});await vip.getByRole('checkbox',{name:'Limpieza facial',exact:true}).check();await vip.getByRole('checkbox',{name:'Masaje 5 min',exact:true}).check();await vip.getByRole('button',{name:/^Completar Corte VIP/}).click();
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$15,00');check(await page.locator('.quick-cart-lines > li').count(),1);
    await search(page,'cafe');await add(page,'Café');await page.getByRole('dialog',{name:'Artículo incluido en el combo',exact:true}).getByRole('button',{name:'Volver a la venta',exact:true}).click();
    check(await page.locator('.quick-cart-lines > li').count(),1,'A drink included in VIP is not silently charged again');await search(page,'');
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();await page.locator('.quick-field-help').getByText('Indica cuánto dinero recibiste para calcular el cambio.',{exact:true}).waitFor();
    await focused(page.getByLabel('Dinero recibido (USD)',{exact:true}));check(await orderCount(),before,'The checkout help never writes an incomplete sale');
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('20');await page.screenshot({path:'.test-artifacts/pos-combos-desktop.png',fullPage:true});
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();const receipt=page.getByRole('region',{name:'Venta cobrada',exact:true});await receipt.waitFor();
    const request=calls.filter(c=>c.name==='complete_sale').at(-1).body;check(request.p_lines.length,1);check(request.p_lines[0].amount,15);check(request.p_lines[0].choices,{cut:'classic',drink:'coffee',facial:'facial',massage:'massage'});
    await receipt.hover();await context.addInitScript(()=>{window.print=()=>{if(parent!==window){parent.__printedTicket=document.body.innerText;dispatchEvent(new Event('afterprint'));}};});await page.keyboard.press('F7');await page.waitForFunction(()=>typeof window.__printedTicket==='string');
    const ticket=await page.evaluate(()=>window.__printedTicket);check(ticket.includes('Tipo de corte: Classic Men'),true,'The printable receipt retains the actual cut');
    check(ticket.includes('Conservar recibo'),false,'The countdown action never prints on the customer ticket');check(ticket.includes('Cierre en pausa'),false,'The operational countdown is excluded from the ticket');
    await page.locator('#quick-receipt-title').focus();
    await page.mouse.move(0,0);await receipt.waitFor({state:'hidden',timeout:8000});check(await page.locator('.quick-cart-lines > li').count(),0,'A confirmed sale closes after its visible countdown');
    await page.getByRole('button',{name:/^Último recibo/}).click();await receipt.waitFor();check(await receipt.getByRole('progressbar').count(),0,'A reopened receipt stays available for printing');check(await orderCount(),before+1);
    await receipt.getByRole('button',{name:/^Nueva venta/}).click();await expect(page.getByLabel('Buscar servicio o producto',{exact:true})).toBeFocused();await expect(page.locator('.quick-barbers button').first()).toBeEnabled();await page.keyboard.press('F3');await focused(page.locator('.quick-barbers button').first());await page.keyboard.press('F4');await focused(page.getByLabel('Buscar servicio o producto',{exact:true}));
    check(errors,[]);await context.close();
  }
  {
    await sequential(async()=>{await db.exec('reset role');await sql("update public.mvp_services set price=6 where pos_key='corte-plus'");});
    const{page,context,errors}=await prepare(2,mobile);const plus=page.getByRole('article',{name:'Corte Plus',exact:true});
    check((await plus.getByRole('button',{name:/^Agregar Corte Plus/}).textContent()).includes('$6,00'),true,'The card price comes from the database');
    await plus.getByRole('radio',{name:'Mullet',exact:true}).check();await plus.getByRole('radio',{name:'Agua',exact:true}).check();await plus.getByRole('button',{name:/^Agregar Corte Plus/}).click();await page.locator('.quick-mobile-total').click();
    await page.keyboard.press('F9');const barber=page.getByLabel('Barbero para Corte Plus',{exact:true});await focused(barber);check(await page.locator('.quick-field-help').count(),1,'F9 explains the missing professional on mobile');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:'.test-artifacts/pos-combos-mobile.png',fullPage:true});check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(1,desktop);await page.goto('http://127.0.0.1:4181/?panel=1#configuracion');await page.getByRole('button',{name:'Catálogo y pagos',exact:true}).click();
    await page.locator('tbody tr').filter({hasText:'Corte Plus'}).getByRole('button',{name:'Composición',exact:true}).click();
    check(await page.getByRole('button',{name:'Quitar grupo 1',exact:true}).isDisabled(),true,'The required cut group cannot be removed from a closed combo');
    check(await page.getByLabel('Artículo de Opción 1.5',{exact:true}).getByRole('option',{name:'Corte con tijera',exact:true}).count(),1,'Scissors remains a valid technique in the composition editor');
    await page.getByLabel('Complemento incluido 1',{exact:true}).fill('Mascarilla incluida');await page.getByRole('button',{name:'Guardar composición',exact:true}).click();await page.getByText('Composición actualizada para los siguientes cobros.',{exact:true}).waitFor();
    check(errors,[]);await context.close();
  }
  console.log(`Advanced UI: ${checks} checks passed with real PostgreSQL RPCs.`);
}catch(e){await activePage?.screenshot({path:'.test-artifacts/advanced-ui-failure.png',fullPage:true}).catch(()=>{});console.error('Advanced UI test failed:',e.stack??e.message);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await db.close();}
