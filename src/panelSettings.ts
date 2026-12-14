import { supabase } from './content';
import { FunctionsHttpError } from '@supabase/supabase-js';
import type { EmployeeRole, PanelRole } from './panelAccess';

export type BusinessSettings = {
  revision: number; name: string; address: string; hours: string;
  phone: string; whatsapp: string; instagram: string; maps: string;
};
export type TeamMember = { id: string; email: string | null; team_role: PanelRole; barber_id: string | null; password_pending: boolean };
export type Team = { members: TeamMember[]; barbers: { id: string; name: string; active: boolean }[] };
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
export const listTeam = () => call<Team>('get_panel_team');
export const listClientMetrics = () => call<ClientMetrics>('get_mvp_client_metrics');
export const saveTeamMember = (email: string, role: PanelRole | 'none', barberId: string | null = null) =>
  call<void>('save_panel_team_member', { p_email: email, p_role: role, p_barber_id: barberId });

const creationErrors: Record<string, string> = {
  email_exists: 'Ya existe una cuenta con ese correo. Usa «Asignar a cuenta existente» o pide al empleado que recupere su contraseña.',
  sign_in_required: 'Vuelve a iniciar sesión para crear cuentas.',
  admin_required: 'Esta acción requiere acceso de administrador.',
  configuration_required: 'Revisa la configuración de la función de creación de cuentas en Supabase.',
  invalid_employee: 'Revisa el correo y los datos requeridos para el rol.',
};

export async function createTeamMember(email: string, role: EmployeeRole, barberId: string | null) {
  if (!supabase) throw new Error('Supabase no está configurado.');
  const { data, error } = await supabase.functions.invoke<{ email: string; password: string }>('provision-employee', {
    body: { email, role, barberId },
  });
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    if (body?.code && creationErrors[body.code]) throw new Error(creationErrors[body.code]);
    if (body?.code === 'employee_not_created') throw new Error(role === 'barber'
      ? 'Supabase no pudo crear la cuenta. Verifica que la ficha de barbero siga disponible.'
      : 'Supabase no pudo crear la cuenta. Revisa el correo y la configuración de usuarios en Supabase.');
    if (error.context.status === 404) throw new Error('Falta publicar la función provision-employee en Supabase.');
  }
  if (error || !data?.password) {
    throw new Error('No se pudo confirmar el alta. Revisa el directorio. Si la cuenta ya aparece, el empleado puede recuperar su contraseña por correo.');
  }
  return data;
}
