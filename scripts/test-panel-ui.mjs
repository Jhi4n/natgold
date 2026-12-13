import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

// Browser fixtures exercise rendering and request behavior. PostgreSQL/RLS and
// actual RPC authorization are verified separately by test-panel.mjs.
const api = 'https://natgold-test.supabase.co';
const server = await createServer({
  mode: 'test', cacheDir: '.test-artifacts/vite-cache', server: { host: '127.0.0.1', port: 4179, strictPort: true },
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(api), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-public-key') },
});
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
  (existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
let browser;
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const basicModules = { basic_dashboard: true, visit_registration: true, basic_customer_history: true, website_impact: true, golden_customer_campaign: true };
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
async function prepare(role, viewport, { signedIn = true, loseFirstResponse = false, historyVisit = visit, confirmationFailure = null } = {}) {
  const context = await browser.newContext({ viewport });
  if (signedIn) await context.addInitScript(value => localStorage.setItem('sb-natgold-test-auth-token', JSON.stringify(value)), session(role));
  const page = await context.newPage();
  const calls = [];
  const errors = [];
  let lose = loseFirstResponse;
  page.on('pageerror', error => errors.push(error.message));
  await page.route(`${api}/**`, async route => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    let data = null;
    if (path === '/auth/v1/token') data = session(role);
    else if (path === '/auth/v1/user') data = session(role).user;
    else if (path.startsWith('/auth/')) data = {};
    else if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').pop(); calls.push({ name, body });
      switch (name) {
        case 'get_panel_access': data = { role, modules: basicModules }; break;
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
    const { page, context, calls, errors } = await prepare('owner', desktop, { signedIn: false });
    await page.goto('http://127.0.0.1:4179/?panel=1');
    await page.getByLabel('Correo', { exact: true }).fill('owner@test.invalid');
    await page.getByLabel('Contraseña', { exact: true }).fill('test-only-password');
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await page.getByRole('heading', { name: 'Actividad de NATGOLD' }).waitFor();
    check(await page.locator('.admin-nav-desktop a').allTextContents(), ['Inicio','Registrar visita','Clientes y visitas','Cliente de Oro']);
    await page.getByText('Ingresos asociados a la web', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Últimos 7 días', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('button[aria-pressed="true"]')?.textContent === 'Últimos 7 días');
    await page.waitForTimeout(100);
    const impact = calls.filter(call => call.name === 'get_basic_impact').at(-1);
    check((Date.parse(impact.body.p_to)-Date.parse(impact.body.p_from))/86400000,6,'Seven inclusive calendar days');
    await page.screenshot({ path: '.test-artifacts/owner-desktop.png', fullPage: true });
    await page.goto('http://127.0.0.1:4179/?panel=1#comisiones');
    await page.getByRole('heading', { name: 'Actividad de NATGOLD' }).waitFor();
    check(calls.some(call => call.name === 'get_mvp_commission_ledger'),false,'Restricted direct URL never mounts advanced view');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('owner', mobile, { loseFirstResponse: true });
    await page.goto('http://127.0.0.1:4179/?panel=1#registrar');
    await page.getByRole('heading', { name: 'Registrar visita', exact: true, level: 2 }).waitFor();
    await page.getByLabel('Servicio realizado').selectOption('0');
    await page.getByLabel('Valor efectivamente pagado ($)').fill('12');
    await page.getByLabel('Método de pago').selectOption('cash');
    await page.getByRole('button', { name: 'Guardar visita y pago' }).click();
    await page.getByRole('button', { name: 'Reintentar registro' }).waitFor();
    await page.getByRole('button', { name: 'Reintentar registro' }).click();
    await page.getByText('Visita registrada · Corte de cabello').waitFor();
    const records = calls.filter(call => call.name === 'record_basic_visit');
    check(records.length,2); check(records[0].body,records[1].body,'Lost-response retry preserves exact ID and payload');
    check(records[0].body.p_name,null); check(records[0].body.p_phone,null);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,'Mobile has no page overflow');
    await page.screenshot({ path: '.test-artifacts/register-mobile.png', fullPage: true });
    await page.locator('.admin-nav-mobile a[href="#clientes"]').click();
    await page.getByText('1 visitas encontradas').waitFor();
    check(await page.getByRole('button', { name: 'Corregir', exact: true }).count(),1,'Owner may correct');
    await page.screenshot({ path: '.test-artifacts/history-mobile.png', fullPage: true });
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('owner', mobile, { loseFirstResponse: true });
    await page.goto('http://127.0.0.1:4179/?panel=1#registrar');
    await page.getByRole('heading', { name: 'Registrar visita', exact: true, level: 2 }).waitFor();
    await page.getByLabel('Servicio realizado').selectOption('0');
    await page.getByLabel('Valor efectivamente pagado ($)').fill('12');
    await page.getByLabel('Método de pago').selectOption('cash');
    await page.getByLabel('Canal de llegada').selectOption('instagram');
    await page.getByRole('checkbox', { name: 'Confirmo que cumple las condiciones de Cliente de Oro' }).check();
    await page.getByLabel('Nombre (opcional)', { exact: true }).fill('Participante de prueba');
    await page.getByRole('button', { name: 'Guardar visita y pago' }).click();
    await page.getByRole('button', { name: 'Reintentar registro' }).waitFor();
    await page.getByRole('button', { name: 'Reintentar registro' }).click();
    await page.getByText('Visita registrada · Corte de cabello').waitFor();
    const records = calls.filter(call => call.name === 'record_basic_visit');
    check(records.length,2); check(records[0].body,records[1].body,'Campaign retries preserve identity when fields are disabled');
    check(records[0].body.p_gold,true); check(records[0].body.p_name,'Participante de prueba');
    check(records[0].body.p_channel,'instagram','Campaign registration retains a non-web arrival channel');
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
    const { page, context, errors } = await prepare('owner', desktop, {
      historyVisit: { ...visit, client_id: 'client-1', client_name: 'Giancarlo', channel: 'instagram' },
      confirmationFailure: 'GOLD_CAMPAIGN_NOT_PUBLISHED',
    });
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByRole('button', { name: 'Validar Cliente de Oro', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar participación', exact: true }).click();
    await page.getByText('La campaña todavía no está publicada. El desarrollador debe activarla desde Cliente de Oro.', { exact: false }).waitFor();
    check(await page.getByRole('alert').count(),1,'The actual campaign failure is explained');
    check(errors,[]); await context.close();
  }
  {
    const { page, context, calls, errors } = await prepare('reception', mobile);
    await page.goto('http://127.0.0.1:4179/?panel=1#clientes');
    await page.getByText('1 visitas encontradas').waitFor();
    check(await page.locator('.admin-nav-desktop a').allTextContents(),['Registrar visita','Clientes y visitas','Cliente de Oro']);
    check(await page.getByRole('button', { name: 'Corregir', exact: true }).count(),0);
    check(calls.some(call => call.name === 'get_basic_impact'),false,'Reception never loads commercial reports');
    await page.goto('http://127.0.0.1:4179/?panel=1#configuracion');
    await page.getByRole('heading', { name: 'Registrar visita', exact: true, level: 2 }).waitFor();
    check(calls.some(call => call.name === 'get_mvp_team'),false);
    check(errors,[]); await context.close();
  }
  {
    const { page, context, errors } = await prepare('superadmin', desktop);
    await page.goto('http://127.0.0.1:4179/?panel=1#oro');
    await page.getByText('Historial de participaciones', { exact: true }).waitFor();
    check(await page.locator('.admin-nav-desktop a').count(),10,'All advanced modules remain in developer navigation');
    check(await page.getByRole('link', { name: 'Comisiones', exact: true }).count() >= 1,true);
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
