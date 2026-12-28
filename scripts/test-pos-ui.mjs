import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile,mkdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
// Real PostgreSQL RPCs behind a local HTTP adapter; never connects to live Supabase.
const db=new PGlite();const api='https://natgold-pos-test.supabase.co';let browser;let activePage;let checks=0;let queue=Promise.resolve();
let setReturning=new Set();
let compositeReturning=new Set();
const sql=(s,args=[])=>db.query(s,args);const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const uid=n=>`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const server=await createServer({mode:'test',cacheDir:'.test-artifacts/pos-vite-cache',server:{host:'127.0.0.1',port:4180,strictPort:true,watch:{ignored:['**/.test-artifacts/**']}},
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('test-public-key')}});
function sequential(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
function session(n){return{access_token:`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:uid(n),exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')}.test`,
  refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
  user:{id:uid(n),email:`pos${n}@test.invalid`,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};}
async function prepare(n,viewport,{loseReply=false}={}){
  const context=await browser.newContext({viewport});await context.addInitScript(s=>localStorage.setItem('sb-natgold-pos-test-auth-token',JSON.stringify(s)),session(n));
  const page=await context.newPage();activePage=page;const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));let lost=false;
  await page.route(`${api}/**`,async route=>{const request=route.request();const path=new URL(request.url()).pathname;const body=request.postDataJSON();
    if(path.startsWith('/auth/')){await route.fulfill({json:session(n).user});return;}
    if(path==='/rest/v1/site_content'){await route.fulfill({json:{data:{videos:[],offers:[],featured:null},revision:0}});return;}
    if(!path.startsWith('/rest/v1/rpc/')){await route.fulfill({json:null});return;}
    const name=path.split('/').pop();calls.push({name,body});
    if(!/^[a-z_]+$/.test(name)||Object.keys(body??{}).some(k=>!/^p_[a-z_]+$/.test(k))){await route.fulfill({status:400,json:{message:'Invalid test route'}});return;}
    try{const data=await sequential(async()=>{await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);await db.exec('set role authenticated');
      const args=Object.values(body??{}).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v);
      const call=`public.${name}(${Object.keys(body??{}).map((k,i)=>`${k}=>$${i+1}`).join(',')})`;
      const statement=compositeReturning.has(name)?`select to_jsonb(r) as value from ${call} r`:`select ${call} as value`;
      const result=await sql(statement,args);return setReturning.has(name)?result.rows.map(r=>r.value):result.rows[0]?.value;});
      if(name==='complete_sale'&&loseReply&&!lost){lost=true;await route.abort('failed');return;}
      await route.fulfill({json:data??null});
    }catch(e){await route.fulfill({status:400,json:{code:e.code??'TEST',message:e.message,details:e.detail??null}});}
  });
  await page.goto('http://127.0.0.1:4180/?panel=1#registrar');await page.getByRole('group',{name:'Catálogo de caja'}).waitFor();
  return{page,context,errors,calls};
}
async function add(page,name,amount,{drink,finish}={}){
  if(!await page.locator('.quick-catalog').getByRole('button',{name:new RegExp(name)}).count())await search(page,name);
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
  await sql('insert into public.campaign_owners values($1)',[uid(1)]);await sql('insert into public.reception_staff values($1)',[uid(2)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50),($2,'Aaron',40)",[uid(10),uid(11)]);
  setReturning=new Set((await sql("select proname from pg_proc where pronamespace='public'::regnamespace and proretset")).rows.map(r=>r.proname));
  compositeReturning=new Set((await sql("select p.proname from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace and t.typtype='c'")).rows.map(r=>r.proname));
  await mkdir('.test-artifacts',{recursive:true});await server.listen();
  browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  const desktop={width:1680,height:1050},mobile={width:390,height:844};
  {
    const{page,context,errors}=await prepare(1,desktop);await page.getByRole('button',{name:'Darling',exact:true}).click();
    await page.screenshot({path:'.test-artifacts/quick-registration-header.png',fullPage:true});await add(page,'Corte Plus',5,{drink:'Agua'});check(await page.locator('.quick-total').textContent(),'Total a cobrar$5,00');
    await pay(page,10);check(await page.locator('.quick-receipt-change strong').textContent(),'$5,00');check(await orderCount(),1);
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop);await page.getByRole('button',{name:'Aaron',exact:true}).click();
    await add(page,'Classic Men',5);await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});await modal.getByLabel('Nombre',{exact:true}).fill('Cliente POS prueba');
    await modal.getByRole('button',{name:'Guardar y continuar venta'}).click();await page.locator('.quick-selected-client').getByText('Cliente POS prueba',{exact:true}).waitFor();
    check(await page.locator('.quick-cart-lines > li').count(),1,'Creating a client preserves the cart');
    await search(page,'lavado');await add(page,'Lavado capilar',1.5);await search(page,'cafe');await add(page,'Café');
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('10');
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$7,25');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    check(await page.getByText('Comisión estimada',{exact:true}).count(),0);
    await page.screenshot({path:'.test-artifacts/quick-sale-desktop.png',fullPage:true});
    await pay(page,10);const body=calls.find(c=>c.name==='complete_sale').body;check(body.p_lines.length,3);check(body.p_client_id!==null,true);
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,mobile);await search(page,'cafe');await add(page,'Café');await add(page,'Café');
    await search(page,'capuchino');await add(page,'Capuchino');await page.locator('.quick-mobile-total').click();
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$3,50');check(await page.getByLabel('Cantidad de Café',{exact:true}).textContent(),'2');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:'.test-artifacts/quick-sale-mobile.png',fullPage:true});await pay(page,5);
    check(calls.find(c=>c.name==='complete_sale').body.p_lines.every(l=>l.barber_id===null),true,'Product-only checkout does not invent a barber');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop);await page.getByRole('button',{name:'Darling',exact:true}).click();
    await add(page,'Corte Premium',8,{drink:'Café',finish:'Cejas'});await search(page,'lavado');
    await page.getByRole('group',{name:'Catálogo de caja'}).getByRole('button',{name:/Lavado capilar/}).click();
    await page.getByRole('dialog',{name:'Artículo incluido en el combo'}).getByRole('button',{name:'Volver a la venta'}).click();
    check(await page.locator('.quick-cart-lines > li').count(),1);check(await page.locator('.quick-total').textContent(),'Total a cobrar$8,00');
    await pay(page,10);check(calls.find(c=>c.name==='complete_sale').body.p_lines.length,1,'Included components never become paid lines');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,desktop);await page.getByRole('button',{name:'Darling',exact:true}).click();
    await page.keyboard.press('F4');await page.keyboard.type('decoloracion');await add(page,'mechas o rayitos',45);await pay(page,50);
    check(await page.locator('.quick-receipt-change strong').textContent(),'$5,00');check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(1,desktop);await page.getByRole('button',{name:'Darling',exact:true}).click();
    await add(page,'Corte Plus',5,{drink:'Agua'});const before=await orderCount();await page.keyboard.press('F8');
    await page.getByText('Borrador guardado.',{exact:true}).waitFor();check(await orderCount(),before);
    await search(page,'cafe');await add(page,'Café');await page.getByRole('button',{name:'Borradores (1)',exact:true}).click();
    await page.getByRole('button',{name:'Recuperar venta',exact:true}).click();await page.getByRole('button',{name:'Descartar y continuar'}).click();
    await page.getByText('Venta recuperada. Revisa los importes antes de cobrar.').waitFor();check(await page.locator('.quick-total').textContent(),'Total a cobrar$5,00');
    await pay(page,10);check(await orderCount(),before+1);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop,{loseReply:true});await search(page,'cafe');await add(page,'Café');const before=await orderCount();
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();
    await page.getByRole('alert').waitFor();check(await orderCount(),before+1,'Lost confirmation may follow a successful commit');
    check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).isDisabled(),true,'Unconfirmed checkout stays immutable');
    page.on('dialog',dialog=>dialog.accept());await page.reload();await page.getByRole('button',{name:/Reintentar registro/}).waitFor();
    check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),'1','An unconfirmed checkout survives a page reload');
    await page.getByRole('button',{name:/Reintentar registro/}).click();await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();
    const attempts=calls.filter(c=>c.name==='complete_sale');check(attempts[0].body,attempts[1].body);check(await orderCount(),before+1,'Retry does not charge twice');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop,{loseReply:true});await search(page,'cafe');await add(page,'Café');const before=await orderCount();
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();
    await page.getByRole('alert').waitFor();await page.getByRole('button',{name:'Consultar confirmación',exact:true}).click();
    await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();
    check(calls.filter(c=>c.name==='complete_sale').length,1);check(await orderCount(),before+1);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,{width:1366,height:768});await page.getByRole('button',{name:'Darling',exact:true}).click();
    await add(page,'Classic Men',5);
    let suggestions=page.getByRole('group',{name:'Sugerencias para esta venta'});
    check((await suggestions.getByRole('button',{name:/Mejorar a Corte Premium/}).textContent()).includes('3,00'),true,'A basic cut offers a reference priced upgrade');
    await suggestions.getByRole('button',{name:/Mejorar a Corte Premium/}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$5,00','Canceling an improvement preserves the current sale');
    await search(page,'lavado');await add(page,'Lavado capilar',1.5);await search(page,'cafe');await add(page,'Café');await search(page,'');
    check((await suggestions.getByRole('button',{name:/Mejorar a Corte Premium/}).textContent()).includes('0,75'),true,'The proposed difference credits the wash and coffee already in the cart');
    await page.getByRole('button',{name:'Ocultar sugerencias de esta venta'}).click();check(await suggestions.count(),0,'Recommendations can be dismissed');
    await page.getByRole('button',{name:'Aumentar cantidad de Café',exact:true}).click();await suggestions.waitFor();
    await page.getByRole('button',{name:'Disminuir cantidad de Café',exact:true}).click();
    check(await suggestions.count(),0,'Dismissal remains stable for identical cart contents');
    await page.getByRole('button',{name:'Aaron',exact:true}).click();
    await search(page,'a');
    check(await page.locator('.quick-catalog-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),4,'Four compact columns fit at 1366 px');
    check((await page.locator('.quick-tile').first().boundingBox()).height<105,true,'Catalog cards are compact');
    check((await page.locator('.quick-customer').boundingBox()).height<65,true,'Customer fits in one compact bar');
    check((await page.getByRole('group',{name:'Barberos activos',exact:true}).boundingBox()).height<65,true,'Barber photo cards fit in one compact row');
    check((await page.locator('.quick-checkout').boundingBox()).y+(await page.locator('.quick-checkout').boundingBox()).height<=768,true,'Checkout remains visible on a laptop screen');
    check((await page.locator('.quick-save-actions').boundingBox()).y+(await page.locator('.quick-save-actions').boundingBox()).height<=768,true,'Draft actions also remain visible');
    await page.screenshot({path:'.test-artifacts/quick-sale-compact.png',fullPage:true});
    await suggestions.getByRole('button',{name:/Mejorar a Corte Premium/}).click();const modal=page.getByRole('dialog',{name:'Corte Premium',exact:true});
    check(await modal.getByLabel('Café',{exact:true}).isChecked(),true,'The existing drink becomes the suggested included choice');
    await modal.getByRole('button',{name:'Usar referencia',exact:true}).click();await modal.getByLabel('Cejas',{exact:true}).check();
    check((await modal.locator('.quick-upgrade-preview').textContent()).includes('$8,00'),true,'Preview shows the new subtotal before confirmation');
    const applyBox=await modal.getByRole('button',{name:'Aplicar mejora',exact:true}).boundingBox();
    check(applyBox.y+applyBox.height<=768,true,'Improvement confirmation stays visible on a laptop screen');
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$7,25','Preview does not change the cart');
    await page.screenshot({path:'.test-artifacts/quick-sale-upgrade.png',fullPage:true});
    await modal.getByRole('button',{name:'Aplicar mejora',exact:true}).click();
    check(await page.locator('.quick-cart-lines > li').count(),1,'Upgrade replaces the cut and absorbs the included extras');
    check(await page.locator('.quick-total').textContent(),'Total a cobrar$8,00');
    check(await suggestions.getByRole('button',{name:/Lavado capilar|Café|cejas/i}).count(),0,'Do not recommend components already included in Premium');
    await pay(page,10);const body=calls.find(c=>c.name==='complete_sale').body;
    check(body.p_lines.length,1,'Only the confirmed combo is charged');
    check(Number(await sequential(async()=>{await db.exec('reset role');return value('select sum(commission_amount) as value from public.mvp_sales where order_id=$1',[body.p_id]);})),4,'Changing the next professional preserves Darling on the existing cut');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,{width:1366,height:768});await page.getByRole('button',{name:'Darling',exact:true}).click();
    await add(page,'Classic Men',7);await search(page,'monster');await add(page,'Energizante Monster');await search(page,'cafe');await add(page,'Café');await search(page,'');
    const catalogTop=await page.locator('.quick-customer').evaluate(e=>e.getBoundingClientRect().top+scrollY);const before=await orderCount();
    await pay(page,20);const receipt=page.getByRole('region',{name:'Venta cobrada',exact:true});await receipt.waitFor();
    check(await page.locator('.quick-cart').getByRole('region',{name:'Venta cobrada',exact:true}).count(),1,'The receipt replaces the checkout in the right panel');
    check(await receipt.locator('.quick-receipt-total dd').textContent(),'$10,75');
    check(await receipt.locator('.quick-receipt-totals').getByText('$20,00',{exact:true}).count(),1);
    check(await receipt.locator('.quick-receipt-change strong').textContent(),'$9,25','Keep the server-confirmed change prominent');
    check(await page.locator('.quick-customer').evaluate(e=>e.getBoundingClientRect().top+scrollY),catalogTop,'A confirmation does not move the catalog');
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).count(),0,'A paid receipt has no charge button');
    await page.clock.install();await page.clock.fastForward(8000);check(await receipt.count(),1,'The receipt does not disappear on a timer');
    await page.keyboard.press('F9');check(calls.filter(c=>c.name==='complete_sale').length,1,'F9 cannot charge a paid receipt again');
    await receipt.getByRole('button',{name:'Ver detalle',exact:true}).click();await page.getByRole('dialog',{name:'Detalle de venta',exact:true}).waitFor();
    await page.getByRole('button',{name:'Cerrar detalle',exact:true}).click();check(await receipt.count(),1,'Closing detail preserves the receipt');
    await search(page,'Classic Men');await page.getByRole('group',{name:'Catálogo de caja'}).getByRole('button',{name:/Classic Men/}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();check(await receipt.count(),1,'Canceling a configured item preserves the receipt');
    await page.screenshot({path:'.test-artifacts/quick-sale-receipt-desktop.png',fullPage:false});
    await receipt.getByRole('button',{name:/^Nueva venta/}).click();check(await receipt.count(),0,'New sale dismisses the receipt');
    check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),'','Cash does not carry over to the next sale');
    check(await orderCount(),before+1,'Starting a new sale does not create another order');
    await search(page,'cafe');await add(page,'Café');await pay(page,1);await search(page,'capuchino');await add(page,'Capuchino');
    check(await receipt.count(),0,'Adding a fixed-price item starts the next cart');
    check(await page.locator('.quick-cart-lines > li').count(),1);check(await page.locator('.quick-total').textContent(),'Total a cobrar$2,00');
    check(await orderCount(),before+2,'Adding the next item does not create a third order');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,mobile);await search(page,'cafe');await add(page,'Café');await page.locator('.quick-mobile-total').click();
    await page.getByRole('group',{name:'Método de pago',exact:true}).getByRole('button',{name:'Tarjeta',exact:true}).click();
    await page.getByLabel('Propina (USD)',{exact:true}).fill('1');await page.getByRole('button',{name:'Asignar a empleado',exact:true}).click();await page.getByLabel('Empleado 1',{exact:true}).selectOption({label:'Darling'});await page.getByLabel('Propina 1 (USD)',{exact:true}).fill('1');await page.getByLabel('Referencia de pago (opcional)',{exact:true}).fill('PRUEBA-123');
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();const receipt=page.getByRole('region',{name:'Venta cobrada',exact:true});await receipt.waitFor();
    check(await receipt.isVisible(),true,'Mobile shows the confirmed receipt instead of hiding the cleared cart');
    check(await receipt.locator('.quick-receipt-total dd').textContent(),'$1,75','The paid total includes the tip');
    check(await receipt.getByText('Tarjeta',{exact:true}).count(),1);check(await receipt.getByText('Referencia: PRUEBA-123',{exact:true}).count(),1);
    check(await receipt.locator('.quick-receipt-change').count(),0,'Card receipts do not show cash change');
    check(await page.locator('.quick-mobile-total').textContent(),'Ver recibo de la venta$1,75','Mobile access shows the paid amount');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await receipt.scrollIntoViewIfNeeded();await page.screenshot({path:'.test-artifacts/quick-sale-receipt-mobile.png',fullPage:false});
    await page.waitForFunction(()=>{const button=document.querySelector('.quick-receipt-actions .admin-primary');return button&&!button.disabled;});
    await page.keyboard.press('F1');check(await receipt.count(),0,'F1 starts a new sale from the receipt');await page.locator('.quick-mobile-total').click();
    check(await page.getByLabel('Propina (USD)',{exact:true}).inputValue(),'');check(await page.getByLabel('Dinero recibido (USD)',{exact:true}).inputValue(),'');
    check(calls.filter(c=>c.name==='complete_sale').length,1);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(1,desktop);await search(page,'cafe');await add(page,'Café');await pay(page,1);
    await page.getByRole('region',{name:'Venta cobrada',exact:true}).getByRole('button',{name:'Ver detalle',exact:true}).click();
    const drawer=page.getByRole('dialog',{name:'Detalle de venta',exact:true});await drawer.getByRole('button',{name:'Anular venta',exact:true}).click();
    await drawer.getByLabel('Motivo de anulación',{exact:true}).fill('Error de prueba');await drawer.getByRole('button',{name:'Confirmar anulación',exact:true}).click();
    await drawer.getByText('Venta anulada. Los indicadores y las comisiones se han actualizado.',{exact:true}).waitFor();
    await drawer.getByRole('button',{name:'Cerrar detalle',exact:true}).click();const receipt=page.getByRole('region',{name:'Venta anulada',exact:true});await receipt.waitFor();
    check(await receipt.locator('.quick-receipt-change').count(),0,'A voided receipt no longer asks staff to give change');
    check(await receipt.getByText('Importe original',{exact:true}).count(),1);check(await receipt.getByRole('button',{name:/^Nueva venta/}).count(),1);
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,{width:1366,height:768});await search(page,'lavado');await add(page,'Lavado capilar',6);
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('6');
    check(await page.locator('.quick-cart').getByText('Selecciona un barbero para Lavado capilar.',{exact:true}).count(),1,'Explain the exact blocker inside the sale summary');
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).getAttribute('data-blocked'),'true');
    check(calls.filter(c=>c.name==='complete_sale').length,0,'Incomplete sales never reach checkout');
    await page.screenshot({path:'.test-artifacts/quick-sale-blocked.png',fullPage:false});
    await page.getByRole('button',{name:'Elegir barbero',exact:true}).click();
    await page.waitForFunction(()=>document.activeElement?.id.startsWith('quick-barber-'));
    check(await page.getByLabel('Barbero para Lavado capilar',{exact:true}).evaluate(el=>document.activeElement===el),true,'The repair action focuses the missing field');
    await page.getByLabel('Barbero para Lavado capilar',{exact:true}).selectOption({label:'Darling'});
    check(await page.getByText('Selecciona un barbero para Lavado capilar.',{exact:true}).count(),0);
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).isEnabled(),true,'Completing the professional unlocks a valid sale');
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('5');
    await page.locator('.quick-cart').getByText('Faltan $1,00 para cubrir el total de $6,00.',{exact:true}).waitFor();
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).getAttribute('data-blocked'),'true');
    await pay(page,6);const receipt=page.getByRole('region',{name:'Venta cobrada',exact:true});
    check(await receipt.locator('.quick-receipt-change strong').textContent(),'$0,00');
    check(await receipt.getByRole('heading',{name:'Resumen de venta',exact:true}).count(),1,'Success stays inside the sale summary');
    check(await receipt.locator('.quick-success-ring').evaluate(el=>getComputedStyle(el).animationName),'quick-success-ring','The confirmed receipt animates');
    await receipt.evaluate(el=>el.getAnimations({subtree:true}).forEach(animation=>animation.finish()));
    await page.screenshot({path:'.test-artifacts/quick-sale-animated-success.png',fullPage:false});
    await page.emulateMedia({reducedMotion:'reduce'});
    check(await receipt.locator('.quick-success-ring').evaluate(el=>getComputedStyle(el).animationName),'none','Respect reduced motion preferences');
    check(await receipt.locator('.quick-success-ring').evaluate(el=>getComputedStyle(el).strokeDashoffset),'0px','The success mark remains visible without animation');
    check(calls.filter(c=>c.name==='complete_sale').length,1);check(errors,[]);await context.close();
  }
  {
    const{page,context,errors,calls}=await prepare(2,desktop);
    await page.evaluate(async()=>{const api=await import('/src/quickSaleApi.ts');const catalog=await api.readPosCatalog();
      const darling=catalog.barbers.find(b=>b.name==='Darling');
      const makeLine=(name,amount,barberId)=>({id:crypto.randomUUID(),serviceId:catalog.services.find(i=>i.name===name).id,amount,barberId,quantity:1,choices:{},note:'',promotionId:'',asExtra:false});
      await api.savePosDraft(crypto.randomUUID(),null,'draft',{client:null,barberId:'',lines:[makeLine('Classic Men','5',darling.id),makeLine('Lavado capilar','6','')],payment:'cash',channel:'unknown',tip:'',reference:'',note:''});
    });
    await page.reload();await page.getByRole('button',{name:/Borradores \(/}).click();await page.getByRole('button',{name:'Recuperar venta',exact:true}).last().click();
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('11');await page.getByLabel('Barbero para Lavado capilar',{exact:true}).selectOption({label:'Aaron'});
    await pay(page,11);const body=calls.find(c=>c.name==='complete_sale').body;
    check(body.p_lines.map(line=>line.barber_id),[uid(10),uid(11)],'Repairing one missing professional preserves the other professional');
    check(errors,[]);await context.close();
  }
  {
    const{page,context,errors}=await prepare(2,desktop);await search(page,'cafe');await add(page,'Café');const before=await orderCount();
    await sequential(async()=>{await db.exec('reset role');await sql("update public.mvp_services set price=1 where pos_key='cafe'");});
    await page.getByLabel('Dinero recibido (USD)',{exact:true}).fill('.75');await page.getByRole('button',{name:/^Cobrar y registrar/}).click();
    await page.getByRole('alert').filter({hasText:'La tarifa cambió'}).waitFor();
    check(await orderCount(),before,'A rejected stale price does not create a sale');
    await page.getByRole('button',{name:'Actualizar catálogo',exact:true}).click();
    await page.locator('.quick-cart').getByText('La tarifa autorizada de Café es $1,00. Revisa su precio.',{exact:true}).waitFor();
    check(await page.getByRole('button',{name:/^Cobrar y registrar/}).getAttribute('data-blocked'),'true');
    await page.getByRole('button',{name:'Revisar precio',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Café',exact:true});
    check(await dialog.getByLabel('Precio aplicado (USD)',{exact:true}).inputValue(),'1');
    await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();await pay(page,1);
    check(await page.locator('.quick-receipt-total dd').textContent(),'$1,00');check(await orderCount(),before+1);check(errors,[]);await context.close();
  }
  console.log(`POS UI: ${checks} checks passed with real PostgreSQL RPCs.`);
}catch(e){await activePage?.screenshot({path:'.test-artifacts/quick-sale-failure.png',fullPage:true}).catch(()=>{});console.error('POS UI test failed:',e.stack??e.message);process.exitCode=1;}
finally{await browser?.close();await server.close();await queue;await db.close();}
