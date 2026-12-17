import { supabase } from './content';
import { staticRoutes } from './routes';
import type { RewardProgress } from './LoyaltyRewards';

export const loyaltyPath = staticRoutes.loyalty;
export const mirrorQrPath = `${loyaltyPath}?origen=qr-espejo`;

export type LoyaltyProgram = { benefits: string | null; review_url: string | null };
export type LoyaltySettingsData = LoyaltyProgram & { published: boolean };
export type LoyaltyCard = { total: number; visits: { date: string; service: string; time_recorded?: boolean }[]; reward_progress?: RewardProgress };

async function loyaltyRequest<T>(name: string, args?: Record<string, string | boolean | null>) {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export function readLoyaltyProgram() {
  return loyaltyRequest<LoyaltyProgram>('get_mvp_loyalty_program');
}

export function readLoyaltySettings() {
  return loyaltyRequest<LoyaltySettingsData>('get_mvp_loyalty_settings');
}

export function saveLoyaltySettings(settings: LoyaltySettingsData) {
  return loyaltyRequest<LoyaltySettingsData>('save_mvp_loyalty_settings', {
    p_benefits: settings.benefits, p_published: settings.published, p_review_url: settings.review_url,
  });
}

export function issueLoyaltyCode(clientId: string) {
  return loyaltyRequest<string>('issue_mvp_loyalty_code', { p_client_id: clientId });
}

export function claimLoyaltyCard(code: string, token: string, mirrorQr: boolean) {
  return loyaltyRequest<boolean>('claim_mvp_loyalty_card', { p_code: code, p_token: token, p_mirror_qr: mirrorQr });
}

export function readLoyaltyCard(token: string) {
  return loyaltyRequest<LoyaltyCard | null>('get_mvp_loyalty_card', { p_token: token });
}
