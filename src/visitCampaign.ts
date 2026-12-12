import { supabase } from './content';

export type PublicVisitCampaign = {
  campaign_id: string;
  title: string;
  description: string;
};

export type VisitCampaign = PublicVisitCampaign & {
  revision: number;
  starts_at: string | null;
  ends_at: string | null;
  approved_at: string | null;
  published_at: string | null;
};

export type VisitCampaignDraft = Pick<VisitCampaign, 'title' | 'description' | 'starts_at' | 'ends_at'>;

type PublicVisitEvent = 'view' | 'directions' | 'whatsapp';
type VisitEvent = PublicVisitEvent | 'redemption';

export const visitEventLabels: Record<VisitEvent, string> = {
  view: 'Vistas de la campaña',
  directions: 'Clics en Cómo llegar',
  whatsapp: 'Clics en WhatsApp',
  redemption: 'Asesorías realizadas en el local',
};

export type VisitMetrics = Record<VisitEvent, number>;

export async function canManageVisitCampaign(userId: string) {
  if (!supabase) return false;
  const result = await supabase.from('campaign_owners').select('user_id').eq('user_id', userId).maybeSingle();
  return !result.error && !!result.data;
}

export async function readPublicVisitCampaign(): Promise<PublicVisitCampaign | null> {
  if (!supabase) return null;
  const result = await supabase.rpc('get_active_visit_campaign').maybeSingle();
  if (result.error) throw result.error;
  return result.data as PublicVisitCampaign | null;
}

export async function readVisitCampaign(): Promise<VisitCampaign | null> {
  if (!supabase) return null;
  const result = await supabase.from('visit_campaign').select('*').eq('id', 1).single();
  if (result.error) throw result.error;
  return result.data as VisitCampaign;
}

export async function saveVisitCampaign(revision: number, draft: VisitCampaignDraft): Promise<VisitCampaign | null> {
  if (!supabase) return null;
  const result = await supabase.rpc('save_visit_campaign', {
    p_revision: revision,
    p_title: draft.title,
    p_description: draft.description,
    p_starts_at: draft.starts_at,
    p_ends_at: draft.ends_at,
  }).maybeSingle();
  if (result.error) throw result.error;
  return result.data as VisitCampaign | null;
}

export async function setVisitCampaignApproval(revision: number, approved: boolean): Promise<VisitCampaign | null> {
  if (!supabase) return null;
  const result = await supabase.rpc('set_visit_campaign_approval', {
    p_revision: revision,
    p_approved: approved,
  }).maybeSingle();
  if (result.error) throw result.error;
  return result.data as VisitCampaign | null;
}

async function readVisitMetrics(campaignId: string | null): Promise<VisitMetrics> {
  const counts: VisitMetrics = { view: 0, directions: 0, whatsapp: 0, redemption: 0 };
  if (!supabase) return counts;
  const result = await supabase.rpc('get_visit_campaign_metrics', { p_campaign_id: campaignId });
  if (result.error) throw result.error;
  for (const { event, total } of result.data as { event: VisitEvent; total: number }[]) {
    counts[event] = total;
  }
  return counts;
}

export function readVisitMetricSummary(campaignId: string) {
  return Promise.all([readVisitMetrics(campaignId), readVisitMetrics(null)]);
}

export async function recordVisitRedemption(campaignId: string, eventId: string) {
  if (!supabase) return false;
  const result = await supabase.rpc('record_visit_redemption', { p_campaign_id: campaignId, p_event_id: eventId });
  if (result.error) throw result.error;
  return result.data === true;
}

export async function trackVisitEvent(campaignId: string, event: PublicVisitEvent) {
  if (!supabase || !window.crypto.randomUUID) return;
  const key = `natgold:visit:${campaignId}:${event}`;
  let eventId: string = window.crypto.randomUUID();
  try {
    const previous = sessionStorage.getItem(key);
    if (previous === 'reported') return;
    eventId = previous ?? eventId;
    sessionStorage.setItem(key, eventId);
  } catch {
    // Anonymous tracking can still work in browsers with storage disabled.
  }
  const result = await supabase.rpc('record_visit_campaign_event', {
    p_campaign_id: campaignId,
    p_event: event,
    p_event_id: eventId,
  });
  if (!result.error && result.data === true) {
    try { sessionStorage.setItem(key, 'reported'); } catch { /* Storage is optional. */ }
  }
}
