import { supabase } from './content';

export const moduleLabels = {
  basic_dashboard: 'Inicio básico', visit_registration: 'Registro de visitas',
  basic_customer_history: 'Clientes e historial', website_impact: 'Impacto de la página web',
  golden_customer_campaign: 'Cliente de Oro', barber_management: 'Barberos',
  commission_management: 'Comisiones', advanced_sales: 'Ventas avanzadas',
  cash_management: 'Control de caja (etapa futura)', advanced_analytics: 'Estadísticas completas',
  advanced_loyalty: 'Fidelización avanzada', accounting: 'Contabilidad (etapa futura)',
  configuration: 'Configuración del desarrollador', promotions: 'Publicaciones y campañas',
} as const;
export type Module = keyof typeof moduleLabels;
export type PanelRole = 'superadmin' | 'owner' | 'reception';
export type PanelAccess = { role: PanelRole | null; modules: Partial<Record<Module, boolean>> };
export const roleLabels = { superadmin: 'Superadministrador', owner: 'Propietario', reception: 'Recepción' };
const receptionModules: Module[] = ['visit_registration', 'basic_customer_history', 'golden_customer_campaign'];

export function canUse(access: PanelAccess | null, module: Module) {
  if (!access?.role) return false;
  if (access.role === 'superadmin') return true;
  if (module === 'configuration' || (access.role === 'reception' && !receptionModules.includes(module))) return false;
  return access.modules[module] === true;
}

export async function panelRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const readPanelAccess = () => panelRpc<PanelAccess>('get_panel_access');
export const readPanelModules = () => panelRpc<Record<Module, boolean>>('get_panel_modules');
export const savePanelModule = (key: Module, enabled: boolean) => panelRpc<void>('save_panel_module', { p_key: key, p_enabled: enabled });
