import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const supabaseConfigured = Boolean(url && key);

/** The address calendar apps fetch a team member's private calendar link from (calendar-feed function). */
export const calendarFeedUrl = (token: string) =>
  `${(url ?? '').replace(/\/+$/, '')}/functions/v1/calendar-feed?t=${encodeURIComponent(token)}`;

/** Which sign-in providers the project has switched on (Supabase Auth's public settings). */
export async function authProviders(): Promise<{ google: boolean }> {
  if (!url || !key) return { google: false };
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    const body = (await res.json()) as { external?: Record<string, boolean> };
    return { google: Boolean(body.external?.google) };
  } catch {
    return { google: false };
  }
}

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Turn a Supabase/Postgres error into a short message for people. */
export function errorText(err: unknown): string {
  if (!err) return 'Something went wrong.';
  if (typeof err === 'string') return err;
  const e = err as { message?: string; details?: string; hint?: string };
  return e.message || e.details || 'Something went wrong.';
}
