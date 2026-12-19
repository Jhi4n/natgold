import { getCheckoutCatalog } from './commerce';
import type { CatalogService, CheckoutCatalog, SaleOrder } from './commerce';
import { panelRpc } from './panelAccess';
import type { Channel, Client, Payment } from './operations';

export const posCategories = { combos:'Combos NATGOLD', cuts:'Cortes', beard:'Barba y cejas', treatments:'Tratamientos', extras:'Extras', drinks:'Bebidas', snacks:'Snacks', other:'Otros productos' } as const;
export type PosCategory = keyof typeof posCategories;
export type ComboComponent = { key:string; label:string; catalog_id?:number | null };
export type ComboDefinition = { included:ComboComponent[]; groups:{key:string;label:string;options:ComboComponent[]}[] };
export type PosItem = CatalogService & { pos_category?:PosCategory; price_mode?:'fixed'|'manual'|'from'; reference_price?:number|null;
  minimum_price?:number|null; combo_definition?:ComboDefinition|null; pos_featured?:boolean; pos_note?:string|null; frequency?:number;pos_key?:string;seller_required?:boolean };
export type PosCatalog = Omit<CheckoutCatalog,'services'> & { services:PosItem[]; pos_ready:boolean };
export type CartLine = { id:string; serviceId:number; barberId:string; amount:string; quantity:number; choices:Record<string,string>;
  note:string; promotionId:string; asExtra:boolean };
export type SaleDraftPayload = { client:Client|null; barberId:string; lines:CartLine[]; payment:Payment; channel:Channel; tip:string; reference:string; note:string };
export type SaleDraft = { id:string;revision:number;status:'draft'|'pending';payload:SaleDraftPayload;updated_at:string };
export type PosCheckout = { client_id:string|null;payment_method:Payment;channel:Channel;gold_eligible:boolean;tip:number;received:number|null;
  reference:string;note:string;draft_id:string|null;draft_revision:number|null;
  lines:{service_id:number;barber_id:string|null;amount:number;promotion_id:string|null;choices:Record<string,string>;note:string;as_extra:boolean}[] };

export async function readPosCatalog():Promise<PosCatalog> {
  try { return await panelRpc<PosCatalog>('get_pos_catalog'); }
  catch(e) {
    if(e && typeof e==='object' && 'code' in e && ['PGRST202','42883'].includes(String(e.code))) {
      const catalog=await getCheckoutCatalog();return {...catalog,pos_ready:false};
    }
    throw e;
  }
}
export const readPosDrafts=()=>panelRpc<{total:number;drafts:SaleDraft[]}>('get_pos_drafts');
export const savePosDraft=(id:string,revision:number|null,status:SaleDraft['status'],payload:SaleDraftPayload)=>
  panelRpc<SaleDraft>('save_pos_draft',{p_id:id,p_revision:revision,p_status:status,p_payload:payload});
export const removePosDraft=(id:string,revision:number)=>panelRpc<void>('delete_pos_draft',{p_id:id,p_revision:revision});
export const readPosRecent=()=>panelRpc<SaleOrder[]>('get_pos_recent_orders');
export const findPosOrder=(id:string)=>panelRpc<SaleOrder|null>('find_pos_order',{p_id:id});
export function recordPosSale(id:string,checkout:PosCheckout) {
  return panelRpc<SaleOrder>('record_pos_checkout',{p_id:id,p_client_id:checkout.client_id,p_payment_method:checkout.payment_method,
    p_channel:checkout.channel,p_gold_eligible:checkout.gold_eligible,p_lines:checkout.lines,p_tip:checkout.tip,p_received:checkout.received,
    p_reference:checkout.reference,p_note:checkout.note,p_draft_id:checkout.draft_id,p_draft_revision:checkout.draft_revision});
}
