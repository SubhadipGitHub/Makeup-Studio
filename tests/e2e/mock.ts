import type { BrowserContext, Page } from '@playwright/test';
import publicData from './fixtures/public.json' with { type: 'json' };

/** The fake Supabase host the e2e build points at (see .env.e2e). */
export const API = 'https://e2e.supabase.test';
const AUTH_KEY = 'sb-e2e-auth-token';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const day = (n: number) => {
  const t = new Date(); t.setDate(t.getDate() + n);
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const at = (n: number) => `${day(n)}T10:00:00Z`;

const AREAS = ['dashboard', 'enquiries', 'bookings', 'availability', 'customers', 'content', 'reviews', 'settings', 'users',
  'audit', 'deposits', 'invoices', 'artists', 'tasks', 'payments', 'procurement', 'reports'];

const client = { id: 'c1', name: 'Test Client', phone: '9830000012', email: 'client@example.test', whatsapp_same: true };
const booking = {
  id: 'b1', reference: 'MMA-2612-TEST1', enquiry_id: 'e1', status: 'deposit_received', event_date: day(9), location: 'Howrah',
  deposit_status: 'received', deposit_amount: 8000, deposit_received_at: at(-6), quoted_amount: 28000, created_at: at(-12),
  snapshot: { looks: ['Bride', 'Reception look'], people_count: 2 }, customer: client, review_requested_at: null, closed_at: null,
};
const done = {
  id: 'b2', reference: 'MMA-2612-TEST2', status: 'completed', event_date: day(-4), location: 'Salt Lake', deposit_status: 'received',
  deposit_amount: 5000, quoted_amount: 18000, created_at: at(-40), customer: { id: 'c2', name: 'Second Client', phone: '9830000044', whatsapp_same: true },
  review_requested_at: null, closed_at: null,
};
const byId = (id: string) => (id === 'b1' ? booking : done);
const payments = [
  { id: 'p1', booking_id: 'b1', kind: 'advance', label: 'Advance', amount: 8000, status: 'paid', paid_at: at(-6), method: 'upi', reference: 'pay_E2EADVANCE', link_status: 'paid', due_date: day(-6) },
  { id: 'p2', booking_id: 'b1', kind: 'instalment', label: 'Second instalment', amount: 10000, status: 'due', due_date: day(-1), reminded_at: null },
  { id: 'p3', booking_id: 'b1', kind: 'balance', label: 'Balance', amount: 10000, status: 'due', due_date: day(9), link_status: 'created', link_created_at: at(-1), link_expires_at: at(14) },
  { id: 'p4', booking_id: 'b2', kind: 'advance', label: 'Advance', amount: 5000, status: 'paid', paid_at: at(-30), method: 'cash', due_date: day(-30) },
];
const costs = [
  { id: 'k1', booking_id: 'b1', category: 'makeup_products', description: 'HD foundation', qty: 2, unit_cost: 1450, actual_cost: null, status: 'to_buy', needed_by: day(1), vendor: 'New Market' },
  { id: 'k2', booking_id: 'b1', category: 'makeup_products', description: 'False lashes', qty: 4, unit_cost: 250, actual_cost: 900, status: 'bought', needed_by: day(5), vendor: 'Nykaa' },
  { id: 'k3', booking_id: 'b1', category: 'travel', description: 'Cab to venue and back', qty: 1, unit_cost: 1200, actual_cost: null, status: 'to_buy', needed_by: day(9) },
];
const tasks = [
  { id: 't1', booking_id: 'b1', template_id: 'tt1', title: 'Assign an artist', kind: 'general', assignee: 'u1', due_date: day(-10), done_when: 'artist_assigned', status: 'done', done_at: at(-9) },
  { id: 't2', booking_id: 'b1', template_id: 'tt3', title: 'Confirm looks, timings and venue with the client', kind: 'prep', assignee: 'u1', due_date: day(-1), status: 'open' },
  { id: 't3', booking_id: 'b1', template_id: 'tt5', title: 'Pack the kit', kind: 'prep', assignee: 'u2', due_date: day(8), status: 'open' },
  { id: 't4', booking_id: 'b1', title: 'Trial session for reception look', kind: 'prep', assignee: 'u1', due_date: day(0), status: 'open' },
  { id: 't5', booking_id: 'b2', title: 'Ask the client for a review', kind: 'review', assignee: null, due_date: day(-3), done_when: 'review_requested', status: 'open' },
].map((t) => ({ ...t, booking: byId(t.booking_id), enquiry: null }));

const tables: Record<string, unknown[]> = {
  ...(Object.fromEntries(Object.entries(publicData).filter(([, v]) => Array.isArray(v))) as Record<string, unknown[]>),
  studio_settings: [publicData.studio_settings],
  staff: [{ id: 'u1', email: 'owner@example.test', name: 'Studio Owner', roles: ['super_admin'], active: true }],
  role_permissions: AREAS.map((area) => ({ role: 'super_admin', area, level: 'F' })),
  bookings: [booking, done].map((b) => ({ ...b, booking_payments: payments.filter((p) => p.booking_id === b.id) })),
  booking_status_history: [
    { id: 1, booking_id: 'b1', from_status: null, to_status: 'approved', changed_at: at(-12) },
    { id: 2, booking_id: 'b1', from_status: 'approved', to_status: 'confirmed', changed_at: at(-10) },
    { id: 3, booking_id: 'b1', from_status: 'confirmed', to_status: 'deposit_received', changed_at: at(-6) },
  ],
  booking_artists: [{ booking_id: 'b1', artist_id: 'a1', artist: { id: 'a1', name: 'Lead Artist', speciality: 'Bridal' } }],
  artists: [{ id: 'a1', name: 'Lead Artist', active: true, user_id: 'u1' }],
  calendar_feeds: [{ id: 'f1', staff_id: 'u1', scope: 'studio', created_at: at(-5), last_used_at: at(-1), revoked_at: null }],
  booking_payments: payments.map((p) => ({ ...p, booking: byId(p.booking_id) })),
  booking_costs: costs.map((c) => ({ ...c, booking })),
  tasks,
  enquiries: [{ id: 'e1', reference: 'MMA-2612-TEST1', created_at: at(-15), status: 'converted', customer: client, looks: ['Bride'], event_dates: [day(9)], type: 'booking', source: 'form' }],
  enquiry_status_history: [{ id: 1, enquiry_id: 'e1', from_status: null, to_status: 'new', changed_at: at(-15) }],
  supply_items: [{ id: 's1', name: 'HD foundation', category: 'makeup_products', default_cost: 1450, vendor: 'New Market', active: true }],
  refunds: [], invoices: [], reviews: [], task_templates: [], notifications: [],
};

const rpcs: Record<string, unknown> = {
  public_catalog: publicData.public_catalog,
  public_artists: publicData.public_artists,
  staff_directory: [{ id: 'u1', name: 'Studio Owner' }, { id: 'u2', name: 'Assistant' }],
  admin_dashboard: {
    new_enquiries: 1, open_enquiries: 3, upcoming_bookings: 2, awaiting_advance: 0, unassigned: 0, pending_reviews: 0, items_needing_review: 0,
    my_tasks_due: 2, tasks_overdue: 1, to_close: 1, payments_overdue: 1, payments_due_week: 10000, supplies_to_buy: 2, advance_received_month: 8000, quoted_by_month: [],
  },
  close_booking: { closed: false, issues: [{ code: 'balance', amount: 13000 }, { code: 'review' }, { code: 'tasks', count: 1 }] },
  submit_enquiry: { reference: 'MMA-2612-E2ETS', tracking_enabled: false },
  create_calendar_feed: { id: 'f2', token: 'e2e_token_0123456789abcdefghijklmn' },
};

function session() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp, role: 'authenticated', aud: 'authenticated' })}.sig`;
  return {
    access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresh',
    user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'owner@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  };
}

/** Answer every Supabase call from the fixtures; record RPC calls for assertions. */
export async function mockSupabase(ctx: BrowserContext, opts: { signedIn?: boolean; google?: boolean; onlinePayments?: boolean } = {}) {
  const calls: { fn: string; body: unknown }[] = [];
  if (opts.signedIn) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [AUTH_KEY, JSON.stringify(session())]);
  // Images from storage or social sites: answer with a 1×1 pixel so nothing leaves the machine.
  await ctx.route(/\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i, (r) => (r.request().url().startsWith('http://localhost') ? r.continue() : r.fulfill({ body: PIXEL, contentType: 'image/png' })));
  // WhatsApp hand-off (phones open it automatically): answer locally.
  await ctx.route(/https:\/\/(wa\.me|api\.whatsapp\.com)\//, (r) => r.fulfill({ body: 'WhatsApp', contentType: 'text/plain' }));
  await ctx.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/auth/v1/settings') return route.fulfill({ json: { external: { email: true, google: Boolean(opts.google) } } });
    if (url.pathname === '/auth/v1/user') {
      const user = session().user;
      return route.fulfill({ json: { ...user, identities: [
        { identity_id: 'i1', id: user.id, user_id: user.id, provider: 'email', identity_data: { email: user.email }, created_at: user.created_at },
      ] } });
    }
    if (url.pathname === '/functions/v1/payment-link') {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      const body = req.postDataJSON() as { action?: string };
      calls.push({ fn: 'payment-link', body });
      return route.fulfill({ json: body.action === 'cancel' ? { status: 'cancelled' } : { status: 'ok', url: 'https://rzp.io/i/e2eLink', expires_at: at(14) } });
    }
    const m = url.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/);
    if (!m) return route.fulfill({ json: {} });
    const [, isRpc, name] = m;
    if (isRpc) {
      calls.push({ fn: name, body: req.postDataJSON() });
      return route.fulfill({ json: rpcs[name] ?? null });
    }
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '0-0/0' } });
    if (req.method() !== 'GET') return route.fulfill({ json: [] });
    let rows = tables[name] ?? [];
    if (name === 'studio_settings' && opts.onlinePayments) rows = rows.map((r) => ({ ...(r as object), online_payments: true }));
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'or', 'and'].includes(k)) continue;
      if (v.startsWith('eq.')) rows = rows.filter((r) => String((r as Record<string, unknown>)[k]) === v.slice(3));
      else if (v.startsWith('in.(')) { const set = v.slice(4, -1).split(','); rows = rows.filter((r) => set.includes(String((r as Record<string, unknown>)[k]))); }
    }
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return route.fulfill({ json: single ? (rows[0] ?? null) : rows, headers: { 'content-range': `0-${rows.length}/${rows.length}` } });
  });
  return calls;
}

/** Collect uncaught errors and console errors; tests assert the list is empty. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}
