import { getCheckoutCatalog } from './commerce';
import type { CatalogService, CheckoutCatalog, SaleOrder } from './commerce';
import { panelRpc } from './panelAccess';
import type { Channel, Client, Payment } from './operations';

export const posCategories = { combos:'Combos NATGOLD', cuts:'Cortes', beard:'Barba y cejas', treatments:'Tratamientos', extras:'Extras', drinks:'Bebidas', snacks:'Snacks', other:'Otros productos' } as const;
export type PosCategory = keyof typeof posCategories;
export type ComboComponent = { key:string; label:string; catalog_id?:number | null;catalog_ids?:number[];group_key?:string;group_label?:string };
export type ComboDefinition = { included:ComboComponent[]; groups:{key:string;label:string;options:ComboComponent[]}[];selection_mode?:'package'|'required' };
export type PosItem = CatalogService & { pos_category?:PosCategory; price_mode?:'fixed'|'manual'|'from'; reference_price?:number|null;
  minimum_price?:number|null; combo_definition?:ComboDefinition|null; pos_featured?:boolean; pos_note?:string|null; frequency?:number;pos_key?:string;seller_required?:boolean };
export type PosCatalog = Omit<CheckoutCatalog,'services'> & { services:PosItem[]; pos_ready:boolean;checkout_api?:'record_sale'|'complete_sale';schema_version?:string };
export type TipAllocation={barberId:string;amount:string};
let checkoutApi='record_pos_checkout';
export type CartLine = { id:string; serviceId:number; barberId:string; amount:string; quantity:number; choices:Record<string,string>;
  note:string; promotionId:string; asExtra:boolean };
export type SaleDraftPayload = { client:Client|null; barberId:string; lines:CartLine[]; payment:Payment; channel:Channel; tip:string; reference:string; note:string;tipAllocations?:TipAllocation[] };
export type SaleDraft = { id:string;revision:number;status:'draft'|'pending';payload:SaleDraftPayload;updated_at:string };
export type PosCheckout = { client_id:string|null;payment_method:Payment;channel:Channel;gold_eligible:boolean;tip:number;received:number|null;
  reference:string;note:string;draft_id:string|null;draft_revision:number|null;
  tip_allocations?:{barber_id:string;amount:number}[];
  lines:{service_id:number;barber_id:string|null;amount:number;promotion_id:string|null;choices:Record<string,string>;note:string;as_extra:boolean}[] };

export async function readPosCatalog():Promise<PosCatalog> {
  try { const catalog=await panelRpc<PosCatalog>('get_pos_catalog');checkoutApi=catalog.checkout_api??'record_pos_checkout';return catalog; }
  catch(e) {
    if(e && typeof e==='object' && 'code' in e && ['PGRST202','42883'].includes(String(e.code))) {
      const catalog=await getCheckoutCatalog();return {...catalog,pos_ready:false};
    }
    throw e;
  }
}
export type SavedSalesPage={total:number;pending_total?:number;draft_total?:number;drafts:SaleDraft[]};
export const readPosDrafts=()=>checkoutApi==='record_pos_checkout'?panelRpc<SavedSalesPage>('get_pos_drafts'):readSavedSales(null,'',0);
export async function readSavedSales(status:'draft'|'pending'|null,query:string,page:number):Promise<SavedSalesPage>{
  if(checkoutApi!=='record_pos_checkout')return panelRpc<SavedSalesPage>('get_saved_sales',{p_status:status,p_query:query,p_page:page,p_limit:25});
  const result=await panelRpc<SavedSalesPage>('get_pos_drafts');const search=query.toLowerCase().trim();
  const rows=result.drafts.filter(row=>(!status||row.status===status)&&(!search||`${row.payload.client?.name??''} ${row.payload.client?.phone??''} ${row.id}`.toLowerCase().includes(search)));
  return {...result,total:rows.length,pending_total:result.drafts.filter(d=>d.status==='pending').length,draft_total:result.drafts.filter(d=>d.status==='draft').length,drafts:rows.slice(page*25,(page+1)*25)};
}
export const savePosDraft=(id:string,revision:number|null,status:SaleDraft['status'],payload:SaleDraftPayload)=>
  panelRpc<SaleDraft>('save_pos_draft',{p_id:id,p_revision:revision,p_status:status,p_payload:payload});
export const removePosDraft=(id:string,revision:number)=>panelRpc<void>('delete_pos_draft',{p_id:id,p_revision:revision});
export const readPosRecent=()=>panelRpc<SaleOrder[]>('get_pos_recent_orders');
export const findPosOrder=(id:string)=>panelRpc<SaleOrder|null>('find_pos_order',{p_id:id});
export const cancelSaleAttempt=(id:string)=>panelRpc<{state:'cancelled'|'confirmed';record?:SaleOrder}>('cancel_financial_attempt',{p_kind:'sale',p_id:id,p_reason:'El operador cancela el intento no confirmado para revisar los datos.'});
export function recordPosSale(id:string,checkout:PosCheckout) {
  return panelRpc<SaleOrder>(checkoutApi,{p_id:id,p_client_id:checkout.client_id,p_payment_method:checkout.payment_method,
    p_channel:checkout.channel,p_gold_eligible:checkout.gold_eligible,p_lines:checkout.lines,p_tip:checkout.tip,p_received:checkout.received,
    p_reference:checkout.reference,p_note:checkout.note,p_draft_id:checkout.draft_id,p_draft_revision:checkout.draft_revision,
    ...(checkoutApi==='complete_sale'?{p_tip_allocations:checkout.tip_allocations??[]}: {})});
}
