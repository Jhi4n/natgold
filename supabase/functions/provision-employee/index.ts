import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const reply = (body: object, status = 200) => Response.json(body, { status, headers });

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'POST') return reply({ code: 'method_not_allowed' }, 405);

  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply({ code: 'sign_in_required' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return reply({ code: 'configuration_required' }, 503);

  const caller = createClient(url, anonKey, { ...options, global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await caller.auth.getUser(authorization.slice(7));
  if (authError || !user) return reply({ code: 'sign_in_required' }, 401);
  const { error: accessError } = await caller.rpc('authorize_panel_provisioning');
  if (accessError) return accessError.code === '42501'
    ? reply({ code: 'admin_required' }, 403)
    : reply({ code: 'configuration_required' }, 503);

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body?.role;
  const barberId = body?.barberId ?? null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['admin','barber','reception'].includes(role)
    || (role === 'barber' ? typeof barberId !== 'string' || !uuid.test(barberId) : barberId !== null)) {
    return reply({ code: 'invalid_employee' }, 400);
  }

  const password = `Ng!${crypto.randomUUID()}`;
  const admin = createClient(url, serviceKey, options);
  const { error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { natgold_employee: { role, barber_id: barberId } },
  });
  if (error) {
    if (error.code === 'email_exists' || error.code === 'user_already_exists') return reply({ code: 'email_exists' }, 409);
    return reply({ code: 'employee_not_created' }, 422);
  }
  return reply({ email, password }, 201);
});
