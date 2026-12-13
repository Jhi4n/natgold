import { supabase } from './content';

export const channels = {
  unknown: 'Sin registrar', walk_in: 'Pasó por el local', web: 'Sitio web', google: 'Google / Maps',
  whatsapp: 'WhatsApp', instagram: 'Instagram', referral: 'Recomendación', qr: 'QR del local', other: 'Otro',
} as const;

export const payments = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', other: 'Otro' } as const;

export type Channel = keyof typeof channels;
export type Payment = keyof typeof payments;
export type DateRange = { from: string; to: string };
export type Client = {
  id: string; name: string | null; phone: string | null; contact_opt_in: boolean | null;
  acquisition_channel: Channel | null; age: number | null; interest: string | null;
  created_at: string; updated_at: string;
};
export type ClientInput = Pick<Client, 'name' | 'phone' | 'contact_opt_in' | 'acquisition_channel' | 'age' | 'interest'>;
export type Barber = { id: string; name: string; active: boolean; commission_percent: number | null; created_at: string };
export type Service = { id: number; slug: string; name: string };
export type Sale = {
  id: string; client_id: string | null; client_name: string | null; barber_id: string;
  service_id: number; service_name: string; barber_name: string; amount: number;
  payment_method: Payment; channel: Channel; promotion_title: string | null;
  commission_percent: number | null; commission_amount: number | null; gold_eligible: boolean;
  created_at: string; voided_at: string | null; void_reason: string | null;
};
export type SaleInput = {
  client_id: string | null; service_id: number; barber_id: string; amount: number;
  payment_method: Payment; channel: Channel; promotion_id: string | null; gold_eligible: boolean;
};
export type ClientHistory = {
  visits: number; last_visit: string | null; total_spent: number; usual_barber: string | null;
  services: Sale[];
};
export type SalesSummary = {
  revenue: number; services: number; new_clients: number; returning_clients: number;
  average_ticket: number; commissions: number | null; after_commission: number | null;
  by_day: { date: string; revenue: number; services: number }[];
  by_service: { service_id: number; name: string; services: number; revenue: number }[];
  by_barber: { barber_id: string; name: string; services: number; revenue: number; commissions: number | null }[];
  by_channel: { channel: Channel; services: number; revenue: number }[];
  contactable_clients: number | null;
  by_age: { name: string; clients: number }[];
  by_interest: { name: string; clients: number }[];
  by_promotion: { name: string; services: number }[];
};

const moneyFormat = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const numberFormat = new Intl.NumberFormat('es-EC');
const localDate = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short',
});
const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const formatMoney = (value: number) => moneyFormat.format(value);
export const formatCount = (value: number) => numberFormat.format(value);
export const formatSaleDate = (value: string) => localDate.format(new Date(value));

export function periodRange(period: 'today' | 'month' | 'last30' = 'month'): DateRange {
  const parts = localDay.formatToParts(new Date());
  const to = ['year', 'month', 'day'].map(part => parts.find(item => item.type === part)?.value).join('-');
  if (period === 'today') return { from: to, to };
  if (period === 'month') return { from: to.slice(0, 8) + '01', to };
  const from = new Date(to + 'T00:00:00Z');
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: from.toISOString().slice(0, 10), to };
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

async function writeRow<T>(name: string, args: Record<string, unknown>) {
  const rows = await rpc<T[]>(name, args);
  if (!rows?.[0]) throw new Error('El servidor no devolvió el registro');
  return rows[0];
}

export const searchClients = (query: string) => rpc<Client[]>('search_mvp_clients', { p_query: query, p_limit: 30 });
export const getClientHistory = (id: string) => rpc<ClientHistory>('get_mvp_client_history', { p_client_id: id });
export const getBarbers = () => rpc<Barber[]>('get_mvp_barbers');
export const getSalesSummary = (range: DateRange) =>
  rpc<SalesSummary>('get_mvp_dashboard', { p_from: range.from, p_to: range.to });

export async function getServices() {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.from('mvp_services').select('id,slug,name').eq('active', true).order('id');
  if (error) throw error;
  return data as Service[];
}

export function saveClient(id: string, client: ClientInput, expectedUpdatedAt: string | null) {
  return writeRow<Client>('save_mvp_client', {
    p_id: id, p_name: client.name, p_phone: client.phone, p_contact_opt_in: client.contact_opt_in,
    p_acquisition_channel: client.acquisition_channel, p_age: client.age, p_interest: client.interest,
    p_expected_updated_at: expectedUpdatedAt,
  });
}

export function saveBarber(id: string, name: string, active: boolean, percent: number) {
  return writeRow<Barber>('save_mvp_barber', {
    p_id: id, p_name: name, p_active: active, p_commission_percent: percent,
  });
}

export function recordSale(id: string, sale: SaleInput) {
  return writeRow<Sale>('record_mvp_sale', {
    p_id: id, p_client_id: sale.client_id, p_service_id: sale.service_id, p_barber_id: sale.barber_id,
    p_amount: sale.amount, p_payment_method: sale.payment_method, p_channel: sale.channel,
    p_promotion_id: sale.promotion_id, p_gold_eligible: sale.gold_eligible,
  });
}

export const getSales = (range: DateRange, barber: string, offset = 0) =>
  rpc<Sale[]>('get_mvp_sales', { p_from: range.from, p_to: range.to, p_barber_id: barber || null, p_limit: 50, p_offset: offset });

export const voidSale = (id: string, reason: string) =>
  writeRow<Sale>('void_mvp_sale', { p_id: id, p_reason: reason });

export function operationError(error: unknown, fallback: string, migration = 'mvp.sql') {
  if (error && typeof error === 'object' && 'code' in error) {
    if (error.code === '42501') return 'Tu cuenta carece del permiso para esta acción.';
    if (error.code === '40001') return 'El registro cambió. Consulta la versión más reciente antes de volver a guardar.';
    if (error.code === '23505') return 'Este celular ya pertenece a una ficha. Busca al cliente antes de continuar.';
    if (error.code === 'PGRST202' || error.code === 'PGRST205') {
      return `Falta aplicar la migración ${migration} en Supabase.`;
    }
  }
  return fallback;
}
