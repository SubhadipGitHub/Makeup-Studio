// notify-digest: one morning email per team member with what needs doing.
//
// Called daily by the `ops-digest` pg_cron job (migration 0014) through queue_ops_digest(). For each
// active team member who has "Daily summary" on, it lists their open tasks due today or tomorrow
// (and unassigned ones, for people who manage tasks), payments due in the next three days or
// overdue (if they can see payments) and supplies still to buy for the next three days (if they
// can see procurement). People with nothing to do get no email.
//
// Deployed with verify_jwt off: the request carries nothing, each person gets at most one email
// per day (claimed on `notifications_dedupe_once`; only a failed or unconfigured attempt may be
// retried), so a forged or repeated call can't send anything that wasn't going to be sent anyway.
// Bookings are named by reference only: no client names or contact details leave the database.
//
// Secrets: RESEND_API_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = Record<string, unknown>;
interface Task { title: string; due: string | null; booking_id: string | null; enquiry_id: string | null; ref: string | null; unassigned: boolean }
interface Payment { label: string; amount: number; due: string | null; booking_id: string; ref: string }
interface Supply { item: string; qty: number; status: string; needed_by: string | null; booking_id: string; ref: string }
interface Digest { staff_id: string; email: string; name: string; date: string; tasks: Task[]; payments: Payment[]; supplies: Supply[] }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const str = (v: unknown) => (v == null ? '' : String(v).trim());

const fmtDate = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

const fmtMoney = (n: unknown) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);

const isEmail = (v: string) => v.length <= 254 && /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(v);

/** "Overdue since …", "Today", "Tomorrow" or the date. */
function when(d: string | null, today: string) {
  if (!d) return '';
  if (d < today) return `Overdue (${fmtDate(d)})`;
  if (d === today) return 'Today';
  const t = new Date(`${today}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1);
  return d === t.toISOString().slice(0, 10) ? 'Tomorrow' : fmtDate(d);
}

const CELL = 'padding:6px 12px 6px 0;vertical-align:top;font:14px/1.5 Arial,sans-serif;border-top:1px solid #eee;';
const H2 = 'margin:20px 0 6px;font:600 15px Arial,sans-serif';

function section(title: string, rows: [string, string, string][], siteUrl: string, linkOf: (i: number) => string) {
  if (!rows.length) return { html: '', text: '' };
  const html = `<h2 style="${H2}">${esc(title)}</h2><table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%">${rows
    .map(([a, b, c], i) => {
      const href = siteUrl && linkOf(i) ? `${siteUrl}${linkOf(i)}` : '';
      const main = href ? `<a href="${esc(href)}" style="color:#8a2432;text-decoration:none">${esc(a)}</a>` : esc(a);
      const late = c.startsWith('Overdue') ? 'color:#a3261b;font-weight:600;' : 'color:#6b625c;';
      return `<tr><td style="${CELL}">${main}<br><span style="font-size:12px;color:#6b625c">${esc(b)}</span></td><td style="${CELL}${late}white-space:nowrap;text-align:right">${esc(c)}</td></tr>`;
    })
    .join('')}</table>`;
  const text = [title.toUpperCase(), ...rows.map(([a, b, c]) => `- ${a}${b ? ` (${b})` : ''}: ${c}`), ''].join('\n');
  return { html, text };
}

async function setStatus(id: string, status: string, extra: Row) {
  await db.from('notifications').update({ status, ...extra }).eq('id', id);
}

async function sendOne(d: Digest, s: Row, apiKey: string) {
  const email = str(d.email).toLowerCase();
  if (!isEmail(email)) return 'bad email';
  const key = `ops_digest:${d.staff_id}:${d.date}`;
  const counts = { tasks: d.tasks.length, payments: d.payments.length, supplies: d.supplies.length };

  let noteId: string | null = null;
  const { data: claim, error: claimErr } = await db
    .from('notifications')
    .insert({ recipient: email, channel: 'email', template: 'ops_digest', dedupe_key: key, status: 'sending', payload: counts })
    .select('id').single();
  if (!claimErr) noteId = claim.id as string;
  else if (claimErr.code === '23505') {
    const { data: retry } = await db.from('notifications').update({ status: 'sending' })
      .eq('dedupe_key', key).in('status', ['failed', 'not_connected']).select('id').maybeSingle();
    noteId = (retry?.id as string | undefined) ?? null;
    if (!noteId) return 'already sent';
  } else return 'claim failed';

  const sender = str(s.notification_sender);
  const missing = [!apiKey && 'RESEND_API_KEY', !sender && 'notification_sender'].filter(Boolean);
  if (missing.length) {
    await setStatus(noteId, 'not_connected', { payload: { ...counts, missing } });
    return 'not configured';
  }

  const business = str(s.business_name) || 'Studio';
  const siteUrl = str(s.site_url).replace(/\/+$/, '');
  const today = d.date;
  const overdue = d.tasks.filter((t) => t.due && t.due < today).length + d.payments.filter((p) => p.due && p.due < today).length;

  const tasks = section('Tasks', d.tasks.map((t) => [t.title, [t.ref, t.unassigned ? 'not assigned yet' : ''].filter(Boolean).join(' · '), when(t.due, today)]), siteUrl,
    (i) => (d.tasks[i].booking_id ? `/admin/bookings/${d.tasks[i].booking_id}` : d.tasks[i].enquiry_id ? `/admin/enquiries/${d.tasks[i].enquiry_id}` : '/admin/tasks'));
  const payments = section('Payments due', d.payments.map((p) => [`${fmtMoney(p.amount)} · ${p.label}`, p.ref, when(p.due, today)]), siteUrl,
    (i) => `/admin/bookings/${d.payments[i].booking_id}`);
  const supplies = section('Supplies to buy', d.supplies.map((c) => [`${c.item}${Number(c.qty) !== 1 ? ` × ${Number(c.qty)}` : ''}`, `${c.ref}${c.status === 'ordered' ? ' · ordered' : ''}`, when(c.needed_by, today)]), siteUrl,
    (i) => `/admin/bookings/${d.supplies[i].booking_id}`);

  const parts = [counts.tasks && `${counts.tasks} task${counts.tasks > 1 ? 's' : ''}`, counts.payments && `${counts.payments} payment${counts.payments > 1 ? 's' : ''}`,
    counts.supplies && `${counts.supplies} item${counts.supplies > 1 ? 's' : ''} to buy`].filter(Boolean).join(', ');
  const subject = `${overdue ? `${overdue} overdue · ` : ''}Today at ${business}: ${parts}`;
  const first = str(d.name).split(/\s+/)[0] ?? '';
  const greeting = first ? `Good morning, ${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()}.` : 'Good morning.';
  const footer = 'You get this summary on days when something is due. Turn it off under Team & access in the studio admin.';

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f3ef;color:#1f1a17">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font:12px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a6d3b">${esc(business)} · ${esc(fmtDate(today))}</p>
<h1 style="margin:0 0 12px;font:600 20px/1.3 Arial,sans-serif">${esc(greeting)}</h1>
<p style="margin:0;font:14px/1.6 Arial,sans-serif">Here is what needs doing: ${esc(parts)}.</p>
${tasks.html}${payments.html}${supplies.html}
${siteUrl ? `<p style="margin:20px 0 0"><a href="${esc(`${siteUrl}/admin/tasks`)}" style="display:inline-block;padding:10px 16px;color:#fff;background:#8a2432;border-radius:6px;font:600 14px Arial,sans-serif;text-decoration:none">Open my tasks</a></p>` : ''}
<p style="margin:16px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b625c">${esc(footer)}</p>
</div></body></html>`;
  const text = [greeting, `Here is what needs doing: ${parts}.`, '', tasks.text, payments.text, supplies.text,
    siteUrl ? `Open my tasks: ${siteUrl}/admin/tasks` : '', '', footer].join('\n').replace(/\n{3,}/g, '\n\n').trim();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from: `"${business.replace(/["\\\r\n]/g, '')}" <${sender}>`, to: [email], subject, html, text }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    await setStatus(noteId, 'failed', { payload: { ...counts, http: res.status, error: str(out?.message || out?.name).slice(0, 300) } });
    return 'failed';
  }
  await setStatus(noteId, 'sent', { sent_at: new Date().toISOString(), payload: { ...counts, resend_id: out?.id } });
  return 'sent';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const [{ data: digests, error }, { data: s }] = await Promise.all([
    db.rpc('ops_digest'),
    db.from('studio_settings').select('business_name, site_url, notification_sender').limit(1).maybeSingle(),
  ]);
  if (error) return json({ error: 'lookup failed' }, 500);
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const results: Record<string, number> = {};
  for (const d of (digests as Digest[] | null) ?? []) {
    const r = await sendOne(d, (s ?? {}) as Row, apiKey);
    results[r] = (results[r] ?? 0) + 1;
  }
  return json({ people: (digests as unknown[] | null)?.length ?? 0, results });
});
