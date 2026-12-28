import { supabase } from './content';

export const moduleLabels = {
  daily_operation: 'Inicio: operación diaria',
  basic_dashboard: 'Inicio básico', visit_registration: 'Registro de visitas',
  basic_customer_history: 'Clientes e historial', website_impact: 'Impacto de la página web',
  golden_customer_campaign: 'Cliente de Oro', barber_management: 'Barberos',
  commission_management: 'Comisiones', advanced_sales: 'Ventas avanzadas',
  extended_sales_analysis: 'Ventas: análisis semanal y mensual',
  commercial_center:'Impulsa tu negocio',commercial_platform:'Plataforma comercial',
  commercial_reports:'Inteligencia comercial: reportes',crm_insights:'CRM: análisis de clientes',commission_insights:'Comisiones: análisis por período',
  cash_management: 'Control de caja (etapa futura)', advanced_analytics: 'Estadísticas completas',
  advanced_loyalty: 'Fidelización avanzada', accounting: 'Contabilidad (etapa futura)',
  configuration: 'Configuración del desarrollador', promotions: 'Publicaciones y campañas',
  staff_checkout: 'Cobro con barbero en recepción',
} as const;
export type Module = keyof typeof moduleLabels | 'my_barber_activity' | 'my_checkout_activity';
export type PanelRole = 'superadmin' | 'owner' | 'admin' | 'barber' | 'reception';
export type EmployeeRole = Extract<PanelRole, 'admin' | 'barber' | 'reception'>;
export type PanelAccess = {
  role: PanelRole | null; modules: Partial<Record<Module, boolean>>;
  barber_id?: string | null;
  password_state?: 'ready' | 'change_required' | 'sign_in_again';
  server_time?:string;module_expires_at?:Partial<Record<Module,string>>;received_monotonic?:number;
};
export const roleLabels: Record<PanelRole, string> = {
  admin: 'Administrador', barber: 'Barbero', reception: 'Recepcionista', superadmin: 'Superadministrador', owner: 'Propietario',
};
const receptionModules: Module[] = ['visit_registration', 'basic_customer_history', 'golden_customer_campaign', 'staff_checkout', 'my_checkout_activity'];
const adminModules: Module[] = ['daily_operation', 'visit_registration', 'advanced_sales', 'basic_customer_history',
  'barber_management', 'commission_management', 'configuration', 'golden_customer_campaign', 'my_checkout_activity', 'staff_checkout',
  'commercial_center','commercial_reports','crm_insights','commission_insights'];

export function panelServerTime(access:PanelAccess){const base=Date.parse(access.server_time??'');return Number.isFinite(base)?base+Math.max(0,performance.now()-(access.received_monotonic??performance.now())):null;}

export function canUse(access: PanelAccess | null, module: Module) {
  if (!access?.role) return false;
  if (access.role === 'owner') return false;
  const expiry=access.module_expires_at?.[module];const serverNow=panelServerTime(access);
  if(expiry&&serverNow!==null&&Date.parse(expiry)<=serverNow)return false;
  if (module === 'extended_sales_analysis') return access.role === 'superadmin' || (access.role === 'admin' && access.modules[module] === true);
  if (module === 'daily_operation') return ['admin', 'superadmin'].includes(access.role) && (access.modules[module] ?? access.role === 'superadmin');
  if (access.role === 'admin' && !adminModules.includes(module)) return false;
  if (access.role === 'barber') return module === 'my_barber_activity' && access.modules[module] === true;
  if (module === 'my_barber_activity') return false;
  if (access.role === 'superadmin') return access.modules[module] ?? true;
  if (access.role === 'reception' && !receptionModules.includes(module)) return false;
  return access.modules[module] === true;
}

export async function panelRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const readPanelAccess = async() => {const value=await panelRpc<PanelAccess>('get_panel_access');
  if(!value||!(value.role===null||typeof value.role==='string')||!value.modules||typeof value.modules!=='object'||Array.isArray(value.modules))throw new Error('Invalid panel access response');
  return {...value,received_monotonic:performance.now()};};
export const readPanelModules = () => panelRpc<Record<Module, boolean>>('get_panel_modules');
export const savePanelModule = (key: Module, enabled: boolean) => panelRpc<void>('save_panel_module', { p_key: key, p_enabled: enabled });
