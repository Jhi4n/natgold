import { supabase } from './content';
import { periodRange } from './operations';
import type { DateRange } from './operations';

export type ReportPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'last30' | 'custom';
export type DailyRevenue = { day: string; revenue: number; services: number };
export type ReportCategory = { id?: string | number; name: string; count: number };
export type PanelDashboard = {
  revenue: number | null;
  commissions: number | null;
  discounts: number | null;
  today_revenue: number | null;
  month_revenue: number | null;
  services: number;
  sales: number;
  clients: number;
  new_clients: number;
  returning_clients: number;
  repeat_visits: number;
  prior_revenue: number | null;
  prior_services: number;
  prior_returning_clients: number;
  qr_clients: number | null;
  qr_clients_in_period: number | null;
  by_day: DailyRevenue[];
  by_recent_day: DailyRevenue[];
  by_service: ReportCategory[];
  by_payment: ReportCategory[];
  by_barber: (ReportCategory & { revenue: number })[];
  by_weekday: { key: number; count: number; revenue: number; active_days: number }[];
  by_hour: { key: number; count: number }[];
  by_channel: ReportCategory[];
  recent_orders: { id: string; created_at: string; client_name: string | null; service_name: string; barber_name: string; amount: number }[];
};

const dayInMilliseconds = 86_400_000;
export const toCalendarDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toIsoDay = (day: Date) => day.toISOString().slice(0, 10);

export function dayOffset(day: string, offset: number) {
  return toIsoDay(new Date(toCalendarDate(day).getTime() + offset * dayInMilliseconds));
}

export function totalDays(range: DateRange) {
  return Math.round((toCalendarDate(range.to).getTime() - toCalendarDate(range.from).getTime()) / dayInMilliseconds) + 1;
}

export function dashboardRange(period: Exclude<ReportPeriod, 'custom'>): DateRange {
  const today = periodRange('today').to;
  if (period === 'yesterday') {
    const yesterday = dayOffset(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (period === 'week') {
    const daysSinceMonday = (toCalendarDate(today).getUTCDay() + 6) % 7;
    return { from: dayOffset(today, -daysSinceMonday), to: today };
  }
  return periodRange(period);
}

export function comparisonRange(range: DateRange, period: ReportPeriod): DateRange {
  if (period === 'week') return { from: dayOffset(range.from, -7), to: dayOffset(range.to, -7) };
  if (period === 'month') {
    const lastMonth = toCalendarDate(range.from);
    lastMonth.setUTCDate(0);
    const comparableDays = Math.min(lastMonth.getUTCDate(), totalDays(range));
    lastMonth.setUTCDate(1);
    const from = toIsoDay(lastMonth);
    return { from, to: dayOffset(from, comparableDays - 1) };
  }
  return { from: dayOffset(range.from, -totalDays(range)), to: dayOffset(range.from, -1) };
}

export async function readPanelDashboard(range: DateRange, prior: DateRange) {
  if (!supabase) throw new Error('Supabase no configurado');
  const { data, error } = await supabase.rpc('get_panel_dashboard', {
    p_from: range.from, p_to: range.to, p_compare_from: prior.from, p_compare_to: prior.to,
  });
  if (error) throw error;
  return data as PanelDashboard;
}
