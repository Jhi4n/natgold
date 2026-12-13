import { createClient } from '@supabase/supabase-js';
import { supabase } from './content';

type DigitalEvent = 'page_view' | 'whatsapp_click' | 'maps_click' | 'mirror_qr' | 'promotion_click';

export type DigitalImpactReport = {
  page_views: number;
  whatsapp_clicks: number;
  maps_clicks: number;
  mirror_qr_opens: number;
  web_clients: number;
  confirmed_visits: number;
  web_visits: number;
  web_revenue: number;
  promotion_clicks?: number;
  qr_registrations?: number;
  arrivals_from_web?: number;
  web_commissions?: number;
  web_discounts?: number;
  campaign_rewards?: number;
  loyalty_rewards?: number;
};

const env = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
const tracking = typeof window !== 'undefined' && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: { storageKey: 'natgold-digital', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, options) => fetch(input, { ...options, keepalive: true }) },
  }) : null;

export async function recordDigitalEvent(event: DigitalEvent) {
  if (!tracking) return;
  try {
    await tracking.rpc('record_mvp_digital_event', { p_event: event });
  } catch {
    // Tracking never interrupts a public page or outbound link.
  }
}

export async function readDigitalImpact(from: string, to: string) {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.rpc('get_mvp_digital_impact', { p_from: from, p_to: to });
  if (error) throw error;
  return data as DigitalImpactReport;
}
