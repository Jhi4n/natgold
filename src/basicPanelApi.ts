import { panelRpc } from './panelAccess';
import { operationError } from './operations';
import type { Channel, DateRange, Payment } from './operations';

export const basicChannels = {
  web: 'Página web', google: 'Google Maps', instagram: 'Instagram', tiktok: 'TikTok',
  referral: 'Recomendación', regular: 'Cliente habitual', other: 'Otro', unknown: 'Desconocido',
} as const;
export type BasicChannel = keyof typeof basicChannels;
export type BasicClient = { id: string; name: string | null; phone: string | null };
export type BasicVisit = {
  id: string; client_id: string | null; client_name: string | null; phone: string | null;
  created_at: string; time_recorded?: boolean; service_name: string; amount: number; channel: Channel; payment_method: Payment;
  visit_type: 'new' | 'returning' | 'unknown'; editable: boolean; updated_at: string | null;
  gold_eligible: boolean; service_id: number;
};
export type BasicCatalog = { services: { id: number; name: string; price: number | null }[]; payment_methods: Payment[] };
export type VisitInput = {
  service_id: number; amount: number; payment: Payment; channel: BasicChannel; type: 'new' | 'returning';
  client_id: string | null; name: string | null; phone: string | null; gold: boolean;
};
export type BasicImpact = {
  visits: number; revenue: number; new_clients: number; returning_visits: number; unknown_type: number;
  web_visits: number; web_revenue: number; web_percentage: number;
  by_day: { day: string; revenue: number; web_visits: number }[];
  by_channel: { channel: Channel; visits: number }[];
  digital: { page_views: number; whatsapp_clicks: number; maps_clicks: number };
};
export type BasicGold = {
  cycle_id: string; target: number | null; prize: string | null; terms: string | null;
  approved_at: string | null; ended_at: string | null; rewarded_at: string | null;
  valid_visits: number; winner_sale_id: string | null; winner_name: string | null;
};
export const readBasicCatalog = () => panelRpc<BasicCatalog>('get_basic_catalog');
export const searchBasicClients = (query: string) => panelRpc<BasicClient[]>('search_basic_clients', { p_query: query });
export const readBasicGold = () => panelRpc<BasicGold>('get_basic_gold_campaign');
export const confirmBasicGold = (id: string) => panelRpc<void>('confirm_basic_gold_visit', { p_id: id });
const goldMessages: Record<string, string> = {
  GOLD_VISIT_NOT_ELIGIBLE: 'La participación requiere una visita pagada, identificada y sin anular.',
  GOLD_VISIT_PREVIOUS_CAMPAIGN: 'Esta visita ya pertenece a una campaña anterior.',
  GOLD_CAMPAIGN_NOT_PUBLISHED: 'La campaña todavía no está publicada. Un administrador debe activarla desde Configuración → Cliente de Oro.',
  GOLD_CAMPAIGN_CLOSED: 'La campaña está finalizada y ya no admite participaciones.',
  GOLD_VISIT_BEFORE_CAMPAIGN: 'Esta visita se registró antes de publicar la campaña y queda fuera de su vigencia.',
  GOLD_CUSTOMER_ALREADY_PARTICIPATING: 'Este cliente ya tiene una participación válida en la campaña.',
  GOLD_CAMPAIGN_GOAL_REACHED: 'La campaña ya alcanzó su meta y no admite más participaciones.',
};
export function basicGoldError(error: unknown) {
  if (error && typeof error === 'object' && 'details' in error && typeof error.details === 'string' && goldMessages[error.details]) {
    return goldMessages[error.details];
  }
  return operationError(error, 'No se pudo confirmar la participación. Vuelve a intentarlo.', 'panel-oro-canales.sql');
}
export const readBasicImpact = (range: DateRange) => panelRpc<BasicImpact>('get_basic_impact', { p_from: range.from, p_to: range.to });
export const readBasicVisits = (filters: { from?: string; to?: string; query?: string; channel?: string; client?: string; offset?: number }) =>
  panelRpc<{ total: number; entries: BasicVisit[] }>('get_basic_visits', {
    p_from: filters.from || null, p_to: filters.to || null, p_query: filters.query || '',
    p_channel: filters.channel || null, p_client_id: filters.client || null, p_offset: filters.offset || 0,
  });
export const recordBasicVisit = (id: string, input: VisitInput) => panelRpc<BasicVisit>('record_basic_visit', {
  p_id: id, p_service_id: input.service_id, p_amount: input.amount, p_payment: input.payment,
  p_channel: input.channel, p_type: input.type, p_client_id: input.client_id,
  p_name: input.name, p_phone: input.phone, p_gold: input.gold,
});
export const correctBasicVisit = (visit: BasicVisit, input: { service: number; amount: number; channel: string; type: string; payment: string; reason: string }) =>
  panelRpc<void>('correct_basic_visit', { p_id: visit.id, p_updated_at: visit.updated_at, p_service_id: input.service,
    p_amount: input.amount, p_channel: input.channel, p_type: input.type, p_payment: input.payment, p_reason: input.reason });
