import { supabase } from './content';
import type { Barber, Channel, DateRange, Payment, Sale, Service } from './operations';

export type CatalogService = Service & { price: number | null; active: boolean; duration_minutes: number;
  item_kind?: 'service' | 'product'; product_commission_percent?: number | null;
  pos_category?:'combos'|'cuts'|'beard'|'treatments'|'extras'|'drinks'|'snacks'|'other';price_mode?:'fixed'|'manual'|'from';
  reference_price?:number|null;minimum_price?:number|null;pos_featured?:boolean;pos_note?:string|null;combo_tier?:number|null };
export type CatalogBarber = Barber & { photo_url: string | null; service_prices: Record<number, number> };
export type ServiceDraft = Omit<CatalogService, 'id'> & { id: number | null };
export type BarberDraft = Omit<CatalogBarber, 'created_at'>;
export type OrderChannel = Channel | 'tiktok' | 'regular';
export type SaleLine = Sale & {
  order_id: string | null; line_number: number | null; list_price: number | null; discount_amount: number | null;
  item_kind?: 'service' | 'product';
  combo_details?: {included:{key:string;label:string;catalog_id?:number|null;group_label?:string}[];choices:Record<string,string>}|null;
  item_note?:string|null; as_extra?:boolean;
};
export type SaleOrder = {
  id: string; client_id: string | null; client_name: string | null; payment_method: Payment;
  channel: OrderChannel; created_at: string; voided_at: string | null; void_reason: string | null;
  amount: number; subtotal: number; discount: number; commission_amount: number | null; lines: SaleLine[]; tip?: number | null; time_recorded?: boolean;
  cash_received?:number|null;cash_change?:number|null;payment_reference?:string|null;checkout_note?:string|null;
};
type CheckoutLine = { service_id: number; barber_id: string; amount: number; promotion_id: string | null };
export type Checkout = {
  client_id: string | null; payment_method: Payment; channel: OrderChannel; gold_eligible: boolean;
  lines: CheckoutLine[]; tip?: number;
};
export type SalesFilters = { barber?: string; service?: number | ''; payment?: Payment | ''; query?: string };
export type SalesOrders = {
  orders: SaleOrder[]; total: number; revenue: number; discounts: number; commissions: number | null;
  average_ticket: number; valid_orders: number;
};
export type Settlement = {
  id: string; barber_id: string; barber_name: string; amount: number; notes: string | null;
  paid_at: string; line_count: number;
};
export type CommissionLedger = {
  generated: number; paid: number; pending: number; voided_paid: number;
  lines: (SaleLine & { settlement_id: string | null })[]; settlements: Settlement[];
};
export type CheckoutCatalog = { services: CatalogService[]; barbers: CatalogBarber[]; payment_methods: Payment[] };

async function request<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const getCheckoutCatalog = () => request<CheckoutCatalog>('get_mvp_checkout_catalog');
export const savePaymentMethods = (methods: Payment[]) =>
  request<Payment[]>('save_mvp_payment_methods', { p_methods: methods });

export function saveService(service: ServiceDraft) {
  return request<CatalogService>('save_pos_catalog_item', {
    p_id: service.id, p_slug: service.slug, p_name: service.name, p_duration: service.duration_minutes,
    p_active: service.active, p_price: service.price, p_kind: service.item_kind ?? 'service',
    p_product_commission: service.product_commission_percent ?? 0,
    p_category:service.pos_category??(service.item_kind==='product'?'other':'cuts'),p_mode:service.price_mode??(service.price==null?'manual':'fixed'),
    p_reference:service.reference_price??null,p_minimum:service.minimum_price??null,p_featured:service.pos_featured??false,p_note:service.pos_note??null,
  });
}

export function saveBarberProfile(barber: BarberDraft) {
  return request<CatalogBarber>('save_mvp_barber_profile', {
    p_id: barber.id, p_name: barber.name, p_active: barber.active,
    p_commission_percent: barber.commission_percent, p_photo_url: barber.photo_url, p_service_prices: barber.service_prices,
  });
}

export function recordSaleBatch(id: string, checkout: Checkout) {
  return request<SaleOrder>('record_mvp_checkout', {
    p_id: id, p_client_id: checkout.client_id, p_payment_method: checkout.payment_method,
    p_channel: checkout.channel, p_gold_eligible: checkout.gold_eligible, p_lines: checkout.lines, p_tip: checkout.tip ?? 0,
  });
}

export function getSaleOrders(range: DateRange, filters: SalesFilters = {}, offset = 0, limit = 50) {
  return request<SalesOrders>('get_mvp_orders', {
    p_from: range.from, p_to: range.to, p_barber_id: filters.barber || null,
    p_service_id: filters.service === '' ? null : filters.service ?? null, p_payment_method: filters.payment || null,
    p_query: filters.query?.trim() || null, p_offset: offset, p_limit: limit,
  });
}

export const voidSaleOrder = (id: string, reason: string) =>
  request<SaleOrder>('void_mvp_order', { p_id: id, p_reason: reason });

export function getCommissionLedger(range: DateRange, barber?: string) {
  return request<CommissionLedger>('get_mvp_commission_ledger', {
    p_from: range.from, p_to: range.to, p_barber_id: barber || null,
  });
}

export function recordSettlement(id: string, barberId: string, lineIds: string[], notes = '') {
  return request<Settlement>('record_mvp_settlement', {
    p_id: id, p_barber_id: barberId, p_line_ids: lineIds, p_notes: notes.trim() || null,
  });
}
