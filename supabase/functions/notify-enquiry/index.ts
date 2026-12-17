// notify-enquiry: emails the studio team when a customer sends an enquiry from the website.
//
// Called by the `trg_queue_enquiry_email` trigger (migration 0008) with {"enquiry_id": "<uuid>"}.
// Deployed with verify_jwt off: the request carries only an enquiry id, and the function sends
// at most one email per enquiry (the claim on `notifications_email_once`; only a failed or
// unconfigured attempt may be retried), so a repeated or forged call can't send anything that
// wasn't going to be sent anyway.
//
// Secrets: RESEND_API_KEY (Resend key with sending access). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const TEMPLATE = 'new_enquiry_staff';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = Record<string, unknown>;
type Line = [label: string, value: string, href?: string];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const str = (v: unknown) => (v == null ? '' : String(v).trim());

const fmtDate = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(t.getTime())
    ? d
    : t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

const TYPE_LABEL: Record<string, string> = {
  booking: 'Booking', package: 'Package', masterclass: 'Masterclass', general: 'General question',
};

function waDigits(phone: string, dial: string) {
  const d = phone.replace(/\D/g, '');
  if (!d) return '';
  if (d.length > 10) return d;
  return `${dial.replace(/\D/g, '') || '91'}${d.replace(/^0+/, '')}`;
}

async function setStatus(id: string, status: string, extra: Row) {
  await db.from('notifications').update({ status, ...extra }).eq('id', id);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let enquiryId = '';
  try {
    enquiryId = str((await req.json())?.enquiry_id);
  } catch { /* handled below */ }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(enquiryId)) {
    return json({ error: 'enquiry_id required' }, 400);
  }

  const { data: e, error: eErr } = await db
    .from('enquiries')
    .select('*, customer:customers(*)')
    .eq('id', enquiryId)
    .maybeSingle();
  if (eErr) return json({ error: 'lookup failed' }, 500);
  if (!e) return json({ error: 'not found' }, 404);
  if (Date.now() - new Date(e.created_at).getTime() > MAX_AGE_MS) return json({ skipped: 'too old' });

  // Claim the one email this enquiry may send. A unique violation means it was already handled.
  const { data: claim, error: claimErr } = await db
    .from('notifications')
    .insert({ recipient: 'studio team', channel: 'email', template: TEMPLATE, enquiry_id: enquiryId, status: 'sending', payload: { reference: e.reference } })
    .select('id')
    .single();
  let noteId = claim?.id as string | undefined;
  if (claimErr) {
    if (claimErr.code !== '23505') return json({ error: 'claim failed' }, 500);
    // Already claimed. Only an earlier attempt that failed or wasn't configured may try again.
    const { data: retry } = await db
      .from('notifications')
      .update({ status: 'sending' })
      .eq('enquiry_id', enquiryId).eq('channel', 'email').eq('template', TEMPLATE)
      .in('status', ['failed', 'not_connected'])
      .select('id')
      .maybeSingle();
    if (!retry) return json({ skipped: 'already handled' });
    noteId = retry.id as string;
  }
  if (!noteId) return json({ error: 'claim failed' }, 500);

  const [{ data: s }, { data: to }] = await Promise.all([
    db.from('studio_settings').select('business_name, site_url, notification_sender, country_dial_code').eq('id', 1).single(),
    db.rpc('enquiry_email_recipients'),
  ]);
  const recipients = ((to as string[] | null) ?? []).filter(Boolean);
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const sender = str(s?.notification_sender);
  const missing = [!apiKey && 'RESEND_API_KEY', !sender && 'notification_sender', !recipients.length && 'recipients'].filter(Boolean);
  if (missing.length) {
    await setStatus(noteId, 'not_connected', { payload: { reference: e.reference, missing } });
    return json({ skipped: 'not configured', missing });
  }

  const c = (e.customer ?? {}) as Row;
  const business = str(s?.business_name) || 'Studio';
  const name = str(c.name) || 'A customer';
  const phone = str(c.phone);
  const wa = waDigits(str(c.whatsapp_same === false ? c.whatsapp : c.phone) || phone, str(s?.country_dial_code));
  const email = str(c.email);
  const dates = ((e.event_dates as string[] | null) ?? []).map(fmtDate);
  const looks = ((e.looks as string[] | null) ?? []).join(', ');
  const pkg = e.package_summary as { template?: string | null; lines?: { group: string; value: string }[]; estimate?: string | null } | null;
  const siteUrl = str(s?.site_url).replace(/\/+$/, '');
  const adminUrl = siteUrl ? `${siteUrl}/admin/enquiries/${enquiryId}` : '';

  const lines: Line[] = [
    ['Reference', str(e.reference)],
    ['Name', name],
    ['Phone', phone, phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined],
    ['WhatsApp', wa ? `+${wa}` : '', wa ? `https://wa.me/${wa}` : undefined],
    ['Email', email, email ? `mailto:${email}` : undefined],
    ['Prefers', [str(c.preferred_contact), str(c.preferred_language)].filter(Boolean).join(' · ')],
    ['Enquiry', TYPE_LABEL[str(e.type)] ?? str(e.type)],
    ['Event date', dates.join(', ') + (e.date_flexible ? ' (flexible)' : '')],
    ['Looks', looks],
    ['Where', [str(e.visit_type), str(e.venue), str(e.area)].filter(Boolean).join(' · ')],
    ['People', str(e.people_count)],
    ['Ready by', str(e.preferred_time)],
  ].filter((l) => l[1]) as Line[];

  const pkgLines = pkg?.lines?.length
    ? [pkg.template ? `Package: ${pkg.template}` : '', ...pkg.lines.map((l) => `${l.group}: ${l.value}`), pkg.estimate ? `Estimate: ${pkg.estimate}` : ''].filter(Boolean)
    : [];
  const message = str(e.message);

  const subject = `New enquiry ${e.reference} — ${name}${dates[0] ? `, ${dates[0]}` : ''}`;

  const cell = 'padding:6px 12px 6px 0;vertical-align:top;font:14px/1.5 Arial,sans-serif;';
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f3ef;color:#1f1a17">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font:12px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a6d3b">${esc(business)}</p>
<h1 style="margin:0 0 16px;font:600 20px/1.3 Arial,sans-serif">New enquiry from ${esc(name)}</h1>
<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${lines
    .map(([k, v, href]) => `<tr><td style="${cell}color:#6b625c;white-space:nowrap">${esc(k)}</td><td style="${cell}">${href ? `<a href="${esc(href)}" style="color:#8a2432">${esc(v)}</a>` : esc(v)}</td></tr>`)
    .join('')}</table>
${pkgLines.length ? `<h2 style="margin:20px 0 6px;font:600 15px Arial,sans-serif">Package</h2><p style="margin:0;font:14px/1.6 Arial,sans-serif">${pkgLines.map(esc).join('<br>')}</p>` : ''}
${message ? `<h2 style="margin:20px 0 6px;font:600 15px Arial,sans-serif">Message</h2><p style="margin:0;font:14px/1.6 Arial,sans-serif;white-space:pre-wrap">${esc(message)}</p>` : ''}
<p style="margin:24px 0 0">${wa ? `<a href="https://wa.me/${wa}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;background:#1f6f43;color:#fff;border-radius:6px;font:600 14px Arial,sans-serif;text-decoration:none">Reply on WhatsApp</a>` : ''}${adminUrl ? `<a href="${esc(adminUrl)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;background:#8a2432;color:#fff;border-radius:6px;font:600 14px Arial,sans-serif;text-decoration:none">Open in admin</a>` : ''}</p>
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b625c">Sent because you're on the ${esc(business)} team. Turn these emails off under Admin → Team &amp; access.</p>
</div></body></html>`;

  const text = [
    `New enquiry from ${name}`,
    '',
    ...lines.map(([k, v]) => `${k}: ${v}`),
    ...(pkgLines.length ? ['', ...pkgLines] : []),
    ...(message ? ['', 'Message:', message] : []),
    '',
    wa ? `Reply on WhatsApp: https://wa.me/${wa}` : '',
    adminUrl ? `Open in admin: ${adminUrl}` : '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `enquiry-${enquiryId}`,
    },
    body: JSON.stringify({
      from: `"${business.replace(/["\\\r\n]/g, '')}" <${sender}>`,
      to: recipients,
      subject,
      html,
      text,
      ...(email ? { reply_to: email } : {}),
    }),
  });
  const out = await res.json().catch(() => ({}));

  if (!res.ok) {
    await setStatus(noteId, 'failed', { payload: { reference: e.reference, http: res.status, error: str(out?.message || out?.name).slice(0, 300) } });
    return json({ error: 'send failed', status: res.status }, 502);
  }
  await setStatus(noteId, 'sent', { sent_at: new Date().toISOString(), payload: { reference: e.reference, resend_id: out?.id, recipients: recipients.length } });
  return json({ sent: true });
});
