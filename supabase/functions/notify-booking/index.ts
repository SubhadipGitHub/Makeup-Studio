// notify-booking: emails the customer when their booking moves to a new status.
//
// Called by the `trg_queue_booking_status_email` trigger (migration 0010) with
// {"history_id": <booking_status_history.id>}. Deployed with verify_jwt off: the request carries
// only a history id, each status change emails at most once (claimed on
// `notifications_status_email_once`; only a failed or unconfigured attempt may be retried), and
// only changes from the last hour are considered, so a forged or repeated call can't send
// anything that wasn't going to be sent anyway.
//
// The wording follows the customer-facing status lines in src/lib/types.ts
// (BOOKING_STATUS_CUSTOMER). Staff notes and cancellation reasons are never included: they are
// written for the team.
//
// Secrets: RESEND_API_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_AGE_MS = 60 * 60 * 1000;

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = Record<string, unknown>;
type Line = [label: string, value: string];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const str = (v: unknown) => (v == null ? '' : String(v).trim());

const fmtDate = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const t = new Date(`${d}T00:00:00Z`);
  return t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

const fmtMoney = (n: unknown) => {
  const v = Number(n);
  return n == null || n === '' || !Number.isFinite(v) || v <= 0
    ? ''
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v);
};

function waDigits(phone: string, dial: string) {
  const d = phone.replace(/\D/g, '');
  if (!d) return '';
  if (d.length > 10) return d;
  return `${dial.replace(/\D/g, '') || '91'}${d.replace(/^0+/, '')}`;
}

function firstName(name: string) {
  const clean = name.normalize('NFC').replace(/[^\p{L}\p{M} .'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const first = clean.split(' ')[0] ?? '';
  if (!first || first.length > 30) return '';
  const rest = first === first.toLocaleUpperCase('en') ? first.slice(1).toLocaleLowerCase('en') : first.slice(1);
  return first.charAt(0).toLocaleUpperCase('en') + rest;
}

const isEmail = (v: string) => v.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(v);

// Subject lines: the same customer-facing wording the site uses (BOOKING_STATUS_CUSTOMER).
const HEADLINE: Record<string, string> = {
  approved: 'Your date is available — a quote is on its way',
  confirmed: 'Your date is confirmed',
  artist_assigned: 'Your artist has been assigned',
  deposit_received: 'Advance received',
  completed: 'Thank you — your booking is complete',
  cancelled: 'Booking cancelled',
  rescheduled: 'Your booking has a new date',
};

const BTN = 'display:inline-block;margin:0 8px 8px 0;padding:10px 16px;color:#fff;border-radius:6px;font:600 14px Arial,sans-serif;text-decoration:none';
const CELL = 'padding:6px 12px 6px 0;vertical-align:top;font:14px/1.5 Arial,sans-serif;';

async function setStatus(id: string, status: string, extra: Row) {
  await db.from('notifications').update({ status, ...extra }).eq('id', id);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let historyId = 0;
  try {
    historyId = Number((await req.json())?.history_id);
  } catch { /* handled below */ }
  if (!Number.isSafeInteger(historyId) || historyId <= 0) return json({ error: 'history_id required' }, 400);

  const { data: h, error: hErr } = await db
    .from('booking_status_history')
    .select('id, to_status, old_date, new_date, changed_at, booking:bookings(id, reference, event_date, event_dates, location, deposit_amount, customer:customers(name, email))')
    .eq('id', historyId)
    .maybeSingle();
  if (hErr) return json({ error: 'lookup failed' }, 500);
  if (!h) return json({ error: 'not found' }, 404);
  if (Date.now() - new Date(h.changed_at as string).getTime() > MAX_AGE_MS) return json({ skipped: 'too old' });

  const to = str(h.to_status);
  if (!HEADLINE[to]) return json({ skipped: 'no email for this status' });

  // Many-to-one embeds come back as objects; the generated types call them arrays.
  const one = (v: unknown) => ((Array.isArray(v) ? v[0] : v) ?? {}) as Row;
  const b = one(h.booking);
  const c = one(b.customer);
  const email = str(c.email).toLowerCase();
  if (!email || !isEmail(email)) return json({ skipped: 'no customer email' });

  const [{ data: s }, { data: sw }] = await Promise.all([
    db.from('studio_settings')
      .select('business_name, owner_display_name, site_url, notification_sender, country_dial_code, whatsapp_number, phone_primary, email, send_booking_status_emails')
      .eq('id', 1).single(),
    db.from('feature_switches').select('enabled').eq('key', 'online_booking_confirmation').maybeSingle(),
  ]);
  if (s?.send_booking_status_emails === false) return json({ skipped: 'turned off' });

  const reference = str(b.reference);
  const template = `booking_${to}`;

  // Claim the one email this status change may send.
  let noteId: string | null = null;
  const { data: claim, error: claimErr } = await db
    .from('notifications')
    .insert({ recipient: email, channel: 'email', template, booking_id: b.id, status_history_id: historyId, status: 'sending', payload: { reference } })
    .select('id')
    .single();
  if (!claimErr) noteId = claim.id as string;
  else if (claimErr.code === '23505') {
    const { data: retry } = await db
      .from('notifications')
      .update({ status: 'sending' })
      .eq('status_history_id', historyId).eq('channel', 'email')
      .in('status', ['failed', 'not_connected'])
      .select('id')
      .maybeSingle();
    noteId = (retry?.id as string | undefined) ?? null;
    if (!noteId) return json({ skipped: 'already handled' });
  } else return json({ error: 'claim failed' }, 500);

  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const sender = str(s?.notification_sender);
  const missing = [!apiKey && 'RESEND_API_KEY', !sender && 'notification_sender'].filter(Boolean);
  if (missing.length) {
    await setStatus(noteId, 'not_connected', { payload: { reference, missing } });
    return json({ skipped: 'not configured', missing });
  }

  const business = str(s?.business_name) || 'Studio';
  const owner = str(s?.owner_display_name);
  const dial = str(s?.country_dial_code);
  const siteUrl = str(s?.site_url).replace(/\/+$/, '');
  const first = firstName(str(c.name));

  const bookingDates = ((b.event_dates as string[] | null) ?? []).map(fmtDate).filter(Boolean);
  const dateText = to === 'rescheduled'
    ? fmtDate(str(h.new_date))
    : (bookingDates.join(', ') || fmtDate(str(b.event_date)));
  const oldDate = to === 'rescheduled' ? fmtDate(str(h.old_date)) : '';
  const amount = to === 'deposit_received' ? fmtMoney(b.deposit_amount) : '';
  const location = str(b.location);
  const onDate = dateText ? ` for ${dateText}` : '';

  const body: Record<string, string> = {
    approved: `Your date is available, and ${owner || 'we'} will send you a quote soon.`,
    confirmed: `Your booking${onDate} is confirmed.`,
    artist_assigned: `An artist has been assigned to your booking${onDate}.`,
    deposit_received: `We've received your advance${amount ? ` of ${amount}` : ''}. Thank you.`,
    rescheduled: `Your booking has moved to ${dateText || 'a new date'}${oldDate ? ` (it was ${oldDate})` : ''}. We'll confirm the new date with you.`,
    cancelled: `Your booking${onDate} has been cancelled. If you have any questions, please get in touch.`,
    completed: `Thank you for choosing ${business}. We hope you loved your look.`,
  };

  const lines: Line[] = ([
    ['Reference', reference],
    [to === 'rescheduled' ? 'New date' : 'Date', dateText],
    ['Where', location],
    ['Advance', amount],
  ] as Line[]).filter((l) => l[1]);

  const studioWa = waDigits(str(s?.whatsapp_number), dial);
  const studioWaLink = studioWa ? `https://wa.me/${studioWa}?text=${encodeURIComponent(`Hi, about my booking ${reference}`)}` : '';
  const studioTel = str(s?.phone_primary) ? waDigits(str(s?.phone_primary), dial) : '';
  const intl = (digits: string) => {
    const cc = dial.replace(/\D/g, '');
    return cc && digits.startsWith(cc) ? `+${cc} ${digits.slice(cc.length)}` : `+${digits}`;
  };
  const contactLine = studioWa && studioWa === studioTel
    ? `WhatsApp or phone, ${intl(studioWa)}`
    : [studioWa ? `WhatsApp, ${intl(studioWa)}` : '', studioTel ? `phone, ${intl(studioTel)}` : ''].filter(Boolean).join(' or ');
  const replyTo = str(s?.email);
  const trackUrl = sw?.enabled && siteUrl && to !== 'completed' && to !== 'cancelled'
    ? `${siteUrl}/track?ref=${encodeURIComponent(reference)}` : '';
  const reviewUrl = to === 'completed' && siteUrl ? `${siteUrl}/review?ref=${encodeURIComponent(reference)}` : '';

  const buttons = [
    reviewUrl ? `<a href="${esc(reviewUrl)}" style="${BTN};background:#8a2432">Leave a review</a>` : '',
    trackUrl ? `<a href="${esc(trackUrl)}" style="${BTN};background:#8a2432">Check your booking</a>` : '',
    studioWaLink ? `<a href="${esc(studioWaLink)}" style="${BTN};background:#1f6f43">Message us on WhatsApp</a>` : '',
  ].join('');
  const footer = `You're receiving this because you have a booking with ${business}.${replyTo ? '' : ` Replies to this email aren't read${studioWa ? '; please message us on WhatsApp instead' : ''}.`}`;
  const greeting = first ? `Hi ${first},` : 'Hello,';
  const subject = `${HEADLINE[to]} (${reference})`;

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f3ef;color:#1f1a17">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font:12px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a6d3b">${esc(business)}</p>
<h1 style="margin:0 0 12px;font:600 20px/1.3 Arial,sans-serif">${esc(HEADLINE[to])}</h1>
<p style="margin:0 0 8px;font:14px/1.6 Arial,sans-serif">${esc(greeting)}</p>
<p style="margin:0 0 16px;font:14px/1.6 Arial,sans-serif">${esc(body[to])}</p>
<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${lines
    .map(([k, v]) => `<tr><td style="${CELL}color:#6b625c;white-space:nowrap">${esc(k)}</td><td style="${CELL}">${esc(v)}</td></tr>`)
    .join('')}</table>
${contactLine ? `<p style="margin:16px 0 0;font:14px/1.6 Arial,sans-serif">You can reach us on ${esc(contactLine)}.</p>` : ''}
${buttons ? `<p style="margin:20px 0 0">${buttons}</p>` : ''}
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b625c">${esc(footer)}</p>
</div></body></html>`;

  const text = [
    HEADLINE[to], '', greeting, body[to], '',
    ...lines.map(([k, v]) => `${k}: ${v}`), '',
    contactLine ? `You can reach us on ${contactLine}.` : '',
    reviewUrl ? `Leave a review: ${reviewUrl}` : '',
    trackUrl ? `Check your booking: ${trackUrl}` : '',
    studioWaLink ? `WhatsApp: ${studioWaLink}` : '',
    '', footer,
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `booking-status-${historyId}` },
    body: JSON.stringify({
      from: `"${business.replace(/["\\\r\n]/g, '')}" <${sender}>`,
      to: [email],
      subject,
      html,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    await setStatus(noteId, 'failed', { payload: { reference, http: res.status, error: str(out?.message || out?.name).slice(0, 300) } });
    return json({ error: 'send failed', status: res.status }, 502);
  }
  await setStatus(noteId, 'sent', { sent_at: new Date().toISOString(), payload: { reference, resend_id: out?.id } });
  return json({ sent: true });
});
