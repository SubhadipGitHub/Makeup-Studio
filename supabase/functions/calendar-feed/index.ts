// calendar-feed: serves a team member's private calendar link as an iCalendar feed.
//
// GET /functions/v1/calendar-feed?t=<token>. Deployed with verify_jwt off: calendar apps can't send
// a login, so the long random token in the link is the credential. Only its SHA-256 hash is stored,
// and calendar_feed_events() re-checks on every fetch that the person is still active and allowed
// to see what the feed shows; a revoked or no-longer-allowed link returns 404.
//
// Calendar apps copy events to Google, Apple or Microsoft, so the feed carries no client name,
// phone, email, venue or notes: the booking reference, looks, area, status, artists and an admin link.
//
// Secrets: none. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildIcs, type Feed } from './ics.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return text('Method not allowed', 405);
  const token = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[A-Za-z0-9_=-]{20,100}$/.test(token)) return text('Calendar not found', 404);

  // Calendar apps poll every few minutes to every few hours; 60 an hour per link is plenty.
  const { data: allowed, error: rlErr } = await db.rpc('rate_limit', {
    p_bucket: 'calendar_feed', p_key: (await sha256(token)).slice(0, 32), p_max: 60, p_window: '1 hour',
  });
  if (rlErr) { console.error('rate_limit', rlErr.message); return text('Try again later', 503); }
  if (allowed === false) return text('Too many requests', 429);

  const { data, error } = await db.rpc('calendar_feed_events', { p_token: token });
  if (error) { console.error('calendar_feed_events', error.message); return text('Try again later', 503); }
  if (!data) return text('Calendar not found', 404);

  const ics = buildIcs(data as Feed);
  return new Response(req.method === 'HEAD' ? null : ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="bookings.ics"',
      'Cache-Control': 'private, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  });
});
