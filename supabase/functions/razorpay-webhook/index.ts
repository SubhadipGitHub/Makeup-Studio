// razorpay-webhook: Razorpay tells the studio a payment link was paid, expired or cancelled.
//
// Deployed with verify_jwt off: Razorpay can't send a Supabase login. Every request must carry a
// valid X-Razorpay-Signature (HMAC-SHA256 of the raw body with the webhook secret), so nobody else
// can mark a payment paid. handle_razorpay_event() records each event id once; a repeat delivery
// changes nothing. Once an event is recorded the response is 200, so Razorpay stops retrying;
// anything needing a person becomes a task on the booking.
//
// Secrets: RAZORPAY_WEBHOOK_SECRET (the secret typed when adding the webhook in Razorpay).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseEvent, sha256Hex, verifySignature } from './event.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) {
    console.error('RAZORPAY_WEBHOOK_SECRET is not set');
    return json({ error: 'Not configured' }, 503); // Razorpay retries, so nothing is lost while it's being set up
  }
  const body = await req.text();
  if (body.length > 100_000) return json({ error: 'Too large' }, 413);
  if (!(await verifySignature(body, req.headers.get('x-razorpay-signature'), secret))) return json({ error: 'Bad signature' }, 401);

  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return json({ error: 'Bad JSON' }, 400); }
  const e = parseEvent(raw);
  const eventId = req.headers.get('x-razorpay-event-id') || `sha256:${await sha256Hex(body)}`;

  const { data, error } = await db.rpc('handle_razorpay_event', {
    p_event_id: eventId.slice(0, 100), p_type: e.type, p_link_id: e.link_id, p_payment_ref: e.payment_ref,
    p_amount_paise: e.amount_paise, p_method: e.method, p_paid_at: e.paid_at,
  });
  if (error) {
    console.error('handle_razorpay_event', error.message);
    return json({ error: 'Not recorded' }, 500); // nothing was saved; Razorpay will retry
  }
  return json({ outcome: data });
});
