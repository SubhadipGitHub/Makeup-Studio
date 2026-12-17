// notify-enquiry: emails about a new website enquiry.
//   1. The studio team: full details, with WhatsApp and admin links.
//   2. The customer, if they gave an email and the studio has confirmations on: an
//      acknowledgement with their reference.
//
// Called by the `trg_queue_enquiry_email` trigger (migration 0008) with {"enquiry_id": "<uuid>"}.
// Deployed with verify_jwt off: the request carries only an enquiry id, and each email is sent
// at most once per enquiry (claimed on `notifications_email_once`; only a failed or unconfigured
// attempt may be retried), so a repeated or forged call can't send anything that wasn't going to
// be sent anyway.
//
// The customer's address comes from an anonymous form, so the confirmation must not be usable to
// send someone else's words in the studio's name: it repeats only the reference, validated dates,
// a fixed visit type, short plain look names and a cleaned first name — never the message, venue
// or package text — and an address gets at most MAX_CONFIRMATIONS_PER_DAY.
//
// Secrets: RESEND_API_KEY (Resend key with sending access). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const STAFF_TEMPLATE = 'new_enquiry_staff';
const CUSTOMER_TEMPLATE = 'enquiry_received_customer';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CONFIRMATIONS_PER_DAY = 3;
const VISIT_TYPES = ['Studio', 'Home visit', 'Venue', 'Not sure yet'];

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = Record<string, unknown>;
type Line = [label: string, value: string, href?: string];
type Result = Record<string, unknown>;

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

/** First name with letters, spaces, dots, apostrophes and hyphens only; '' if nothing usable. */
function firstName(name: string) {
  const clean = name.normalize('NFC').replace(/[^\p{L}\p{M} .'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const first = clean.split(' ')[0] ?? '';
  if (!first || first.length > 30) return '';
  // Tame ALL-CAPS names; otherwise keep the customer's own spelling (O'Brien, McKenzie).
  const rest = first === first.toLocaleUpperCase('en') ? first.slice(1).toLocaleLowerCase('en') : first.slice(1);
  return first.charAt(0).toLocaleUpperCase('en') + rest;
}

/** Look names are short and plain; anything that could carry a link or a sentence is dropped. */
const plainLook = (v: string) => /^[\p{L}\p{M} /&'-]{1,40}$/u.test(v);

const isEmail = (v: string) => v.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(v);

// ---------------------------------------------------------------------------

/** Claims the one email `template` may send for this enquiry. Returns the notification id, or null if already handled. */
async function claim(enquiryId: string, template: string, recipient: string, reference: string): Promise<string | null> {
  const { data, error } = await db
    .from('notifications')
    .insert({ recipient, channel: 'email', template, enquiry_id: enquiryId, status: 'sending', payload: { reference } })
    .select('id')
    .single();
  if (!error) return data.id as string;
  if (error.code !== '23505') throw new Error(`claim failed: ${error.message}`);
  // Already claimed. Only an earlier attempt that failed or wasn't configured may try again.
  const { data: retry } = await db
    .from('notifications')
    .update({ status: 'sending', recipient })
    .eq('enquiry_id', enquiryId).eq('channel', 'email').eq('template', template)
    .in('status', ['failed', 'not_connected'])
    .select('id')
    .maybeSingle();
  return (retry?.id as string | undefined) ?? null;
}

async function setStatus(id: string, status: string, extra: Row) {
  await db.from('notifications').update({ status, ...extra }).eq('id', id);
}

async function sendEmail(apiKey: string, idempotencyKey: string, body: Row) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, id: str(out?.id), error: str(out?.message || out?.name).slice(0, 300) };
}

/** Claims, checks configuration, sends and records one email. */
async function deliver(opts: {
  enquiryId: string; template: string; recipient: string; reference: string;
  missing: string[]; apiKey: string; build: () => Row; extraPayload?: Row;
}): Promise<Result> {
  const noteId = await claim(opts.enquiryId, opts.template, opts.recipient, opts.reference);
  if (!noteId) return { skipped: 'already handled' };
  const base = { reference: opts.reference, ...(opts.extraPayload ?? {}) };
  if (opts.missing.length) {
    await setStatus(noteId, 'not_connected', { payload: { ...base, missing: opts.missing } });
    return { skipped: 'not configured', missing: opts.missing };
  }
  const r = await sendEmail(opts.apiKey, `${opts.template}-${opts.enquiryId}`, opts.build());
  if (!r.ok) {
    await setStatus(noteId, 'failed', { payload: { ...base, http: r.status, error: r.error } });
    return { error: 'send failed', status: r.status };
  }
  await setStatus(noteId, 'sent', { sent_at: new Date().toISOString(), payload: { ...base, resend_id: r.id } });
  return { sent: true };
}

// ---------------------------------------------------------------------------

const BTN = 'display:inline-block;margin:0 8px 8px 0;padding:10px 16px;color:#fff;border-radius:6px;font:600 14px Arial,sans-serif;text-decoration:none';
const CELL = 'padding:6px 12px 6px 0;vertical-align:top;font:14px/1.5 Arial,sans-serif;';

function table(lines: Line[]) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${lines
    .map(([k, v, href]) => `<tr><td style="${CELL}color:#6b625c;white-space:nowrap">${esc(k)}</td><td style="${CELL}">${href ? `<a href="${esc(href)}" style="color:#8a2432">${esc(v)}</a>` : esc(v)}</td></tr>`)
    .join('')}</table>`;
}

function page(business: string, inner: string) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f3ef;color:#1f1a17">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font:12px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a6d3b">${esc(business)}</p>
${inner}
</div></body></html>`;
}

const textOf = (parts: string[]) => parts.filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();

// ---------------------------------------------------------------------------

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

  const [{ data: s }, { data: to }, { data: sw }] = await Promise.all([
    db.from('studio_settings')
      .select('business_name, owner_display_name, site_url, notification_sender, country_dial_code, whatsapp_number, phone_primary, email, send_enquiry_confirmation')
      .eq('id', 1).single(),
    db.rpc('enquiry_email_recipients'),
    db.from('feature_switches').select('enabled').eq('key', 'online_booking_confirmation').maybeSingle(),
  ]);

  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const sender = str(s?.notification_sender);
  const business = str(s?.business_name) || 'Studio';
  const from = `"${business.replace(/["\\\r\n]/g, '')}" <${sender}>`;
  const dial = str(s?.country_dial_code);
  const siteUrl = str(s?.site_url).replace(/\/+$/, '');
  const reference = str(e.reference);
  const configMissing = [!apiKey && 'RESEND_API_KEY', !sender && 'notification_sender'].filter(Boolean) as string[];

  const c = (e.customer ?? {}) as Row;
  const name = str(c.name) || 'A customer';
  const phone = str(c.phone);
  const custWa = waDigits(str(c.whatsapp_same === false ? c.whatsapp : c.phone) || phone, dial);
  const custEmail = str(c.email).toLowerCase();
  const dateIsos = ((e.event_dates as string[] | null) ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const dates = dateIsos.map(fmtDate);

  // --- 1. Studio team -------------------------------------------------------
  const staffJob = async (): Promise<Result> => {
    const recipients = ((to as string[] | null) ?? []).filter(Boolean);
    const looks = ((e.looks as string[] | null) ?? []).join(', ');
    const pkg = e.package_summary as { template?: string | null; lines?: { group: string; value: string }[]; estimate?: string | null } | null;
    const adminUrl = siteUrl ? `${siteUrl}/admin/enquiries/${enquiryId}` : '';
    const lines: Line[] = ([
      ['Reference', reference],
      ['Name', name],
      ['Phone', phone, phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined],
      ['WhatsApp', custWa ? `+${custWa}` : '', custWa ? `https://wa.me/${custWa}` : undefined],
      ['Email', custEmail, custEmail ? `mailto:${custEmail}` : undefined],
      ['Prefers', [str(c.preferred_contact), str(c.preferred_language)].filter(Boolean).join(' · ')],
      ['Enquiry', TYPE_LABEL[str(e.type)] ?? str(e.type)],
      ['Event date', dates.join(', ') + (e.date_flexible ? ' (flexible)' : '')],
      ['Looks', looks],
      ['Where', [str(e.visit_type), str(e.venue), str(e.area)].filter(Boolean).join(' · ')],
      ['People', str(e.people_count)],
      ['Ready by', str(e.preferred_time)],
    ] as Line[]).filter((l) => l[1]);
    const pkgLines = pkg?.lines?.length
      ? [pkg.template ? `Package: ${pkg.template}` : '', ...pkg.lines.map((l) => `${l.group}: ${l.value}`), pkg.estimate ? `Estimate: ${pkg.estimate}` : ''].filter(Boolean)
      : [];
    const message = str(e.message);

    return deliver({
      enquiryId, template: STAFF_TEMPLATE, recipient: 'studio team', reference, apiKey,
      missing: [...configMissing, ...(recipients.length ? [] : ['recipients'])],
      extraPayload: { recipients: recipients.length },
      build: () => ({
        from,
        to: recipients,
        subject: `New enquiry ${reference} — ${name}${dates[0] ? `, ${dates[0]}` : ''}`,
        ...(custEmail ? { reply_to: custEmail } : {}),
        html: page(business, `<h1 style="margin:0 0 16px;font:600 20px/1.3 Arial,sans-serif">New enquiry from ${esc(name)}</h1>
${table(lines)}
${pkgLines.length ? `<h2 style="margin:20px 0 6px;font:600 15px Arial,sans-serif">Package</h2><p style="margin:0;font:14px/1.6 Arial,sans-serif">${pkgLines.map(esc).join('<br>')}</p>` : ''}
${message ? `<h2 style="margin:20px 0 6px;font:600 15px Arial,sans-serif">Message</h2><p style="margin:0;font:14px/1.6 Arial,sans-serif;white-space:pre-wrap">${esc(message)}</p>` : ''}
<p style="margin:24px 0 0">${custWa ? `<a href="https://wa.me/${custWa}" style="${BTN};background:#1f6f43">Reply on WhatsApp</a>` : ''}${adminUrl ? `<a href="${esc(adminUrl)}" style="${BTN};background:#8a2432">Open in admin</a>` : ''}</p>
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b625c">Sent because you're on the ${esc(business)} team. Turn these emails off under Admin → Team &amp; access.</p>`),
        text: textOf([
          `New enquiry from ${name}`, '',
          ...lines.map(([k, v]) => `${k}: ${v}`),
          ...(pkgLines.length ? ['', ...pkgLines] : []),
          ...(message ? ['', 'Message:', message] : []),
          '',
          custWa ? `Reply on WhatsApp: https://wa.me/${custWa}` : '',
          adminUrl ? `Open in admin: ${adminUrl}` : '',
        ]),
      }),
    });
  };

  // --- 2. Customer confirmation ---------------------------------------------
  const customerJob = async (): Promise<Result> => {
    if (s?.send_enquiry_confirmation === false) return { skipped: 'turned off' };
    if (!custEmail || !isEmail(custEmail)) return { skipped: 'no email' };

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count } = await db
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('channel', 'email').eq('template', CUSTOMER_TEMPLATE).eq('recipient', custEmail).eq('status', 'sent')
      .gte('created_at', since);
    if ((count ?? 0) >= MAX_CONFIRMATIONS_PER_DAY) {
      const noteId = await claim(enquiryId, CUSTOMER_TEMPLATE, custEmail, reference);
      if (noteId) await setStatus(noteId, 'skipped', { payload: { reference, reason: 'daily limit for this address' } });
      return { skipped: 'daily limit' };
    }

    const owner = str(s?.owner_display_name);
    const first = firstName(str(c.name));
    const looks = ((e.looks as string[] | null) ?? []).map(str).filter(plainLook).slice(0, 6);
    const visit = VISIT_TYPES.includes(str(e.visit_type)) && str(e.visit_type) !== 'Not sure yet' ? str(e.visit_type) : '';
    const pref = ({ WhatsApp: ' on WhatsApp', Call: ' by phone', Email: ' by email' } as Record<string, string>)[str(c.preferred_contact)] ?? '';
    const studioWa = waDigits(str(s?.whatsapp_number), dial);
    const studioWaLink = studioWa ? `https://wa.me/${studioWa}?text=${encodeURIComponent(`Hi, about my enquiry ${reference}`)}` : '';
    const studioPhone = str(s?.phone_primary);
    const studioTel = studioPhone ? waDigits(studioPhone, dial) : '';
    const replyTo = str(s?.email);
    const trackUrl = sw?.enabled && siteUrl ? `${siteUrl}/track?ref=${encodeURIComponent(reference)}` : '';
    const site = siteUrl.replace(/^https?:\/\//, '');

    const lines: Line[] = ([
      ['Reference', reference],
      ['Date', dates.join(', ') + (dates.length && e.date_flexible ? ' (flexible)' : '')],
      ['Looks', looks.join(', ')],
      ['Where', visit],
    ] as Line[]).filter((l) => l[1]);

    const greeting = first ? `Thank you, ${first}.` : 'Thank you.';
    const nextStep = `${owner || 'We'} will be in touch soon${pref} to talk through the details.`;
    const intl = (digits: string) => {
      const cc = dial.replace(/\D/g, '');
      return cc && digits.startsWith(cc) ? `+${cc} ${digits.slice(cc.length)}` : `+${digits}`;
    };
    const contactLine = studioWa && studioWa === studioTel
      ? `WhatsApp or phone, ${intl(studioWa)}`
      : [studioWa ? `WhatsApp, ${intl(studioWa)}` : '', studioTel ? `phone, ${intl(studioTel)}` : ''].filter(Boolean).join(' or ');
    const footer = [
      `You're receiving this because this address was given on an enquiry${site ? ` at ${site}` : ''}. If that wasn't you, you can ignore this email.`,
      replyTo ? '' : `Replies to this email aren't read${studioWa ? '; please message us on WhatsApp instead' : ''}.`,
    ].filter(Boolean).join(' ');

    return deliver({
      enquiryId, template: CUSTOMER_TEMPLATE, recipient: custEmail, reference, apiKey,
      missing: configMissing,
      build: () => ({
        from,
        to: [custEmail],
        subject: `We've received your enquiry (${reference})`,
        ...(replyTo ? { reply_to: replyTo } : {}),
        html: page(business, `<h1 style="margin:0 0 12px;font:600 20px/1.3 Arial,sans-serif">${esc(greeting)} We've received your enquiry.</h1>
<p style="margin:0 0 16px;font:14px/1.6 Arial,sans-serif">${esc(nextStep)}</p>
${table(lines)}
<p style="margin:16px 0 0;font:14px/1.6 Arial,sans-serif">Please keep your reference handy if you get in touch about this enquiry.${contactLine ? ` You can reach us on ${esc(contactLine)}.` : ''}</p>
<p style="margin:20px 0 0">${studioWaLink ? `<a href="${esc(studioWaLink)}" style="${BTN};background:#1f6f43">Message us on WhatsApp</a>` : ''}${trackUrl ? `<a href="${esc(trackUrl)}" style="${BTN};background:#8a2432">Check your enquiry</a>` : ''}</p>
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b625c">${esc(footer)}</p>`),
        text: textOf([
          `${greeting} We've received your enquiry.`, '',
          nextStep, '',
          ...lines.map(([k, v]) => `${k}: ${v}`), '',
          `Please keep your reference handy if you get in touch about this enquiry.${contactLine ? ` You can reach us on ${contactLine}.` : ''}`,
          studioWaLink ? `WhatsApp: ${studioWaLink}` : '',
          trackUrl ? `Check your enquiry: ${trackUrl}` : '',
          '', footer,
        ]),
      }),
    });
  };

  const settle = async (job: () => Promise<Result>): Promise<Result> => {
    try { return await job(); } catch (err) { return { error: String(err).slice(0, 200) }; }
  };
  const [staff, customer] = await Promise.all([settle(staffJob), settle(customerJob)]);
  const failed = [staff, customer].some((r) => 'error' in r);
  return json({ staff, customer }, failed ? 502 : 200);
});
