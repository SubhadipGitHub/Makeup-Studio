// payment-link: creates or cancels a Razorpay payment link for one due payment.
//
// Called from the admin with the member of staff's own login (verify_jwt on). payment_link_request()
// runs as them, so it checks they can manage payments, that "Take payments online" is on and that
// the payment can be paid online; it returns a live link to reuse if there is one. The client
// gets nothing from Razorpay directly (notify is off): staff send the link on WhatsApp.
//
// Sent to Razorpay: the amount, a description with the booking reference, and the client's name,
// phone and email (if given) so checkout is pre-filled. Nothing else.
//
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '';
const RAZORPAY = (Deno.env.get('RAZORPAY_API_BASE') ?? 'https://api.razorpay.com').replace(/\/+$/, '');
const svc = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

interface Ctx {
  payment_id: string; amount_paise: number; label: string; due_date: string | null; booking_id: string; reference: string;
  studio: string; dial: string; customer: { name: string; phone: string; email: string | null } | null;
  existing: { link_id: string; url: string; expires_at: string | null } | null;
  link_id?: string;
}

/** Indian mobile numbers become +91XXXXXXXXXX; anything else is left out rather than guessed. */
function contact(phone: string | undefined, dial: string) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 10) return `+${dial}${d}`;
  if (d.length === 10 + dial.length && d.startsWith(dial)) return `+${d}`;
  return undefined;
}

/** A week after the due date, at least two days from now; two weeks when there is no due date. */
function expiry(due: string | null) {
  const now = Date.now();
  const twoDays = now + 2 * 86400_000;
  const t = due ? Math.max(new Date(`${due}T23:59:59+05:30`).getTime() + 7 * 86400_000, twoDays) : now + 14 * 86400_000;
  return Math.floor(Math.min(t, now + 180 * 86400_000) / 1000);
}

async function razorpay(path: string, body: unknown, keyId: string, keySecret: string) {
  const res = await fetch(`${RAZORPAY}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  const message = (data as { error?: { description?: string } })?.error?.description;
  return { ok: res.ok, status: res.status, data: data as Record<string, unknown>, message };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);

  let input: { payment_id?: string; action?: string };
  try { input = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const action = input.action === 'cancel' ? 'cancel' : 'create';
  if (!input.payment_id || !/^[0-9a-f-]{36}$/i.test(input.payment_id)) return json({ error: 'Bad request' }, 400);

  const user = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await user.rpc('payment_link_request', { p_payment: input.payment_id, p_action: action });
  if (error) return json({ error: error.message }, 400);
  const ctx = data as Ctx;

  const keyId = Deno.env.get('RAZORPAY_KEY_ID');
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
  const missing = [!keyId && 'RAZORPAY_KEY_ID', !keySecret && 'RAZORPAY_KEY_SECRET'].filter(Boolean);
  if (missing.length) return json({ status: 'not_connected', missing });

  if (action === 'cancel') {
    const r = await razorpay(`/v1/payment_links/${encodeURIComponent(ctx.link_id!)}/cancel`, {}, keyId!, keySecret!);
    if (!r.ok) return json({ error: `Razorpay didn't cancel the link: ${r.message ?? r.status}. If the client has just paid, it will show here shortly.` }, 409);
    await svc.rpc('set_payment_link_state', { p_link_id: ctx.link_id, p_state: 'cancelled' });
    return json({ status: 'cancelled' });
  }

  if (ctx.existing?.url) return json({ status: 'ok', url: ctx.existing.url, expires_at: ctx.existing.expires_at, reused: true });

  const expireBy = expiry(ctx.due_date);
  const customer = ctx.customer
    ? Object.fromEntries(Object.entries({
        name: ctx.customer.name?.slice(0, 100), contact: contact(ctx.customer.phone, ctx.dial || '91'), email: ctx.customer.email ?? undefined,
      }).filter(([, v]) => v))
    : undefined;
  const r = await razorpay('/v1/payment_links', {
    amount: ctx.amount_paise,
    currency: 'INR',
    accept_partial: false,
    reference_id: `${ctx.payment_id.replace(/-/g, '').slice(0, 24)}-${Math.floor(Date.now() / 1000)}`,
    description: `${ctx.label} · booking ${ctx.reference}`.slice(0, 2048),
    customer,
    notify: { sms: false, email: false },
    reminder_enable: false,
    expire_by: expireBy,
    notes: { payment_id: ctx.payment_id, booking: ctx.reference },
  }, keyId!, keySecret!);
  if (!r.ok || typeof r.data.id !== 'string' || typeof r.data.short_url !== 'string') {
    console.error('razorpay create', r.status, r.message);
    return json({ error: `Razorpay didn't create the link: ${r.message ?? r.status}` }, 502);
  }
  const expiresAt = new Date(expireBy * 1000).toISOString();
  const { error: saveErr } = await svc.rpc('save_payment_link', {
    p_payment: ctx.payment_id, p_link_id: r.data.id, p_url: r.data.short_url, p_expires: expiresAt,
  });
  if (saveErr) {
    // Don't leave a payable link the admin doesn't know about.
    await razorpay(`/v1/payment_links/${encodeURIComponent(r.data.id)}/cancel`, {}, keyId!, keySecret!);
    return json({ error: saveErr.message }, 409);
  }
  return json({ status: 'ok', url: r.data.short_url, expires_at: expiresAt });
});
