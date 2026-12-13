import { supabase } from './content';

export type PublicGoldCampaign = {
  status: 'active' | 'goal_reached';
  valid_visits: number;
  target: number;
  prize: string;
  terms: string;
};

export type GoldCampaignSettings = {
  revision: number;
  cycle_id: string;
  target: number | null;
  prize: string | null;
  terms: string | null;
  approved_at: string | null;
  valid_visits: number;
  winner_sale_id: string | null;
  winner_client_id: string | null;
  winner_name: string | null;
  rewarded_at: string | null;
  ended_at: string | null;
  archive: GoldCampaignCycle[];
};

export type GoldCampaignDraft = Pick<PublicGoldCampaign, 'target' | 'prize' | 'terms'>;
export type GoldCampaignCycle = {
  cycle_id: string; prize: string; approved_at: string; ended_at: string; target: number; valid_visits: number;
  rewarded_at: string | null; winner_name: string | null;
};
export type GoldParticipation = {
  position: number; order_id: string; created_at: string; voided_at: string | null; client_name: string | null;
  rewarded: boolean | null; customer_position: number | null;
};
export type GoldHistory = { total: number; entries: GoldParticipation[] };

export async function readPublicGoldCampaign(): Promise<PublicGoldCampaign | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_public_gold_campaign').maybeSingle();
  if (error) throw error;
  return data as PublicGoldCampaign | null;
}

export async function readGoldCampaignSettings(): Promise<GoldCampaignSettings> {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc('get_gold_campaign_console');
  if (error) throw error;
  return data as GoldCampaignSettings;
}

export async function readGoldCampaignHistory(cycleId: string, offset: number): Promise<GoldHistory> {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc('get_gold_campaign_history', { p_cycle_id: cycleId, p_offset: offset });
  if (error) throw error;
  return data as GoldHistory;
}

export async function closeGoldCampaign(revision: number) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('end_gold_campaign', { p_revision: revision });
  if (error) throw error;
  return data === true;
}

export async function restartGoldCampaign(revision: number) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('restart_gold_campaign', { p_revision: revision });
  if (error) throw error;
  return data === true;
}

export async function saveGoldCampaignDraft(revision: number, draft: GoldCampaignDraft) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('save_gold_campaign_draft', {
    p_revision: revision, p_target: draft.target, p_prize: draft.prize, p_terms: draft.terms,
  });
  if (error) throw error;
  return data === true;
}

export async function approveGoldCampaign(revision: number) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('approve_gold_campaign', { p_revision: revision });
  if (error) throw error;
  return data === true;
}

export async function recordGoldCampaignReward(saleId: string) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('record_gold_campaign_reward', { p_winner_sale_id: saleId });
  if (error) throw error;
  return data === true;
}
