import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

// Browser fixtures exercise rendering and request behavior. PostgreSQL/RLS and
// actual RPC authorization are verified separately by test-panel.mjs.
const api = 'https://natgold-test.supabase.co';
const server = await createServer({
  mode: 'test', cacheDir: '.test-artifacts/vite-cache', server: { host: '127.0.0.1', port: 4179, strictPort: true, watch: { ignored: ['**/.test-artifacts/**'] } },
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(api), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-public-key') },
});
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
  (existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
let browser;
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const basicModules = { visit_registration: true, basic_customer_history: true, golden_customer_campaign: true, staff_checkout: true, my_checkout_activity: true };
const operationModules = { daily_operation: true, visit_registration: true, advanced_sales: true, basic_customer_history: true,
  barber_management: true, commission_management: true, configuration: true, golden_customer_campaign: true };
const visit = { id: 'visit-1', client_id: null, client_name: null, phone: null, created_at: new Date().toISOString(),
  service_name: 'Corte de cabello', amount: 12, channel: 'unknown', payment_method: 'cash', visit_type: 'new', editable: true,
  updated_at: new Date().toISOString(), gold_eligible: false, service_id: 0 };
const campaign = { cycle_id: 'cycle-1', target: 100, prize: 'Corte gratuito', terms: 'Visita pagada desde la web; un cliente por campaña.',
  approved_at: new Date().toISOString(), ended_at: null, rewarded_at: null, valid_visits: 25, winner_sale_id: null, winner_name: null };
function session(role) {
  const id = `00000000-0000-4000-8000-${role === 'owner' ? '000000000002' : role === 'reception' ? '000000000003' : '000000000001'}`;
  const payload = Buffer.from(JSON.stringify({ sub: id, exp: Math.floor(Date.now()/1000)+3600, role: 'authenticated' })).toString('base64url');
  return { access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test-signature`, refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now()/1000)+3600, user: { id, email: `${role}@test.invalid`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } };
}
async function prepare(role, viewport, { signedIn = true, loseFirstResponse = false, historyVisit = visit, confirmationFailure = null,
  passwordState = 'ready', salesFailure = false, salesDateOnly = false, modules = role==='admin' || role==='superadmin' ? operationModules : basicModules } = {}) {
  const context = await browser.newContext({ viewport });
  if (signedIn) await context.addInitScript(value => localStorage.setItem('sb-natgold-test-auth-token', JSON.stringify(value)), session(role));
  const page = await context.newPage();
  const calls = [];
  const errors = [];
  const line=(id,service,name,amount,kind='service')=>({ id,service_id:service,service_name:name,barber_id:'barber-1',barber_name:'Barbero de prueba',
    amount,commission_amount:Math.round(amount*(kind==='product'?.1:.4)*100)/100,commission_percent:kind==='product'?10:40,item_kind:kind });
  const sales=[{ id:'sales-1',client_name:'Cliente diario',payment_method:'cash',tip:1,lines:[line('sl-1',0,'Corte de cabello',12)] },
    { id:'sales-2',client_name:'Cliente transferencia',payment_method:'transfer',tip:0,lines:[line('sl-2',0,'Corte de cabello',8),line('sl-3',1,'Cejas',1)] },
    { id:'sales-3',client_name:'Cliente producto',payment_method:'cash',tip:null,lines:[line('sl-4',2,'Pomada',3,'product')] }]
    .map(s=>({ ...s,client_id:null,channel:'walk_in',created_at:salesDateOnly?'2026-12-10T05:00:00Z':new Date().toISOString(),time_recorded:!salesDateOnly,voided_at:null,void_reason:null,
      amount:s.lines.reduce((a,l)=>a+l.amount,0),subtotal:s.lines.reduce((a,l)=>a+l.amount,0),discount:0,
      commission_amount:s.lines.reduce((a,l)=>a+Math.round(l.commission_amount*100),0)/100 }));
  function salesResponse(body) {
    const selected=sales.filter(s=>(!body.p_payment_method||s.payment_method===body.p_payment_method)
      && (!body.p_barber_id||s.lines.some(l=>l.barber_id===body.p_barber_id))
      && (body.p_service_id==null||s.lines.some(l=>l.service_id===body.p_service_id))
      && (!body.p_query||[s.client_name,...s.lines.flatMap(l=>[l.service_name,l.barber_name])].join(' ').toLowerCase().includes(body.p_query.toLowerCase())));
    const valid=selected.filter(s=>!s.voided_at); const lines=valid.flatMap(s=>s.lines);
    const sum=(rows,key)=>rows.reduce((a,s)=>a+Math.round((s[key]??0)*100),0)/100;
    const revenue=sum(valid,'amount'),commissions=sum(lines,'commission_amount'),visits=valid.length;
    const stats={ revenue,commissions,balance:Math.round((revenue-commissions)*100)/100,service_commissions:sum(lines.filter(l=>l.item_kind==='service'),'commission_amount'),
      product_commissions:sum(lines.filter(l=>l.item_kind==='product'),'commission_amount'),service_revenue:sum(lines.filter(l=>l.item_kind==='service'),'amount'),
      product_revenue:sum(lines.filter(l=>l.item_kind==='product'),'amount'),discounts:0,services:lines.filter(l=>l.item_kind==='service').length,
      visits,unique_clients:0,unidentified_visits:visits,average_ticket:visits?Math.round(revenue/visits*100)/100:0,tips:sum(valid,'tip'),missing_tips:valid.filter(s=>s.tip===null).length,missing_commissions:0,
      untimed_visits:salesDateOnly?visits:0,
      series:visits&&!salesDateOnly?[{label:'09:00',revenue,commissions,balance:Math.round((revenue-commissions)*100)/100,visits}]:[],
      by_service:[...new Set(lines.map(l=>l.service_id))].map(id=>{const rows=lines.filter(l=>l.service_id===id);return{service_id:id,name:rows[0].service_name,item_kind:rows[0].item_kind,quantity:rows.length,revenue:sum(rows,'amount')};}),
      by_barber:visits?[{barber_id:'barber-1',name:'Barbero de prueba',photo_url:null,visits,revenue,commissions}]:[],
      by_payment:[...new Set(valid.map(s=>s.payment_method))].map(method=>{const rows=valid.filter(s=>s.payment_method===method);return{payment_method:method,visits:rows.length,revenue:sum(rows,'amount'),tips:sum(rows,'tip'),missing_tips:rows.filter(s=>s.tip===null).length};}) };
    return {current:stats,previous:{...stats,visits:0},register:{total:selected.length,orders:selected.slice(body.p_offset,body.p_offset+body.p_limit)}};
  }
  const team = {
    members: [
      { id: 'user-reception', email: 'recepcion@test.invalid', team_role: 'reception', barber_id: null, password_pending: false },
      { id: 'user-barber', email: 'barbero@test.invalid', team_role: 'barber', barber_id: 'barber-2', password_pending: false },
    ],
    barbers: [
      { id: 'barber-1', name: 'Barbero sin cuenta', active: true },
      { id: 'barber-2', name: 'Barbero vinculado', active: true },
    ],
  };
  let lose = loseFirstResponse;
  page.on('pageerror', error => errors.push(error.message));
  await page.route(`${api}/**`, async route => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    let data = null;
    if (path === '/auth/v1/token') data = session(role);
    else if (path === '/auth/v1/user') {
      if (request.method() === 'PUT') { calls.push({ name: 'change_password', body }); passwordState = 'ready'; }
      data = session(role).user;
    }
    else if (path === '/auth/v1/recover') { calls.push({ name: 'recover_password', body, redirect: new URL(request.url()).searchParams.get('redirect_to') }); data = {}; }
    else if (path.startsWith('/auth/')) data = {};
    else if (path === '/functions/v1/provision-employee') {
      calls.push({ name: 'provision_employee', body });
      team.members.push({ id: body.email, email: body.email, team_role: body.role, barber_id: body.barberId, password_pending: true });
      data = { email: body.email, password: 'temporary-fixture-password' };
    }
    else if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').pop(); calls.push({ name, body });
      switch (name) {
        case 'get_sales_dashboard':
          if(salesFailure) { await route.fulfill({status:500,json:{message:'No se pudieron consultar las ventas.'}});return; }
          data=salesResponse(body);break;
        case 'void_mvp_order': {
          const order=sales.find(s=>s.id===body.p_id);order.voided_at=new Date().toISOString();order.void_reason=body.p_reason;data=order;break;
        }
        case 'get_panel_access': data = passwordState === 'ready' ? { role, modules, password_state: passwordState }
          : { role: null, modules: {}, password_state: passwordState }; break;
        case 'get_panel_team': data = team; break;
        case 'get_daily_operation': data = { day: body.p_day, revenue: 100, commissions: 40, after_commissions: 60,
          services: 5, visits: 4, identified_clients: 3, unassigned_services: 0, paid_to_team: 30, pending_commissions: 25,
          by_barber: [{ id: 'barber-1', name: 'Barbero de prueba', services: 5, revenue: 100, commissions: 40 }],
          by_payment: [{ payment_method: 'cash', visits: 2, amount: 60 }, { payment_method: 'card', visits: 2, amount: 40 }],
          recent_orders: [{ id: 'order-1', created_at: visit.created_at, client_name: 'Cliente del día', services: 'Corte de cabello', payment_method: 'cash', amount: 20 }] }; break;
        case 'get_pos_catalog':
        case 'get_mvp_checkout_catalog': data = { pos_ready:true,services: [{ id: 0, name: 'Corte de cabello', slug: 'corte', active: true, price: 20, duration_minutes: 35,price_mode:'fixed' },
          { id:2,name:'Pomada',slug:'pomada',active:true,price:3,duration_minutes:0,item_kind:'product',product_commission_percent:role==='reception'?null:10 }],
          barbers: [{ id: 'barber-1', name: 'Barbero de prueba', active: true, commission_percent: role==='reception' ? null : 40, service_prices: {}, photo_url: null }],
          payment_methods: ['cash','card'] }; break;
        case 'search_mvp_clients': data = [{ id:'client-1',name:'Cliente de prueba',phone:null,contact_opt_in:null,
          acquisition_channel:'unknown',age:null,interest:null,created_at:visit.created_at,updated_at:visit.updated_at }]; break;
        case 'get_mvp_client_history': data = { visits:1,last_visit:visit.created_at,total_spent:20,usual_barber:'Barbero de prueba',services:[] }; break;
        case 'get_mvp_client_metrics': data = { registered:1,new_this_month:1,returning:0,web_clients:0 }; break;
        case 'get_mvp_dashboard': data = { by_barber: [] }; break;
        case 'get_pos_drafts': data={total:0,drafts:[]};break;
        case 'get_pos_recent_orders': data=sales;break;
        case 'record_pos_checkout':
          if (lose) { lose=false; await route.abort('failed'); return; }
          data = { id: body.p_id,amount:body.p_lines.reduce((sum,l)=>sum+l.amount,0),tip:body.p_tip,lines:[],created_at:new Date().toISOString(),
            payment_method:body.p_payment_method,channel:body.p_channel,client_name:null,client_id:body.p_client_id,cash_received:body.p_received,
            cash_change:body.p_received==null?null:body.p_received-body.p_tip-body.p_lines.reduce((sum,l)=>sum+l.amount,0) };break;
        case 'get_my_barber_activity': data = { name: 'Barbero de prueba', services: 2, generated: 15, pending: 5, paid: 10,
          line_count: 1, payment_count: 0, lines: [{ id: 'line-1', created_at: visit.created_at, service_name: 'Corte de prueba', commission: 5, status: 'pending' }], payments: [] }; break;
        case 'get_my_checkout_activity': data = { visits: 1, services: 2, collected: 35,
          payments: [{ payment_method: 'cash', visits: 1, amount: 35 }] }; break;
        case 'get_basic_catalog': data = { services: [{ id: 0, name: 'Corte de cabello', price: 12 }], payment_methods: ['cash','card'] }; break;
        case 'get_basic_gold_campaign': data = campaign; break;
        case 'record_basic_visit':
          if (lose) { lose = false; await route.abort('failed'); return; }
          data = { ...visit, id: body.p_id, amount: body.p_amount }; break;
        case 'get_basic_visits': data = { total: 1, entries: [historyVisit] }; break;
        case 'confirm_basic_gold_visit':
          if (confirmationFailure) {
            await route.fulfill({ status: 400, json: { code: '22023', message: 'Campaign validation failed', details: confirmationFailure } }); return;
          }
          data = null; break;
        case 'search_basic_clients': data = [{ id: 'client-1', name: 'Cliente Existente', phone: '+593999999999' }]; break;
        case 'get_basic_impact': data = { visits: 4, revenue: 50, new_clients: 2, returning_visits: 1, unknown_type: 0,
          web_visits: 3, web_revenue: 45, web_percentage: 75, by_day: [{ day: '2026-12-13', revenue: 50, web_visits: 3 }],
          by_channel: [{ channel: 'web', visits: 3 }, { channel: 'instagram', visits: 1 }], digital: { page_views: 120, whatsapp_clicks: 5, maps_clicks: 3 } }; break;
        case 'get_public_panel_features': data = { advanced_loyalty: false }; break;
        case 'get_mvp_loyalty_program': data = { benefits: null, review_url: 'https://g.page/r/test/review' }; break;
        case 'get_public_gold_campaign': data = { status: 'active', valid_visits: 25, target: 100, prize: 'Corte gratuito', terms: campaign.terms }; break;
        case 'get_mvp_business_settings': data = { revision: 0, name: 'NATGOLD BARBERSHOP', address: '', hours: '', phone: '', whatsapp: '', instagram: '', maps: '' }; break;
        default: {
          if (role !== 'superadmin') { await route.fulfill({ status: 403, json: { code: '42501', message: 'Module access required' } }); return; }
          data = name === 'get_gold_campaign_console' ? { ...campaign, revision: 0, archive: [] } : null;
        }
      }
    } else if (path === '/rest/v1/site_content') data = { data: { videos: [], offers: [], featured: null }, revision: 0 };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return { page, context, calls, errors };
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath });
  await mkdir('.test-artifacts', { recursive: true });
  const desktop = { width: 1440, height: 1000 }; const mobile = { width: 390, height: 844 };
  {
    const { page, context, calls, errors } = await prepare('admin', desktop, { signedIn: false });
    await page.goto('http://127.0.0.1:4179/?panel=1');
    await page.getByLabel('Correo', { exact: true }).fill('admin@test.invalid');
    await page.getByLabel('Contraseña', { exact: true }).fill('test-only-password');
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await page.getByRole('heading', { name: 'Operación del día' }).waitFor();
    await page.getByText('Restante antes de otros gastos', { exact: true }).waitFor();
    check(await page.locator('.admin-nav-desktop a').allTextContents(), ['Inicio','Caja rápida','Ventas','Clientes','Equipo','Comisiones y pagos','Configuración']);
    check(await page.locator('.control-chart,.basic-chart,canvas').count(),0,'Daily home has no charts');
    check(calls.some(call=>call.name==='get_basic_impact' || call.name==='get_panel_dashboard'),false);
    const today=await page.getByLabel('Fecha de operación').inputValue();
    const yesterday=new Date(today+'T00:00:00Z'); yesterday.setUTCDate(yesterday.getUTCDate()-1);
    const day=yesterday.toISOString().slice(0,10);
    await page.getByLabel('Fecha de operación').fill(day);
    await page.waitForResponse(response=>response.url().endsWith('/rpc/get_daily_operation') && response.request().postDataJSON().p_day===day);
    check(calls.filter(call=>call.name==='get_daily_operation').at(-1).body.p_day,day,'Single-day date selection reaches the server');
    await page.screenshot({ path: '.test-artifacts/admin-daily-desktop.png', fullPage: true });
    await page.goto('http://127.0.0.1:4179/?panel=1#estadisticas');
    await page.getByRole('heading', { name: 'Operación del día' }).waitFor();
    check(calls.some(call=>call.name==='get_panel_dashboard'),false,'Advanced analytics stay out of the administrator workspace');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('admin', mobile);
    await page.goto('http://127.0.0.1:4179/?panel=1');
    await page.getByRole('heading', { name: 'Rendimiento por barbero' }).waitFor();
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Daily overview fits mobile');
    await page.screenshot({ path: '.test-artifacts/admin-daily-mobile.png', fullPage: true });
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('reception', mobile, { loseFirstResponse: true });
    await page.goto('http://127.0.0.1:4179/?panel=1#registrar');
    await page.getByLabel('Buscar servicio o producto',{exact:true}).fill("Corte de cabello");await page.getByRole('group',{name:'Catálogo de caja'}).getByRole('button',{name:/Corte de cabello/}).click();
    await page.locator('.quick-mobile-total').click();await page.getByRole('button',{name:'Exacto',exact:true}).click();
    await page.getByRole('button',{name:/^Cobrar y registrar/}).click();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button',{name:/^Reintentar registro/}).click();
    await page.getByRole('region',{name:'Venta cobrada',exact:true}).waitFor();
    const records=calls.filter(call=>call.name==='record_pos_checkout');
    check(records.length,2); check(records[0].body,records[1].body,'Checkout retry preserves its ID and service lines');
    check(records[0].body.p_lines[0].barber_id,'barber-1','Every new service has a responsible barber');
    check(calls.some(call=>call.name==='record_basic_visit'),false,'Retired visit form is never used');
    check(await page.getByText('Comisión estimada',{exact:true}).count(),0,'Reception cannot see commission amounts');
    check(errors,[]); await context.close();
  }
  {
    const { page,context,calls,errors }=await prepare('admin',desktop);
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByRole('button',{name:'Cliente de prueba',exact:true}).click();
    await page.getByRole('heading',{name:'Visitas e historial',exact:true}).waitFor();
    check(await page.getByRole('button',{name:'Generar acceso',exact:true}).count(),0,'Client administration omits advanced loyalty tools');
    check(calls.some(call=>call.name==='get_mvp_client_rewards' || call.name==='issue_mvp_loyalty_code'),false);
    check(errors,[]); await context.close();
  }
  for (const channel of ['instagram','unknown']) {
    const { page, context, calls, errors } = await prepare('reception', mobile, {
      historyVisit: { ...visit, client_id: 'client-1', client_name: 'Giancarlo', channel },
    });
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByRole('button', { name: 'Validar Cliente de Oro', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar participación', exact: true }).click();
    await page.getByRole('heading', { name: 'Confirmar participación válida' }).waitFor({ state: 'detached' });
    check(calls.filter(call => call.name==='confirm_basic_gold_visit').length,1,`${channel} can be confirmed from history`);
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('reception', desktop, {
      historyVisit: { ...visit, client_id: 'client-1', client_name: 'Giancarlo', channel: 'instagram' },
      confirmationFailure: 'GOLD_CAMPAIGN_NOT_PUBLISHED',
    });
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByRole('button', { name: 'Validar Cliente de Oro', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar participación', exact: true }).click();
    await page.getByText('La campaña todavía no está publicada. Un administrador debe activarla desde Configuración → Cliente de Oro.', { exact: false }).waitFor();
    check(await page.getByRole('alert').count(),1,'The actual campaign failure is explained');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('reception', mobile);
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByText('1 visitas encontradas').waitFor();
    check(await page.locator('.admin-nav-desktop a').allTextContents(),['Caja rápida','Clientes','Cliente de Oro','Mi actividad']);
    check(await page.getByRole('button', { name: 'Corregir', exact: true }).count(),0);
    check(calls.some(call => call.name === 'get_basic_impact' || call.name==='get_daily_operation'),false,'Reception never loads the private daily report');
    await page.goto('http://127.0.0.1:4179/?panel=1#equipo');
    await page.getByRole('group',{name:'Catálogo de caja'}).waitFor();
    check(calls.some(call => call.name === 'get_panel_team'),false);
    await page.goto('http://127.0.0.1:4179/?panel=1#inicio');
    await page.getByRole('group',{name:'Catálogo de caja'}).waitFor();
    check(calls.some(call=>call.name==='get_daily_operation'),false,'A direct home URL never loads the private report for reception');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('superadmin', desktop);
    await page.goto('http://127.0.0.1:4179/?panel=1#oro');
    await page.getByText('Historial de participaciones', { exact: true }).waitFor();
    check(await page.locator('.admin-nav-desktop a').count(),14,'Developer navigation includes the team directory and commercial tools');
    check(await page.locator('.admin-nav-desktop').getByRole('link',{name:'Impulsa tu negocio',exact:true}).count(),1);
    check(await page.locator('.admin-nav-desktop').getByRole('link',{name:'Plataforma comercial',exact:true}).count(),1);
    check(await page.getByRole('link', { name: 'Comisiones y pagos', exact: true }).count() >= 1,true);
    await page.goto('http://127.0.0.1:4179/?panel=1#inicio');
    await page.getByRole('heading',{name:'Operación del día'}).waitFor();
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('admin', desktop, { modules: { configuration: true, barber_management: true } });
    await page.goto('http://127.0.0.1:4179/?panel=1#barberos');
    await page.getByRole('link', { name: 'Ver equipo y accesos' }).click();
    await page.getByRole('heading', { name: 'Personal del local' }).waitFor();
    const directory = page.getByRole('list', { name: 'Directorio del equipo' });
    await directory.getByText('Barbero vinculado', { exact: true }).waitFor();
    check(await directory.getByRole('listitem').count(),3,'Linked profiles appear once alongside reception and unlinked barbers');
    await page.getByRole('combobox', { name: /^Filtrar por rol/ }).selectOption('reception');
    check(await directory.getByRole('listitem').count(),1);
    await page.getByRole('button', { name: 'Agregar empleado' }).click();
    check(await page.getByRole('radio', { name: 'Recepcionista', exact: true }).isChecked(),true);
    check(await page.getByLabel('Ficha de barbero').count(),0,'Reception requires no barber profile');
    await page.getByLabel('Correo del empleado').fill('nueva-recepcionista@test.invalid');
    await page.getByRole('button', { name: 'Crear y generar contraseña' }).click();
    await page.getByLabel('Contraseña temporal', { exact: true }).waitFor();
    check(calls.find(call => call.name === 'provision_employee').body, { email: 'nueva-recepcionista@test.invalid', role: 'reception', barberId: null });
    const newReceptionist = directory.getByRole('listitem').filter({ hasText: 'nueva-recepcionista@test.invalid' });
    await newReceptionist.getByText('Recepcionista · Cambio de contraseña pendiente').waitFor();
    await page.getByRole('button', { name: 'Ocultar contraseña' }).click();
    check(await page.getByLabel('Contraseña temporal', { exact: true }).count(),0);
    await page.getByRole('combobox', { name: /^Filtrar por rol/ }).selectOption('');
    await page.getByLabel('Buscar por nombre o correo').fill('Barbero sin cuenta');
    check(await directory.getByRole('listitem').count(),1);
    await directory.getByRole('button', { name: 'Crear acceso' }).click();
    await page.getByLabel('Correo del empleado').fill('equipo@test.invalid');
    check(await page.getByLabel('Ficha de barbero').inputValue(),'barber-1');
    await page.getByRole('button', { name: 'Crear y generar contraseña' }).click();
    await page.getByLabel('Contraseña temporal', { exact: true }).waitFor();
    check(calls.filter(call => call.name === 'provision_employee').at(-1).body, { email: 'equipo@test.invalid', role: 'barber', barberId: 'barber-1' });
    await page.goto('http://127.0.0.1:4179/?panel=1#configuracion/usuarios');
    await page.getByRole('heading', { name: 'Personal del local' }).waitFor();
    await page.goto('http://127.0.0.1:4179/?panel=1#configuracion');
    await page.getByRole('link', { name: 'Usuarios', exact: true }).waitFor();
    check(await page.getByRole('button', { name: 'Módulos', exact: true }).count(),0);
    check(await page.getByRole('button', { name: 'Fidelización', exact: true }).count(),0);
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('admin', mobile, { modules: { configuration: true, basic_dashboard: true } });
    await page.goto('http://127.0.0.1:4179/?panel=1#equipo');
    await page.getByRole('button', { name: 'Más', exact: true }).click();
    await page.locator('#admin-secondary').getByRole('link', { name: 'Equipo', exact: true }).click();
    await page.getByRole('button', { name: 'Agregar empleado' }).click();
    check(await page.getByRole('radio', { name: 'Recepcionista', exact: true }).isVisible(),true,'Reception also appears in the mobile form');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,'The mobile team page has no overflow');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('barber', mobile, { signedIn: false, passwordState: 'change_required', modules: { my_barber_activity: true } });
    await page.goto('http://127.0.0.1:4179/?panel=1#configuracion');
    const login = async password => {
      await page.getByLabel('Correo', { exact: true }).fill('barber@test.invalid');
      await page.getByLabel('Contraseña', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    };
    await login('temporary-fixture-password');
    await page.getByRole('heading', { name: 'Crea tu nueva contraseña' }).waitFor();
    check(calls.some(call => call.name === 'get_my_barber_activity' || call.name === 'get_panel_team'),false);
    await page.getByLabel('Nueva contraseña', { exact: true }).fill('new-fixture-password-1');
    await page.getByLabel('Confirmar contraseña', { exact: true }).fill('different-fixture-password');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await page.getByText('Las contraseñas deben coincidir.').waitFor();
    check(calls.some(call => call.name === 'change_password'),false);
    await page.getByLabel('Confirmar contraseña', { exact: true }).fill('new-fixture-password-1');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await page.getByText('Contraseña actualizada. Inicia sesión con tu nueva contraseña.').waitFor();
    await login('new-fixture-password-1');
    await page.getByRole('heading', { name: 'Mis comisiones' }).waitFor();
    await page.getByText('Corte de prueba').waitFor();
    check(calls.find(call => call.name === 'get_my_barber_activity').body.p_barber_id,undefined,'Barber identity is selected by the database');
    check(await page.locator('.admin-nav-desktop a').allTextContents(),['Mis comisiones']);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    check(errors,[]); await context.close();
  }
  {
    const origin = 'http://127.0.0.1:4179';
    const { page, context, calls, errors } = await prepare('owner', desktop, { signedIn: false });
    await page.goto(`${origin}/?panel=1`);
    await page.getByLabel('Correo', { exact: true }).fill('owner@test.invalid');
    await page.getByRole('button', { name: '¿Olvidaste tu contraseña?' }).click();
    check(await page.getByLabel('Correo', { exact: true }).inputValue(),'owner@test.invalid');
    await page.getByRole('button', { name: 'Enviar enlace' }).click();
    await page.getByText('Si hay una cuenta con ese correo', { exact: false }).waitFor();
    check(calls.find(call => call.name === 'recover_password').redirect,`${origin}/?panel=1&recuperar=1`);
    await page.goto(`${origin}/?panel=1&recuperar=1#error_code=otp_expired`);
    await page.getByRole('heading', { name: 'El enlace de recuperación no está disponible' }).waitFor();
    const recoverySession = session('owner');
    const fragment = new URLSearchParams({ type: 'recovery', access_token: recoverySession.access_token,
      refresh_token: recoverySession.refresh_token, expires_in: '3600', token_type: 'bearer' });
    await page.goto('about:blank');
    await page.goto(`${origin}/?panel=1&recuperar=1#${fragment}`);
    await page.getByRole('heading', { name: 'Crea tu nueva contraseña' }).waitFor();
    check(new URL(page.url()).hash,'','Supabase removes recovery tokens from the URL');
    await page.reload();
    await page.getByRole('heading', { name: 'Crea tu nueva contraseña' }).waitFor();
    await page.getByLabel('Nueva contraseña', { exact: true }).fill('recovered-fixture-password');
    await page.getByLabel('Confirmar contraseña', { exact: true }).fill('recovered-fixture-password');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await page.getByText('Contraseña actualizada. Inicia sesión con tu nueva contraseña.').waitFor();
    check(new URL(page.url()).search,'?panel=1');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('reception', mobile, {
      modules: { ...basicModules, staff_checkout: true, my_checkout_activity: true },
    });
    await page.goto('http://127.0.0.1:4179/?panel=1#mi-actividad');
    await page.getByRole('heading', { name: 'Cobros por método de pago' }).waitFor();
    check(calls.some(call => call.name === 'get_my_checkout_activity'),true);
    check(calls.some(call => call.name === 'get_mvp_commission_ledger'),false);
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('owner', mobile, { signedIn: false });
    await page.goto('http://127.0.0.1:4179/fidelidad?origen=qr-espejo');
    await page.getByRole('heading', { name: 'Gracias por visitar NATGOLD' }).waitFor();
    await page.getByRole('heading', { name: 'Cliente de Oro', exact: true }).waitFor();
    check(await page.getByRole('link', { name: 'Dejar una reseña' }).count(),1);
    check(await page.getByText('Activar tarjeta', { exact: true }).count(),0);
    check(calls.some(call => call.name === 'record_basic_visit' || call.name === 'confirm_basic_gold_visit'),false,'QR has no write to physical visits');
    await page.screenshot({ path: '.test-artifacts/qr-mobile.png', fullPage: true });
    check(errors,[]); await context.close();
  }
  {
    const {page,context,calls,errors}=await prepare('admin',{width:1680,height:1000});
    await page.goto('http://127.0.0.1:4179/?panel=1#ventas');
    await page.getByRole('heading',{name:'Registro de ventas del día',exact:true}).waitFor();
    await page.locator('.sales-table tbody tr').first().waitFor();
    check(await page.getByRole('button',{name:'Semana: no incluido en el paquete actual'}).isDisabled(),true);
    check(await page.getByRole('button',{name:'Mes: no incluido en el paquete actual'}).isDisabled(),true);
    check(await page.getByText(/futuros estudios de mercado/).count(),1,'Upgrade message remains subtle and contextual');
    check(calls.filter(c=>c.name==='get_sales_dashboard').every(c=>c.body.p_from===c.body.p_to),true,'Sales starts in daily mode');
    check(await page.getByLabel('Desde',{exact:true}).count(),0,'Daily plan has no custom multi-day range');
    check(await page.locator('.sales-kpis dd').allTextContents(),['$24,00','$15,30','3','$8,00','$8,70','$1,00']);
    check(await page.evaluate(async()=>(await import('/src/salesAnalysis.ts')).ticket(2.01,2)),1.01,'Barber ticket rounds from integer cents consistently with PostgreSQL');
    check(await page.locator('.sales-table tbody tr').count(),3);
    check(await page.getByText('Sin datos comparables',{exact:true}).count(),6);
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Sales dashboard fits desktop');
    await page.getByRole('button',{name:'Contraer menú lateral'}).click();
    check(await page.locator('.admin-workspace').evaluate(e=>e.classList.contains('admin-collapsed')),true);
    await page.getByRole('button',{name:'Expandir menú lateral'}).click();
    await page.screenshot({path:'.test-artifacts/sales-desktop.png',fullPage:true});
    const currentDay=await page.getByLabel('Fecha de ventas',{exact:true}).inputValue();
    const yesterdayResponse=page.waitForResponse(r=>r.url().endsWith('/rpc/get_sales_dashboard') && r.request().postDataJSON().p_from!==currentDay);
    await page.getByRole('button',{name:'Ayer',exact:true}).click();await yesterdayResponse;
    await page.getByRole('button',{name:'Hoy',exact:true}).click();
    await page.locator('.sales-table tbody tr').first().waitFor();
    const barberResponse=page.waitForResponse(r=>r.url().endsWith('/rpc/get_sales_dashboard') && r.request().postDataJSON().p_barber_id==='barber-1');
    await page.getByRole('button',{name:'Filtrar ventas de Barbero de prueba'}).click();await barberResponse;
    await page.getByRole('button',{name:/^Transferencia \$9,00/}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.sales-table tbody tr').length===1);
    check(await page.locator('.sales-table tbody tr').count(),1,'Payment cross-filter updates the register');
    check(calls.filter(c=>c.name==='get_sales_dashboard').at(-1).body.p_payment_method,'transfer');
    const downloadEvent=page.waitForEvent('download');
    await page.getByRole('button',{name:'Exportar CSV'}).click();
    const download=await downloadEvent;const csv=await readFile(await download.path(),'utf8');
    check(csv.includes('Cliente transferencia')&&!csv.includes('Cliente diario'),true,'CSV respects combined dashboard filters');
    const clearResponse=page.waitForResponse(r=>r.url().endsWith('/rpc/get_sales_dashboard')&&!r.request().postDataJSON().p_payment_method&&!r.request().postDataJSON().p_barber_id);
    await page.getByRole('button',{name:'Limpiar filtros'}).click();await clearResponse;
    await page.getByLabel('Buscar ventas',{exact:true}).fill('no-such-client');
    await page.getByText('Sin ventas para la fecha y los filtros seleccionados.').waitFor();
    check(await page.locator('.sales-kpis dd').first().textContent(),'$0,00');
    await page.getByRole('button',{name:'Limpiar filtros'}).click();
    await page.getByRole('button',{name:'Ver detalle de venta de Cliente diario',exact:true}).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button',{name:'Anular venta',exact:true}).click();
    await page.getByLabel('Motivo de anulación').fill('Registro de prueba duplicado');
    await page.getByRole('button',{name:'Confirmar anulación'}).click();
    await page.getByText('Venta anulada. Los indicadores y las comisiones se han actualizado.').waitFor();
    check(calls.find(c=>c.name==='void_mvp_order').body.p_reason,'Registro de prueba duplicado');
    await page.getByRole('button',{name:'Cerrar detalle',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.sales-kpis dd')?.textContent==='$12,00');
    check(errors,[]);await context.close();
  }
  {
    const {page,context,errors}=await prepare('admin',mobile);
    await page.goto('http://127.0.0.1:4179/?panel=1#ventas');
    await page.locator('.sales-table tbody tr').first().waitFor();
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Sales fits mobile without horizontal page scrolling');
    check(await page.locator('.sales-table tbody tr').first().evaluate(e=>getComputedStyle(e).display),'grid','Mobile register uses compact cards');
    await page.getByLabel('Indicador de evolución').selectOption('commissions');
    await page.getByLabel('Distribución de servicios').selectOption('revenue');
    await page.getByLabel('Ordenar barberos').selectOption('commissions');
    await page.getByText('Resumen para el cierre diario',{exact:false}).click();
    await page.getByText('Importes registrados; la conciliación con el dinero recibido está pendiente.',{exact:false}).waitFor();
    await page.screenshot({path:'.test-artifacts/sales-mobile.png',fullPage:true});
    await page.getByRole('button',{name:'Ver detalle de venta de Cliente transferencia'}).click();
    check(await page.getByRole('dialog').evaluate(e=>e.getBoundingClientRect().width<=innerWidth),true,'Detail drawer fits a mobile viewport');
    await page.keyboard.press('Escape');check(await page.getByRole('dialog').count(),0);
    check(errors,[]);await context.close();
  }
  {
    const {page,context,calls,errors}=await prepare('superadmin',desktop);
    // Midweek makes week-to-date differ from today, including when this suite runs on Monday.
    await page.clock.install({time:new Date('2026-12-16T15:00:00-05:00')});
    await page.goto('http://127.0.0.1:4179/?panel=1#ventas');
    await page.getByRole('button',{name:'Esta semana',exact:true}).click();
    await page.locator('.sales-table tbody tr').first().waitFor();
    check(calls.filter(c=>c.name==='get_sales_dashboard').some(c=>c.body.p_from!==c.body.p_to),true,'Developer retains extended review access');
    check(errors,[]);await context.close();
  }
  {
    const {page,context,calls,errors}=await prepare('admin',desktop);
    await page.goto('http://127.0.0.1:4179/?panel=1#equipo/barberos');
    await page.getByRole('heading',{name:'Rendimiento de barberos',exact:true}).waitFor();
    await page.getByLabel('Fecha de rendimiento',{exact:true}).waitFor();
    check(await page.getByRole('button',{name:'Semana',exact:true}).isDisabled(),true);
    check(await page.getByRole('button',{name:'Mes',exact:true}).isDisabled(),true);
    check(calls.filter(c=>c.name==='get_mvp_dashboard').every(c=>c.body.p_from===c.body.p_to),true,'Team performance cannot bypass the daily package');
    check(errors,[]);await context.close();
  }
  {
    const {page,context,calls,errors}=await prepare('admin',mobile);
    await page.goto('http://127.0.0.1:4179/?panel=1#registrar');
    await page.getByLabel('Buscar servicio o producto',{exact:true}).fill("Pomada");await page.getByRole('group',{name:'Catálogo de caja'}).getByRole('button',{name:/Pomada/}).click();
    await page.locator('.quick-mobile-total').click();
    await page.getByLabel('Propina (USD)',{exact:false}).fill('1');
    check(await page.locator('.desk-total').textContent(),'Total a cobrar$4,00','Checkout separates product value and tip');
    check(await page.locator('.quick-cart').getByText('$0,30',{exact:true}).count(),1,'Product commission estimate uses its catalog percentage');
    await page.getByRole('button',{name:'Exacto',exact:true}).click();await page.getByRole('button',{name:/^Cobrar y registrar/}).click();
    const receipt=page.getByRole('region',{name:'Venta cobrada',exact:true});await receipt.waitFor();
    check(await receipt.locator('.quick-receipt-total dd').textContent(),'$4,00','Receipt includes the paid tip in the total');
    check(await receipt.locator('.quick-receipt-totals > div').filter({hasText:'Propina'}).locator('dd').textContent(),'$1,00','Receipt shows the tip separately');
    const body=calls.find(c=>c.name==='record_pos_checkout').body;
    check([body.p_lines[0].service_id,body.p_lines[0].amount,body.p_tip],[2,3,1],'Tip travels independently from product revenue');
    check(errors,[]);await context.close();
  }
  {
    const {page,context,errors}=await prepare('admin',mobile,{salesFailure:true});
    await page.goto('http://127.0.0.1:4179/?panel=1#ventas');
    await page.getByRole('alert').waitFor();check(await page.getByRole('button',{name:'Reintentar',exact:true}).count(),1);
    check(await page.locator('.sales-kpis').count(),0,'Failure never displays invented zero metrics');
    check(errors,[]);await context.close();
  }
  {
    const {page,context,errors}=await prepare('admin',mobile,{salesDateOnly:true});
    await page.goto('http://127.0.0.1:4179/?panel=1#ventas');
    await page.locator('.sales-table tbody tr').first().waitFor();
    await page.getByLabel('Fecha de ventas',{exact:true}).fill('2026-12-10');
    await page.getByText('Sin horarios registrados para mostrar una distribución por hora.').waitFor();
    check(await page.locator('.sales-line-chart').count(),0,'Date-only imports do not invent an hourly distribution');
    check((await page.locator('.sales-table tbody').textContent()).includes('00:00'),false);
    check(await page.locator('.sales-table tbody tr').first().getByText(/Sin hora registrada/).count(),1);
    check(await page.locator('.sales-kpis dd').first().textContent(),'$24,00','Unrecorded times do not remove revenue from daily KPIs');
    const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar CSV'}).click();
    const csv=await readFile(await (await downloadEvent).path(),'utf8');
    check(csv.includes('Sin hora registrada')&&!csv.includes('00:00'),true,'CSV preserves the precision of the source');
    await page.getByRole('button',{name:'Ver detalle de venta de Cliente diario'}).click();
    check(await page.getByRole('dialog').getByText(/Sin hora registrada/).count(),1);
    check(errors,[]);await context.close();
  }
  console.log(`Panel UI: ${checks} checks passed (desktop and mobile).`);
} catch (error) {
  console.error('Panel UI test failed:', error.stack || error.message);
  process.exitCode = 1;
} finally { await browser?.close(); await server.close(); }
