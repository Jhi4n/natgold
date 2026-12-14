import { createClient } from '@supabase/supabase-js';

export type Video = { id: string; title: string; url: string; cover: string; service: number | null };
export type Offer = {
  id: string;
  title: string;
  kind?: 'promotion' | 'raffle';
  price: number | null;
  starts: string;
  ends: string;
  terms: string;
  service: number | null;
  url?: string;
};
export type Content = { videos: Video[]; offers: Offer[]; featured: string | null };
export const emptyContent: Content = { videos: [], offers: [], featured: null };

const env = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
// Supabase consumes the fragment during client initialization, before the panel renders.
const authFragment = typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.slice(1)) : null;
let recoveryAccessToken = authFragment?.get('type') === 'recovery' ? authFragment.get('access_token') : null;
export function matchesRecoveryLink(accessToken: string) {
  if (recoveryAccessToken !== accessToken) return false;
  recoveryAccessToken = null;
  return true;
}
export const supabase = typeof window !== 'undefined' && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
  : null;

export async function readContent() {
  if (!supabase) return { data: emptyContent, revision: 0 };
  const result = await supabase.from('site_content').select('data, revision').eq('id', 1).single();
  if (result.error) throw result.error;
  return { data: result.data.data as Content, revision: result.data.revision as number };
}

export function httpsUrl(input: string) {
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function videoPlayer(input: string) {
  const url = httpsUrl(input);
  if (!url) return null;
  const host = url.hostname;
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
    id = url.pathname === '/watch' ? url.searchParams.get('v')
      : url.pathname.startsWith('/shorts/') ? url.pathname.split('/')[2] : null;
  }
  if (id && /^[\w-]{11}$/.test(id)) return { kind: 'embed', url: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1` };
  if (host === 'www.instagram.com' || host === 'instagram.com') {
    const post = url.pathname.match(/^\/(p|reel)\/([\w-]+)\/?$/);
    if (post) return { kind: 'embed', url: `https://www.instagram.com/${post[1]}/${post[2]}/embed/` };
  }
  if (/\.(mp4|webm)$/i.test(url.pathname)) return { kind: 'file', url: url.href };
  return null;
}

export function offerTime(date: string) {
  return Date.parse(`${date}-05:00`);
}
