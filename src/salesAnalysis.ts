import { panelRpc } from './panelAccess';
import type { DateRange, Payment } from './operations';
import type { SaleOrder, SalesFilters } from './commerce';

export type SalesMetric = 'revenue' | 'balance' | 'visits' | 'commissions';
export type SalesSort = 'newest' | 'oldest' | 'highest' | 'lowest';
export type SalesStats = {
  revenue: number; balance: number; commissions: number; service_commissions: number; product_commissions: number;
  service_revenue: number; product_revenue: number; discounts: number; services: number; visits: number;
  unique_clients: number; unidentified_visits: number; average_ticket: number; tips: number; missing_tips: number;
  missing_commissions: number;
  series: ({ label: string } & Record<SalesMetric, number>)[];
  by_service: { service_id: number; name: string; item_kind: 'service' | 'product'; quantity: number; revenue: number }[];
  by_barber: { barber_id: string | null; name: string; photo_url: string | null; visits: number; revenue: number; commissions: number }[];
  by_payment: { payment_method: Payment; visits: number; revenue: number; tips: number; missing_tips: number }[];
};
export type SalesDashboardData = { current: SalesStats; previous: SalesStats; register: { total: number; orders: SaleOrder[] } };
export const SALES_PAGE_SIZE = 20;

export function readSalesDashboard(range: DateRange, filters: SalesFilters, page = 0, sort: SalesSort = 'newest', limit = SALES_PAGE_SIZE) {
  return panelRpc<SalesDashboardData>('get_sales_dashboard', {
    p_from: range.from, p_to: range.to, p_barber_id: filters.barber || null,
    p_service_id: filters.service === '' ? null : filters.service ?? null,
    p_payment_method: filters.payment || null, p_query: filters.query?.trim() || null,
    p_offset: page * limit, p_limit: limit, p_sort: sort,
  });
}

// Monetary amounts already use the immutable, rounded line snapshots from SQL.
export function percentChange(current: number, previous: number, comparable: boolean) {
  return comparable && previous > 0 ? (current - previous) / previous * 100 : null;
}
export function share(value: number, total: number) { return total > 0 ? value / total * 100 : 0; }
export function ticket(revenue: number, visits: number) { return visits > 0 ? Math.round(Math.round(revenue * 100) / visits) / 100 : 0; }

export function downloadSalesCsv(orders: SaleOrder[], filename: string) {
  const rows: (string | number)[][] = [['Fecha (Ecuador)', 'Venta', 'Cliente', 'Servicios', 'Productos', 'Barberos', 'Pago',
    'Subtotal USD', 'Descuento USD', 'Ventas USD (sin propinas)', 'Propinas USD', 'Comisiones servicios USD', 'Comisiones productos USD', 'Estado', 'Motivo']];
  for (const order of orders) rows.push([
    new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' }).format(new Date(order.created_at)),
    order.id, order.client_name ?? 'Cliente ocasional', order.lines.filter(l => l.item_kind !== 'product').map(l => l.service_name).join(' / '),
    order.lines.filter(l => l.item_kind === 'product').map(l => l.service_name).join(' / '), [...new Set(order.lines.map(l => l.barber_name))].join(' / '),
    order.payment_method, order.subtotal, order.discount, order.amount, order.tip ?? 'Sin registrar',
    order.lines.filter(l => l.item_kind !== 'product').reduce((sum,l) => sum + Math.round((l.commission_amount ?? 0)*100), 0)/100,
    order.lines.filter(l => l.item_kind === 'product').reduce((sum,l) => sum + Math.round((l.commission_amount ?? 0)*100), 0)/100,
    order.voided_at ? 'Anulada' : 'Válida', order.void_reason ?? '',
  ]);
  const csv = rows.map(row => row.map(value => {
    const safe = typeof value === 'string' && /^\s*[=+\-@\t\r\n]/.test(value) ? "'" + value : String(value);
    return '"' + safe.replaceAll('"','""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
