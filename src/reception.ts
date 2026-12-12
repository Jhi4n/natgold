import { supabase } from './content';

export type ReceptionFields = {
  name: string | null;
  phone: string | null;
  age: number | null;
  service: string | null;
  interest: string | null;
  channel: string | null;
  campaign: string | null;
  visit_type: string | null;
  contact_opt_in: boolean | null;
};

export type ReceptionVisit = ReceptionFields & {
  id: string;
  created_at: string;
  updated_at: string;
};

type MetricGroup = { label: string; count: number };

export type ReceptionMetrics = {
  total: number;
  with_phone: number;
  contact_opt_in: number;
  by_age: MetricGroup[];
  by_service: MetricGroup[];
  by_interest: MetricGroup[];
  by_channel: MetricGroup[];
  by_campaign: MetricGroup[];
  by_visit_type: MetricGroup[];
};

const visitColumns = 'id, created_at, updated_at, name, phone, age, service, interest, channel, campaign, visit_type, contact_opt_in';

export async function canAccessReception(userId: string) {
  if (!supabase) return false;
  const result = await supabase.from('reception_staff').select('user_id').eq('user_id', userId).maybeSingle();
  if (result.error) throw result.error;
  return Boolean(result.data);
}

export async function readRecentVisits() {
  if (!supabase) throw new Error('Supabase no configurado');
  const result = await supabase.from('reception_visits').select(visitColumns)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
  if (result.error) throw result.error;
  return result.data as ReceptionVisit[];
}

export async function readReceptionMetrics(from: string, to: string) {
  if (!supabase) throw new Error('Supabase no configurado');
  const result = await supabase.rpc('get_reception_metrics', { p_from: from, p_to: to });
  if (result.error) throw result.error;
  return result.data as ReceptionMetrics;
}

export async function saveReceptionVisit(id: string, fields: ReceptionFields, expectedUpdatedAt: string | null) {
  if (!supabase) throw new Error('Supabase no configurado');
  const result = await supabase.rpc('save_reception_visit', {
    p_id: id,
    p_name: fields.name,
    p_phone: fields.phone,
    p_age: fields.age,
    p_service: fields.service,
    p_interest: fields.interest,
    p_channel: fields.channel,
    p_campaign: fields.campaign,
    p_visit_type: fields.visit_type,
    p_contact_opt_in: fields.contact_opt_in,
    p_expected_updated_at: expectedUpdatedAt,
  }).single();
  if (result.error) throw result.error;
  return result.data as ReceptionVisit;
}
