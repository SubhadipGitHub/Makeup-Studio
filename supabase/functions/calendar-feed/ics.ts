// Builds the iCalendar (RFC 5545) text for a calendar feed. No Deno or Node APIs, so the unit
// test (tests/unit/ics.test.ts) can run it under Node.

export interface FeedBooking {
  id: string; reference: string; date: string; days: number; day_no: number; status: string;
  updated_at: string | null; looks: string[]; area: string | null; artists: string[];
}
export interface FeedTask { id: string; title: string; date: string; updated_at: string | null; reference: string | null; booking_id: string | null }
export interface Feed { scope: 'mine' | 'studio'; studio: string; site_url: string | null; bookings: FeedBooking[]; tasks: FeedTask[] }

const STATUS: Record<string, string> = {
  approved: 'Approved', confirmed: 'Confirmed', artist_assigned: 'Artist assigned',
  deposit_received: 'Deposit received', completed: 'Completed', rescheduled: 'Rescheduled',
};

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
export const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets without splitting a UTF-8 character (§3.1). */
export function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // continuation lines start with a space
    if (size + n > limit) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const ymd = (d: string) => d.replace(/-/g, '');
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10).replace(/-/g, '');
};
const stamp = (iso: string | null | undefined, fallback: Date) => {
  const t = iso ? new Date(iso) : fallback;
  return (Number.isNaN(t.getTime()) ? fallback : t).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
};
const clean = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

export function buildIcs(feed: Feed, now = new Date()): string {
  const site = feed.site_url ? feed.site_url.replace(/\/+$/, '') : null;
  const name = `${clean(feed.studio) || 'Studio'} · ${feed.scope === 'mine' ? 'My bookings' : 'Bookings'}`;
  const dtstamp = stamp(null, now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Studio admin//Calendar feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'X-WR-TIMEZONE:Asia/Kolkata',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  for (const b of feed.bookings) {
    const looks = (b.looks ?? []).map(clean).filter(Boolean);
    const dayNote = b.days > 1 ? ` (day ${b.day_no} of ${b.days})` : '';
    const summary = `${clean(b.reference)}${looks.length ? ` · ${looks.join(', ')}` : ''}${dayNote}`;
    const desc = [
      `Status: ${STATUS[b.status] ?? clean(b.status)}`,
      (b.artists ?? []).length ? `Artists: ${b.artists.map(clean).join(', ')}` : 'Artists: not assigned yet',
      site ? `Open in admin: ${site}/admin/bookings/${b.id}` : '',
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:booking-${b.id}-${ymd(b.date)}@calendar-feed`,
      `DTSTAMP:${dtstamp}`,
      `LAST-MODIFIED:${stamp(b.updated_at, now)}`,
      `DTSTART;VALUE=DATE:${ymd(b.date)}`,
      `DTEND;VALUE=DATE:${nextDay(b.date)}`,
      `SUMMARY:${escapeText(summary)}`,
      `STATUS:${b.status === 'approved' || b.status === 'rescheduled' ? 'TENTATIVE' : 'CONFIRMED'}`,
      ...(b.area ? [`LOCATION:${escapeText(clean(b.area))}`] : []),
      `DESCRIPTION:${escapeText(desc)}`,
      ...(site ? [`URL:${site}/admin/bookings/${b.id}`] : []),
      'END:VEVENT',
    );
  }

  for (const t of feed.tasks) {
    const summary = `To do: ${clean(t.title)}${t.reference ? ` (${clean(t.reference)})` : ''}`;
    const link = site ? (t.booking_id ? `${site}/admin/bookings/${t.booking_id}` : `${site}/admin/tasks`) : null;
    lines.push(
      'BEGIN:VEVENT',
      `UID:task-${t.id}@calendar-feed`,
      `DTSTAMP:${dtstamp}`,
      `LAST-MODIFIED:${stamp(t.updated_at, now)}`,
      `DTSTART;VALUE=DATE:${ymd(t.date)}`,
      `DTEND;VALUE=DATE:${nextDay(t.date)}`,
      `SUMMARY:${escapeText(summary)}`,
      'TRANSP:TRANSPARENT',
      ...(link ? [`DESCRIPTION:${escapeText(`Open in admin: ${link}`)}`, `URL:${link}`] : []),
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
