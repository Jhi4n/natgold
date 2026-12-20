import {panelRpc} from './panelAccess';
export type CommercialState='available'|'trial_active'|'trial_expired'|'purchased'|'suspended'|'disabled';
export type DevelopmentState='development'|'testing'|'demo_ready'|'production_ready';
export type CommercialModule={code:string;name:string;icon:string;description:string;problem:string;benefits:string[];preview:string;conditions:string;
  development_status:DevelopmentState;implemented:boolean;commercial_visible:boolean;active:boolean;trial_enabled:boolean;trial_duration_days:number;
  activation_price:number|null;recurring_price:number|null;billing_type:'one_time'|'monthly'|'annual';currency:string;offered_features:string[];default_limits:Record<string,number>;
  revision:number;state:CommercialState;trial_started_at:string|null;trial_ends_at:string|null;purchased_at:string|null;trial_used:boolean;trial_available:boolean;has_access:boolean;
  licensed_features:string[];feature_labels:Record<string,string>;usage_limits:Record<string,number>;grant_source?:string;conversion_terms:CommercialTerms};
export type CommercialBusiness={id:string;name:string;base_plan_name:string;base_plan_price:number;currency:string};
export type PurchaseRequest={id:string;business_id:string;module_code:string;status:'pending'|'approved'|'declined';terms:CommercialTerms;note:string|null;created_at:string};
export type CommercialTerms={module_name:string;trial_duration_days:number;activation_price:number|null;recurring_price:number|null;billing_type:CommercialModule['billing_type'];currency:string;
  features:string[];limits:Record<string,number>;conditions:string;no_automatic_charge:true};
export type TrialQuote={id:string;module_code:string;module_revision:number;terms:CommercialTerms;server_time:string;estimated_start:string;estimated_end:string;expires_at:string};
export type Usage={module_code:string;resource:string;used:number;scope:string};
export type NotificationPreferences={email_opt_in:boolean;whatsapp_opt_in:boolean;external_delivery_ready:false};
export type CommercialCenterData={server_time:string;business:CommercialBusiness;modules:CommercialModule[];history:{code:string;name:string;state:CommercialState;trial_started_at:string|null;trial_ends_at:string|null;purchased_at:string|null}[];
  requests:PurchaseRequest[];usage:Usage[];notification_preferences:NotificationPreferences};
export type CommercialReport={id:string;module_code:string;from:string;to:string;generated_at:string;developer_preview:boolean;metrics:Record<string,number|null>;
  services?:{service_id:number;name:string;units:number;revenue:number}[];barbers?:{id?:string;name:string;units?:number;services?:number;revenue?:number;commissions?:number;generated?:number;paid_in_period?:number;current_balance?:number}[];
  segments?:{name:string;clients:number}[];days?:{day:string;revenue:number;sales:number}[];observation:string;usage:{resource:string;used:number;limit:number;remaining:number}|null};
export type TrialResults={trial:{started_at:string;ends_at:string}|null;terms?:CommercialTerms;reports_generated:number;last_report:CommercialReport|null;periods:{date_from:string;date_to:string}[];note?:string};
export type CommercialNotification={id:string;module_code:string;title:string;body:string;due_at:string;read_at:string|null};
export type Notifications={unread:number;items:CommercialNotification[]};
export type PlatformData={server_time:string;modules:CommercialModule[];businesses:CommercialBusiness[];licenses:{business_id:string;module_code:string;state:CommercialState;trial_started_at:string|null;trial_ends_at:string|null;grant_source:string}[];
  requests:PurchaseRequest[];audit:{id:string;action:string;module_code:string|null;reason:string;created_at:string}[];jobs:{id:string;module_code:string;status:string;kind:string}[];
  metrics:{trials_total:number;active_trials:number;ending_soon:number;expired_trials:number;pending_requests:number;purchased_modules:number;trial_conversions:number;recorded_revenue:number;recorded_external_cost:number};
  financial_entries:{id:string;module_code:string;kind:'revenue'|'external_cost';amount:number;reference:string;note:string;occurred_at:string}[]};
export const commercialStates:Record<CommercialState,string>={available:'Disponible',trial_active:'Prueba gratuita',trial_expired:'Prueba finalizada',purchased:'Contratado',suspended:'Suspendido',disabled:'Deshabilitado'};
export const developmentStates:Record<DevelopmentState,string>={development:'En desarrollo',testing:'Pruebas internas',demo_ready:'Vista previa preparada',production_ready:'Operativo'};
export const resourceLabels:Record<string,string>={reports:'Reportes',automations:'Procesos de demostración',messages:'Mensajes',campaigns:'Campañas',api_calls:'Solicitudes de API',storage_bytes:'Almacenamiento (bytes)'};
export const readCommercialCenter=()=>panelRpc<CommercialCenterData>('get_commercial_center');
export const readCommercialPlatform=()=>panelRpc<PlatformData>('get_commercial_platform');
export const quoteCommercialTrial=(code:string)=>panelRpc<TrialQuote>('get_commercial_trial_quote',{p_code:code});
export const startCommercialTrial=(quote:string,request:string)=>panelRpc<CommercialModule>('start_commercial_trial',{p_quote:quote,p_request:request});
export const requestCommercialPurchase=(code:string,note:string,request:string)=>panelRpc<PurchaseRequest>('request_commercial_purchase',{p_code:code,p_note:note,p_request:request});
export const readTrialResults=(code:string)=>panelRpc<TrialResults>('get_commercial_trial_results',{p_code:code});
export const readCommercialNotifications=()=>panelRpc<Notifications>('get_commercial_notifications');
export const markCommercialNotification=(id:string)=>panelRpc<void>('read_commercial_notification',{p_id:id});
export const readCommercialReport=(code:string,from:string,to:string,id:string,preview=false)=>panelRpc<CommercialReport>('get_commercial_report',{p_code:code,p_from:from,p_to:to,p_request:id,p_preview:preview});
export function commercialError(error:unknown){const message=error&&typeof error==='object'&&'message'in error?String(error.message):'';
  const known:Record<string,string>={
    'Module trial or purchase required':'Esta función requiere una prueba vigente o una contratación. Tu paquete contratado sigue disponible.',
    'One trial per business and module':'Este negocio ya utilizó la prueba de este módulo.',
    'The business has already used this trial or has a license':'Este negocio ya utilizó la prueba o tiene una licencia para este módulo.',
    'Module usage limit reached':'Alcanzaste el límite de uso de este módulo. Puedes consultar los resultados ya generados.',
    'Trial terms changed. Review the confirmation again':'Las condiciones o la confirmación cambiaron. Cierra esta ventana y vuelve a revisarlas.',
    'Module configuration changed. Refresh before saving':'La configuración cambió. Actualiza antes de guardar.',
    'This module has no operational implementation yet':'Este módulo todavía no tiene una implementación operativa. Puedes preparar su demostración, pero no ofrecer una prueba funcional.',
    'This module is not eligible for a trial':'La prueba no está disponible para este módulo en este momento.',
    'Configure the commercial price before offering a trial':'Configura el precio antes de ofrecer una prueba.',
    'Business owner access required':'Esta sección está reservada a la administración del negocio.',
    'Developer access required':'Esta acción requiere al administrador de plataforma.',
    'Pending purchase request unavailable':'La solicitud ya cambió de estado. Actualiza la lista.',
    'Module implementation is not ready':'La herramienta no está disponible para operaciones en este momento.',
    'This module is not available for purchase requests':'La contratación no está disponible. Revisa la disponibilidad del módulo.',
    'Module already purchased':'Este módulo ya está contratado.',
  };
  if(known[message])return known[message];
  if(error&&typeof error==='object'&&'code'in error&&['PGRST202','42883','42P01'].includes(String(error.code)))return 'Falta instalar panel-modulos-comerciales.sql en Supabase.';
  if(error&&typeof error==='object'&&'code'in error&&String(error.code)==='40001')return 'La operación cambió. Actualiza su estado antes de continuar.';
  return 'No se pudo confirmar la operación. Consulta el estado antes de repetirla.';
}
export function notifyCommercialChange(){window.dispatchEvent(new Event('natgold-access-changed'));try{localStorage.setItem('natgold-license-changed',`${Date.now()}:${crypto.randomUUID()}`);}catch{/* Server permissions remain authoritative. */}}
