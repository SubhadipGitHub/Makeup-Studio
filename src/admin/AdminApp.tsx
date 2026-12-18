import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { UserIdentity } from '@supabase/supabase-js';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { supabase, errorText, authProviders } from '../lib/supabase';
import { AuthProvider, useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { ROLE_LABEL } from '../lib/types';
import { Dot, Empty, Help, Icon } from '../components/ui';
import Crud, { Modal } from './Crud';
import * as R from './resources';
import { EnquiryDetail, EnquiryList } from './Enquiries';
import { BookingDetail, BookingList } from './Bookings';
import Calendar from './Calendar';
import { InvoiceDetail, InvoiceList } from './Invoices';
import { TaskList } from './Tasks';
import { PaymentsPage } from './Payments';
import { ProcurementPage } from './Procurement';
import { CustomerDetail, CustomerList } from './Customers';
import { Branding, Switches } from './Settings';
import Users from './Users';
import Audit from './Audit';
import Dashboard from './Dashboard';

interface NavItem { to: string; label: string; area: string; icon: string; min?: number; off?: boolean; badge?: number }
interface NavGroup { title: string; items: NavItem[] }

/** Open tasks of mine due today or earlier, for the nav badge. Refreshes as you move around. */
function useMyDueCount() {
  const { staff, can } = useAuth();
  const { pathname } = useLocation();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!staff || !can('tasks', 1)) return;
    const t = new Date();
    const today = new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    void supabase.from('tasks').select('id, booking:bookings(status,closed_at)').eq('status', 'open').eq('assignee', staff.id).lte('due_date', today).limit(200)
      .then(({ data }) => setCount(((data as unknown as { booking: { status: string; closed_at: string | null } | null }[]) ?? [])
        .filter((r) => !r.booking || (r.booking.status !== 'cancelled' && !r.booking.closed_at)).length));
  }, [staff, can, pathname]);
  return count;
}

function useNav(): NavGroup[] {
  const { can } = useAuth();
  const { switches } = useSite();
  const due = useMyDueCount();
  const groups: NavGroup[] = [
    { title: 'Overview', items: [{ to: '/admin', label: 'Dashboard', area: 'dashboard', icon: 'home', min: 1 }] },
    { title: 'Clients', items: [
      { to: '/admin/enquiries', label: 'Enquiries', area: 'enquiries', icon: 'inbox', min: 1 },
      { to: '/admin/bookings', label: 'Bookings', area: 'bookings', icon: 'bookmark', min: 1 },
      { to: '/admin/calendar', label: 'Calendar', area: 'availability', icon: 'calendar', min: 1 },
      { to: '/admin/customers', label: 'Clients', area: 'customers', icon: 'users', min: 2 },
      { to: '/admin/invoices', label: 'Invoices', area: 'invoices', icon: 'receipt', min: 2 },
    ] },
    { title: 'Operations', items: [
      { to: '/admin/tasks', label: 'Tasks', area: 'tasks', icon: 'tasks', min: 1, badge: due },
      { to: '/admin/payments', label: 'Payments', area: 'payments', icon: 'wallet', min: 2 },
      { to: '/admin/procurement', label: 'Shopping list', area: 'procurement', icon: 'cart', min: 2 },
      { to: '/admin/supplies', label: 'Supplies catalogue', area: 'procurement', icon: 'box', min: 2 },
      { to: '/admin/task-templates', label: 'Standard tasks', area: 'tasks', icon: 'layers', min: 3 },
    ] },
    { title: 'Catalogue', items: [
      { to: '/admin/services', label: 'Services', area: 'services', icon: 'sparkle' },
      { to: '/admin/add-ons', label: 'Add-ons', area: 'services', icon: 'plus' },
      { to: '/admin/templates', label: 'Package templates', area: 'packages', icon: 'layers' },
      { to: '/admin/option-groups', label: 'Builder groups', area: 'packages', icon: 'grid' },
      { to: '/admin/options', label: 'Builder options', area: 'packages', icon: 'sliders' },
      { to: '/admin/promotions', label: 'Promotions', area: 'promotions', icon: 'percent' },
    ] },
    { title: 'Content', items: [
      { to: '/admin/looks', label: 'Look categories', area: 'content', icon: 'tag' },
      { to: '/admin/portfolio', label: 'Portfolio', area: 'content', icon: 'image' },
      { to: '/admin/pages', label: 'Pages', area: 'content', icon: 'file' },
      { to: '/admin/faqs', label: 'FAQs', area: 'content', icon: 'help' },
      { to: '/admin/reviews', label: 'Reviews', area: 'reviews', icon: 'star' },
      { to: '/admin/artists', label: 'Artists', area: 'artists', icon: 'brush', min: 3 },
    ] },
    { title: 'Shop', items: [
      { to: '/admin/products', label: 'Products', area: 'products', icon: 'bag', off: !switches.shop_products },
      { to: '/admin/variants', label: 'Variants', area: 'products', icon: 'box', off: !switches.shop_products },
      { to: '/admin/orders', label: 'Orders', area: 'orders', icon: 'receipt', off: !switches.shop_products },
    ] },
    { title: 'Studio', items: [
      { to: '/admin/settings', label: 'Branding & settings', area: 'settings', icon: 'palette' },
      { to: '/admin/switches', label: 'Feature switches', area: 'switches', icon: 'toggle' },
      { to: '/admin/users', label: 'Team & access', area: 'users', icon: 'shield', min: 3 },
      { to: '/admin/audit', label: 'Audit history', area: 'audit', icon: 'clock' },
    ] },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => can(i.area, i.min ?? 2)) })).filter((g) => g.items.length);
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const nav = useNav();
  return (
    <nav className="a-nav" aria-label="Admin">
      {nav.map((g) => (
        <div key={g.title} className="a-nav-group">
          <div className="grp">{g.title}</div>
          {g.items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/admin'} onClick={onNavigate}>
              <Icon name={i.icon} size={17} /><span className="a-nav-label">{i.label}</span>
              {i.off && <span className="off" title="Switched off on the public site">Off</span>}
              {Boolean(i.badge) && <span className="a-nav-badge" aria-label={`${i.badge} due`}>{i.badge}</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** A row of vanity bulbs that light in sequence: the studio signature, carried into the admin. */
export function Bulbs({ n = 7 }: { n?: number }) {
  return <div className="a-bulbs" aria-hidden="true">{Array.from({ length: n }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>;
}

function AdminWordmark() {
  const { settings } = useSite();
  return (
    <Link to="/admin" className="wordmark" style={{ textDecoration: 'none' }}>
      <span className="wm1">{settings?.wordmark_primary ?? 'Studio'}</span>
      <span className="wm2">Studio admin</span>
    </Link>
  );
}

const initials = (s?: string | null) => (s ?? '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

const PROVIDER_LABEL: Record<string, string> = { email: 'Email and password', google: 'Google' };

/** Your account: the ways you can sign in, linking Google, and your password. */
function AccountModal({ onClose }: { onClose: () => void }) {
  const google = useGoogleEnabled();
  const [ids, setIds] = useState<UserIdentity[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data, error } = await supabase.auth.getUserIdentities();
    if (error) setErr(errorText(error)); else setIds(data.identities);
  };
  useEffect(() => { void load(); }, []);

  const hasGoogle = Boolean(ids?.some((i) => i.provider === 'google'));
  const hasPassword = Boolean(ids?.some((i) => i.provider === 'email'));

  const linkGoogle = async () => {
    setErr(null); setBusy(true);
    const { error } = await supabase.auth.linkIdentity({ provider: 'google', options: { redirectTo: `${window.location.origin}/admin` } });
    if (error) {
      setErr(/manual linking/i.test(error.message) ? 'Linking accounts isn\'t switched on yet. Ask the studio owner to turn on "Allow manual linking" in Supabase.' : errorText(error));
      setBusy(false);
    }
  };
  const unlink = async (identity: UserIdentity) => {
    if (!window.confirm(`Stop signing in with ${PROVIDER_LABEL[identity.provider] ?? identity.provider}?`)) return;
    setErr(null); setBusy(true);
    const { error } = await supabase.auth.unlinkIdentity(identity);
    setBusy(false);
    if (error) setErr(errorText(error)); else { setMsg('Removed.'); await load(); }
  };
  const savePassword = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null); setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setErr(errorText(error)); else { setPw(''); setMsg(hasPassword ? 'Password changed.' : 'Password set. You can now also sign in with your email and password.'); await load(); }
  };

  return (
    <Modal title="Your account" onClose={onClose}>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success"><Icon name="check" size={18} />{msg}</div>}
      <h3 style={{ margin: "4px 0 10px" }}>Ways to sign in</h3>
      {!ids ? <p className="muted">Loading…</p> : (
        <ul className="a-signins">
          {ids.map((i) => (
            <li key={i.identity_id}>
              <span>{i.provider === 'google' ? <GoogleMark /> : <Icon name="inbox" size={18} />}</span>
              <div><strong>{PROVIDER_LABEL[i.provider] ?? i.provider}</strong><small>{String(i.identity_data?.email ?? '')}</small></div>
              {ids.length > 1 && <button type="button" className="btn ghost small" disabled={busy} onClick={() => void unlink(i)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {google && ids && !hasGoogle && (
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn-google" disabled={busy} onClick={() => void linkGoogle()}><GoogleMark /> Link Google</button>
          <Help>Google asks you to choose an account, then brings you back here. After that you can sign in with either.</Help>
        </div>
      )}
      <form onSubmit={savePassword} className="a-form" style={{ marginTop: 18 }}>
        <div className="field">
          <div className="label-row"><label htmlFor="acc-pw">{hasPassword ? 'New password' : 'Set a password'}</label><Help>At least 8 characters.</Help></div>
          <input id="acc-pw" className="input" type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </div>
        <button className="btn small" disabled={busy}>{hasPassword ? 'Change password' : 'Set password'}</button>
      </form>
    </Modal>
  );
}

function UserCard() {
  const { staff, signOut } = useAuth();
  const [account, setAccount] = useState(false);
  return (
    <div className="a-user">
      <span className="a-avatar" aria-hidden="true">{initials(staff?.name || staff?.email)}</span>
      <div className="a-user-text">
        <strong>{staff?.name || staff?.email}</strong>
        <span>{staff?.roles.map((r) => ROLE_LABEL[r]).join(', ')}</span>
      </div>
      <div className="a-user-actions">
        <button className="a-icon-btn" title="Your account" aria-label="Your account" onClick={() => setAccount(true)}><Icon name="shield" size={16} /></button>
        <Link to="/" className="a-icon-btn" title="View site" aria-label="View site"><Icon name="external" size={16} /></Link>
        <button className="a-icon-btn" title="Sign out" aria-label="Sign out" onClick={() => void signOut()}><Icon name="logout" size={16} /></button>
      </div>
      {account && createPortal(<AccountModal onClose={() => setAccount(false)} />, document.body)}
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMore(false); }, [loc.pathname]);
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMore(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [more]);
  return (
    <div className="admin">
      <aside className="a-side"><Bulbs /><AdminWordmark /><NavLinks /><UserCard /></aside>
      <div className="a-body">
        <div className="a-topbar">
          <AdminWordmark /><span className="spacer" />
          <button className="a-icon-btn" onClick={() => setMore(true)} aria-label="Open menu"><Icon name="menu" size={20} /></button>
        </div>
        <main className="a-main" id="main"><div className="a-page" key={loc.pathname}>{children}</div></main>
      </div>
      <nav className="a-bottom" aria-label="Quick">
        <NavLink to="/admin" end><Icon name="home" size={20} /><span>Home</span></NavLink>
        {can('enquiries', 1) ? <NavLink to="/admin/enquiries"><Icon name="inbox" size={20} /><span>Enquiries</span></NavLink> : <span />}
        {can('availability', 1) ? <NavLink to="/admin/calendar"><Icon name="calendar" size={20} /><span>Calendar</span></NavLink> : <span />}
        <button onClick={() => setMore(true)} aria-expanded={more}><Icon name="grid" size={20} /><span>More</span></button>
      </nav>
      {more && (
        <>
          <div className="a-more-back" onClick={() => setMore(false)} />
          <div className="a-more" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="row"><AdminWordmark /><span className="spacer" /><button className="a-icon-btn" onClick={() => setMore(false)} aria-label="Close menu"><Icon name="close" size={20} /></button></div>
            <NavLinks onNavigate={() => setMore(false)} />
            <UserCard />
          </div>
        </>
      )}
    </div>
  );
}

/** Whether Google sign-in is switched on in Supabase Auth; the button only shows when it is. */
function useGoogleEnabled() {
  const [on, setOn] = useState(false);
  useEffect(() => { void authProviders().then((p) => setOn(p.google)); }, []);
  return on;
}

/** Google's "G" mark, as its sign-in branding guidelines ask for. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const MODE_TITLE = { signin: 'Welcome back', signup: 'Join the team', magic: 'Sign in by email', reset: 'Reset your password' } as const;

function Login() {
  const { settings } = useSite();
  const [mode, setMode] = useState<'signin' | 'signup' | 'magic' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const redirect = `${window.location.origin}/admin`;
  const google = useGoogleEnabled();
  const switchMode = (m: typeof mode) => { setMode(m); setErr(null); setMsg(null); };

  // Google sends people back with an error in the address when something goes wrong.
  useEffect(() => {
    const q = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const desc = q.get('error_description');
    if (desc) {
      setErr(/already|exists|registered/i.test(desc)
        ? 'This Google account\'s email is already used by another account. Sign in with your password, then link Google under Your account.'
        : `Google sign-in didn't work: ${desc.replace(/\+/g, ' ')}`);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const withGoogle = async () => {
    setErr(null); setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect } });
    if (error) { setErr(errorText(error)); setBusy(false); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null); setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setMsg('Check your email to confirm your account, then sign in.');
      } else if (mode === 'magic') {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirect } });
        if (error) throw error;
        setMsg('If this email has an account, a sign-in link is on its way.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${redirect}?reset=1` });
        if (error) throw error;
        setMsg('If this email has an account, a reset link is on its way.');
      }
    } catch (ex) { setErr(errorText(ex)); }
    setBusy(false);
  };

  return (
    <div className="a-login">
      <form onSubmit={submit} className="a-login-card a-form">
        <Bulbs n={9} />
        <div className="a-login-head">
          <div className="wordmark"><span className="wm1">{settings?.wordmark_primary ?? 'Studio'}</span><span className="wm2">{settings?.wordmark_secondary}</span></div>
          <h1 key={mode}>{MODE_TITLE[mode]}</h1>
        </div>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success"><Icon name="check" size={18} />{msg}</div>}
        {google && (mode === 'signin' || mode === 'signup') && (
          <>
            <button type="button" className="btn-google" onClick={() => void withGoogle()} disabled={busy}>
              <GoogleMark /> {mode === 'signup' ? 'Join with Google' : 'Continue with Google'}
            </button>
            <div className="a-or" role="separator"><span>or use your email</span></div>
          </>
        )}
        {mode === 'signup' && <div className="field"><label htmlFor="l-name">Your name</label><input id="l-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>}
        <div className="field"><label htmlFor="l-email">Email</label><input id="l-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
        {(mode === 'signin' || mode === 'signup') && (
          <div className="field">
            <div className="label-row"><label htmlFor="l-pw">Password</label>{mode === 'signup' && <Help>At least 8 characters.</Help>}</div>
            <input id="l-pw" className="input" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
          </div>
        )}
        <button className="btn block" disabled={busy}>{busy && <span className="spin" aria-hidden="true" />}{busy ? 'Please wait' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send link'}</button>
        <div className="a-login-links">
          {mode !== 'signin' && <button type="button" className="link" onClick={() => switchMode('signin')}>Sign in with password</button>}
          {mode !== 'magic' && <button type="button" className="link" onClick={() => switchMode('magic')}>Email me a link</button>}
          {mode !== 'reset' && <button type="button" className="link" onClick={() => switchMode('reset')}>Forgot password</button>}
          {mode !== 'signup' && (
            <span className="row" style={{ gap: 2 }}>
              <button type="button" className="link" onClick={() => switchMode('signup')}>New team member</button>
              <Help>Create an account, then ask the studio owner to give you a role under Team &amp; access.</Help>
            </span>
          )}
        </div>
        <Link to="/" className="a-login-back"><Icon name="chevL" size={14} /> Back to the website</Link>
      </form>
    </div>
  );
}

function SetPassword() {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) setErr(errorText(error)); else { setMsg('Password updated.'); window.history.replaceState(null, '', '/admin'); }
  };
  return (
    <form onSubmit={save} className="a-panel a-form" style={{ maxWidth: 420 }}>
      <h3>Set a new password</h3>
      {err && <div className="error">{err}</div>}
      {msg ? <div className="success"><Icon name="check" size={18} />{msg} <Link to="/admin">Continue</Link></div> : (
        <>
          <div className="field"><div className="label-row"><label htmlFor="sp-pw">New password</label><Help>At least 8 characters.</Help></div><input id="sp-pw" className="input" type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></div>
          <button className="btn small">Save</button>
        </>
      )}
    </form>
  );
}

function NoAccess() {
  const { staff, signOut, refresh } = useAuth();
  const [bootstrap, setBootstrap] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { supabase.rpc('admin_bootstrap_needed').then(({ data }) => setBootstrap(Boolean(data))); }, []);
  const claim = async () => {
    setErr(null);
    const { error } = await supabase.rpc('claim_first_admin');
    if (error) setErr(errorText(error)); else await refresh();
  };
  const off = Boolean(staff && !staff.active);
  return (
    <div className="a-login">
      <div className="a-login-card a-form">
        <Bulbs n={9} />
        <div className="a-login-head">
          <span className="a-state"><Dot tone={off ? 'bad' : bootstrap ? 'ok' : 'warn'} pulse={!off} />{off ? 'Access off' : bootstrap ? 'Setup' : 'Waiting for access'}</span>
          <h1>Signed in as {staff?.email}</h1>
        </div>
        {err && <div className="error">{err}</div>}
        {off ? <p>Your access has been turned off. Ask the studio owner if this is a mistake.</p>
          : bootstrap ? (
            <>
              <p>No administrator has been set up yet. As the first person here you can become the Super Administrator.</p>
              <button className="btn block" onClick={claim}>Become administrator</button>
            </>
          ) : <p>Your account has been created but has no access yet. Ask the studio owner to give you a role under Team &amp; access.</p>}
        <button className="btn ghost small" onClick={() => void signOut()}><Icon name="logout" size={16} />Sign out</button>
      </div>
    </div>
  );
}

function Gate({ area, min = 2, children }: { area: string; min?: number; children: ReactNode }) {
  const { can } = useAuth();
  return can(area, min) ? <>{children}</> : <Empty icon="shield">You don't have access to this area.</Empty>;
}

function AdminRoutes() {
  const { ready, session, staff, perms } = useAuth();
  const loc = useLocation();
  useEffect(() => { document.title = 'Admin'; const m = document.querySelector("meta[name='robots']"); if (!m) { const r = document.createElement('meta'); r.name = 'robots'; r.content = 'noindex'; document.head.appendChild(r); } }, []);
  if (!ready) return <div className="a-login" role="status" aria-label="Loading"><Bulbs n={9} /></div>;
  if (!session) return <Login />;
  if (!staff || !staff.active || Object.keys(perms).length === 0) return <NoAccess />;
  const resetting = new URLSearchParams(loc.search).has('reset');
  return (
    <Shell>
      {resetting ? <SetPassword /> : (
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="enquiries" element={<Gate area="enquiries" min={1}><EnquiryList /></Gate>} />
          <Route path="enquiries/:id" element={<Gate area="enquiries" min={1}><EnquiryDetail /></Gate>} />
          <Route path="bookings" element={<Gate area="bookings" min={1}><BookingList /></Gate>} />
          <Route path="bookings/:id" element={<Gate area="bookings" min={1}><BookingDetail /></Gate>} />
          <Route path="calendar" element={<Gate area="availability" min={1}><Calendar /></Gate>} />
          <Route path="customers" element={<Gate area="customers"><CustomerList /></Gate>} />
          <Route path="customers/:id" element={<Gate area="customers"><CustomerDetail /></Gate>} />
          <Route path="invoices" element={<Gate area="invoices"><InvoiceList /></Gate>} />
          <Route path="invoices/:id" element={<Gate area="invoices"><InvoiceDetail /></Gate>} />
          <Route path="tasks" element={<Gate area="tasks" min={1}><TaskList /></Gate>} />
          <Route path="payments" element={<Gate area="payments"><PaymentsPage /></Gate>} />
          <Route path="procurement" element={<Gate area="procurement"><ProcurementPage /></Gate>} />
          <Route path="supplies" element={<Gate area="procurement"><Crud config={R.supplyItems} /></Gate>} />
          <Route path="task-templates" element={<Gate area="tasks" min={3}><Crud config={R.taskTemplates} /></Gate>} />
          <Route path="services" element={<Gate area="services"><Crud config={R.services} /></Gate>} />
          <Route path="add-ons" element={<Gate area="services"><Crud config={R.addOns} /></Gate>} />
          <Route path="templates" element={<Gate area="packages"><Crud config={R.templates} /></Gate>} />
          <Route path="option-groups" element={<Gate area="packages"><Crud config={R.optionGroups} /></Gate>} />
          <Route path="options" element={<Gate area="packages"><Crud config={R.options} /></Gate>} />
          <Route path="promotions" element={<Gate area="promotions"><Crud config={R.promotions} /></Gate>} />
          <Route path="looks" element={<Gate area="content"><Crud config={R.looks} /></Gate>} />
          <Route path="portfolio" element={<Gate area="content"><Crud config={R.portfolio} /></Gate>} />
          <Route path="pages" element={<Gate area="content"><Crud config={R.pages} /></Gate>} />
          <Route path="faqs" element={<Gate area="content"><Crud config={R.faqs} /></Gate>} />
          <Route path="reviews" element={<Gate area="reviews"><Crud config={R.reviews} /></Gate>} />
          <Route path="artists" element={<Gate area="artists" min={3}><Crud config={R.artists} /></Gate>} />
          <Route path="products" element={<Gate area="products"><Crud config={R.products} /></Gate>} />
          <Route path="variants" element={<Gate area="products"><Crud config={R.variants} /></Gate>} />
          <Route path="orders" element={<Gate area="orders"><Crud config={R.orders} /></Gate>} />
          <Route path="settings" element={<Gate area="settings"><Branding /></Gate>} />
          <Route path="switches" element={<Gate area="switches"><Switches /></Gate>} />
          <Route path="users" element={<Gate area="users" min={3}><Users /></Gate>} />
          <Route path="audit" element={<Gate area="audit"><Audit /></Gate>} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      )}
    </Shell>
  );
}

export default function AdminApp() {
  return <AuthProvider><AdminRoutes /></AuthProvider>;
}
