import { supabase } from './content';

export type BusinessSettings = {
  revision: number; name: string; address: string; hours: string;
  phone: string; whatsapp: string; instagram: string; maps: string;
};
export type TeamRole = 'superadmin' | 'owner' | 'reception';
export type TeamMember = { id: string; email: string; team_role: TeamRole };
export type ClientMetrics = { registered: number; new_this_month: number; returning: number; web_clients: number };

async function call<T>(name: string, args?: Record<string, unknown>) {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const getBusinessSettings = () => call<BusinessSettings>('get_mvp_business_settings');
export const saveBusinessSettings = (revision: number, values: Omit<BusinessSettings, 'revision'>) =>
  call<BusinessSettings>('save_mvp_business_settings', { p_revision: revision, p_data: values });
export const listTeam = () => call<TeamMember[]>('get_mvp_team');
export const listClientMetrics = () => call<ClientMetrics>('get_mvp_client_metrics');
export const saveTeamMember = (email: string, role: TeamRole | 'none') =>
  call<void>('save_mvp_team_member', { p_email: email, p_role: role });
