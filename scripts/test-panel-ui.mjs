import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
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
  passwordState = 'ready', modules = role==='admin' || role==='superadmin' ? operationModules : basicModules } = {}) {
  const context = await browser.newContext({ viewport });
  if (signedIn) await context.addInitScript(value => localStorage.setItem('sb-natgold-test-auth-token', JSON.stringify(value)), session(role));
  const page = await context.newPage();
  const calls = [];
  const errors = [];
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
        case 'get_panel_access': data = passwordState === 'ready' ? { role, modules, password_state: passwordState }
          : { role: null, modules: {}, password_state: passwordState }; break;
        case 'get_panel_team': data = team; break;
        case 'get_daily_operation': data = { day: body.p_day, revenue: 100, commissions: 40, after_commissions: 60,
          services: 5, visits: 4, identified_clients: 3, unassigned_services: 0, paid_to_team: 30, pending_commissions: 25,
          by_barber: [{ id: 'barber-1', name: 'Barbero de prueba', services: 5, revenue: 100, commissions: 40 }],
          by_payment: [{ payment_method: 'cash', visits: 2, amount: 60 }, { payment_method: 'card', visits: 2, amount: 40 }],
          recent_orders: [{ id: 'order-1', created_at: visit.created_at, client_name: 'Cliente del día', services: 'Corte de cabello', payment_method: 'cash', amount: 20 }] }; break;
        case 'get_mvp_checkout_catalog': data = { services: [{ id: 0, name: 'Corte de cabello', slug: 'corte', active: true, price: 20, duration_minutes: 35 }],
          barbers: [{ id: 'barber-1', name: 'Barbero de prueba', active: true, commission_percent: role==='reception' ? null : 40, service_prices: {}, photo_url: null }],
          payment_methods: ['cash','card'] }; break;
        case 'search_mvp_clients': data = [{ id:'client-1',name:'Cliente de prueba',phone:null,contact_opt_in:null,
          acquisition_channel:'unknown',age:null,interest:null,created_at:visit.created_at,updated_at:visit.updated_at }]; break;
        case 'get_mvp_client_history': data = { visits:1,last_visit:visit.created_at,total_spent:20,usual_barber:'Barbero de prueba',services:[] }; break;
        case 'get_mvp_client_metrics': data = { registered:1,new_this_month:1,returning:0,web_clients:0 }; break;
        case 'get_mvp_dashboard': data = { by_barber: [] }; break;
        case 'record_mvp_order':
          if (lose) { lose=false; await route.abort('failed'); return; }
          data = { id: body.p_id, amount: 20, lines: [] }; break;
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
    check(await page.locator('.admin-nav-desktop a').allTextContents(), ['Inicio','Registrar servicio','Ventas','Clientes','Equipo','Comisiones y pagos','Configuración']);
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
    await page.getByRole('group',{name:'Servicios activos'}).getByRole('button',{name:/Corte de cabello/}).click();
    await page.getByRole('button',{name:'Registrar servicio',exact:true}).click();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button',{name:'Registrar servicio',exact:true}).click();
    await page.getByText('Venta registrada ·', { exact:false }).waitFor();
    const records=calls.filter(call=>call.name==='record_mvp_order');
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
    check(await page.locator('.admin-nav-desktop a').allTextContents(),['Registrar servicio','Clientes','Cliente de Oro','Mi actividad']);
    check(await page.getByRole('button', { name: 'Corregir', exact: true }).count(),0);
    check(calls.some(call => call.name === 'get_basic_impact' || call.name==='get_daily_operation'),false,'Reception never loads the private daily report');
    await page.goto('http://127.0.0.1:4179/?panel=1#equipo');
    await page.getByRole('group',{name:'Servicios activos'}).waitFor();
    check(calls.some(call => call.name === 'get_panel_team'),false);
    await page.goto('http://127.0.0.1:4179/?panel=1#inicio');
    await page.getByRole('group',{name:'Servicios activos'}).waitFor();
    check(calls.some(call=>call.name==='get_daily_operation'),false,'A direct home URL never loads the private report for reception');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('superadmin', desktop);
    await page.goto('http://127.0.0.1:4179/?panel=1#oro');
    await page.getByText('Historial de participaciones', { exact: true }).waitFor();
    check(await page.locator('.admin-nav-desktop a').count(),12,'Developer navigation includes the team directory');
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
  console.log(`Panel UI: ${checks} checks passed (desktop and mobile).`);
} catch (error) {
  console.error('Panel UI test failed:', error.message);
  process.exitCode = 1;
} finally { await browser?.close(); await server.close(); }
