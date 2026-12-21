import {panelRpc} from './panelAccess';
import type {Client} from './operations';
export type InformationState='provided'|'not_asked'|'declined'|'pending_update';
export type MarketingConsent='not_asked'|'authorized'|'rejected'|'revoked';
export const informationStates:Record<InformationState,string>={provided:'Proporcionado',not_asked:'No consultado',declined:'Prefiere no proporcionarlo',pending_update:'Pendiente de actualizar'};
export const consentStates:Record<MarketingConsent,string>={not_asked:'No consultado',authorized:'Autorizado por el cliente',rejected:'Rechazado',revoked:'Revocado'};
export const clientConsent=(client?:Client):MarketingConsent=>client?.marketing_consent??(client?.contact_opt_in===true?'authorized':client?.contact_opt_in===false?'rejected':'not_asked');
export const clientInformationState=(client:Client|undefined,field:string,value:unknown):InformationState=>client?.field_states?.[field]??(value!=null&&value!==''&&value!=='unknown'?'provided':'not_asked');
export const readClientProfile=(id:string)=>panelRpc<Client|null>('get_client_profile',{p_client:id});
export const saveClientProfile=(id:string,patch:Record<string,unknown>,expected:string|null,confirm:boolean,request:string)=>panelRpc<Client>('save_client_profile',{p_id:id,p_patch:patch,p_expected_updated_at:expected,p_confirm_overwrite:confirm,p_request:request});
export type EnrichmentSuggestion={field:string;message:string};
export const readClientSuggestion=(id:string)=>panelRpc<EnrichmentSuggestion|null>('get_client_enrichment_suggestion',{p_client:id});
export const dismissClientSuggestion=(id:string,field:string)=>panelRpc<void>('dismiss_client_enrichment_suggestion',{p_client:id,p_field:field});
export type ObservedPatterns={visits:number;first_visit:string|null;last_visit:string|null;total_spent:number;average_ticket:number;actual_frequency_days:number|null;
  top_services:{name:string;units:number;amount:number}[];most_visited_barber:{barber_id:string;name:string;units:number}|null;usual_hours:{hour:number;visits:number}[];payment_methods:{payment_method:string;visits:number}[];note:string};
export const readObservedPatterns=(id:string)=>panelRpc<ObservedPatterns>('get_client_observed_patterns',{p_client:id});
export function clientProfileError(error:unknown){const message=error&&typeof error==='object'&&'message'in error?String(error.message):'';
  const known:Record<string,string>={'Confirm changes to existing client information':'Confirma que el cliente autoriza modificar los datos existentes.','A name is required for quick registration':'Indica al menos un nombre o continúa sin registrar al cliente.',
    'A phone is required for authorized promotions':'Agrega un celular válido para registrar la autorización de promociones. Puedes dejar el consentimiento como no consultado.',
    'Information state does not match the provided value':'Revisa que el estado de cada dato coincida con la información ingresada.','Review the birthday':'Revisa la fecha de cumpleaños.',
    'An authorized consent and valid phone are required for the welcome':'La bienvenida requiere un celular y autorización comercial vigente.'};
  if(known[message])return known[message];
  const code=error&&typeof error==='object'&&'code'in error?String(error.code):'';
  return code==='40001'?'La ficha cambió. Cierra y vuelve a abrir la edición para consultar su versión actual.':code==='23505'?'Este celular ya está registrado. Busca y selecciona la ficha existente; no se fusionarán personas automáticamente.':
    ['PGRST202','42883','42P01'].includes(code)?'Falta instalar panel-clientes-progresivos.sql en Supabase.':code==='23514'?'Revisa los valores ingresados: celular, fecha, longitud y frecuencia.':code==='42501'?'Tu cuenta no tiene permiso para esta acción.':'No se pudo guardar la ficha. Los artículos de la venta se conservan.';
}
