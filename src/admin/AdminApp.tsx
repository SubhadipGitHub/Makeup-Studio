import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { AuthProvider, useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { ROLE_LABEL } from '../lib/types';
import Crud from './Crud';
import * as R from './resources';
import { EnquiryDetail, EnquiryList } from './Enquiries';
import { BookingDetail, BookingList } from './Bookings';
import Calendar from './Calendar';
import { CustomerDetail, CustomerList } from './Customers';
import { Branding, Switches } from './Settings';
import Users from './Users';
import Audit from './Audit';
import Dashboard from './Dashboard';

interface NavItem { to: string; label: string; area: string; min?: number; off?: boolean }
interface NavGroup { title: string; items: NavItem[] }

function useNav(): NavGroup[] {
  const { can } = useAuth();
  const { switches } = useSite();
  const groups: NavGroup[] = [
    { title: 'Overview', items: [{ to: '/admin', label: 'Dashboard', area: 'dashboard', min: 1 }] },
    { title: 'Clients', items: [
      { to: '/admin/enquiries', label: 'Enquiries', area: 'enquiries', min: 1 },
      { to: '/admin/bookings', label: 'Bookings', area: 'bookings', min: 1 },
      { to: '/admin/calendar', label: 'Calendar', area: 'availability', min: 1 },
      { to: '/admin/customers', label: 'Clients', area: 'customers', min: 2 },
    ] },
    { title: 'Catalogue', items: [
      { to: '/admin/services', label: 'Services', area: 'services' },
      { to: '/admin/add-ons', label: 'Add-ons', area: 'services' },
      { to: '/admin/templates', label: 'Package templates', area: 'packages' },
      { to: '/admin/option-groups', label: 'Builder groups', area: 'packages' },
      { to: '/admin/options', label: 'Builder options', area: 'packages' },
      { to: '/admin/promotions', label: 'Promotions', area: 'promotions' },
    ] },
    { title: 'Content', items: [
      { to: '/admin/looks', label: 'Look categories', area: 'content' },
      { to: '/admin/portfolio', label: 'Portfolio', area: 'content' },
      { to: '/admin/pages', label: 'Pages', area: 'content' },
      { to: '/admin/faqs', label: 'FAQs', area: 'content' },
      { to: '/admin/reviews', label: 'Reviews', area: 'reviews' },
      { to: '/admin/artists', label: 'Artists', area: 'artists', min: 3 },
    ] },
    { title: 'Shop', items: [
      { to: '/admin/products', label: 'Products', area: 'products', off: !switches.shop_products },
      { to: '/admin/variants', label: 'Variants', area: 'products', off: !switches.shop_products },
      { to: '/admin/orders', label: 'Orders', area: 'orders', off: !switches.shop_products },
    ] },
    { title: 'Studio', items: [
      { to: '/admin/settings', label: 'Branding & settings', area: 'settings' },
      { to: '/admin/switches', label: 'Feature switches', area: 'switches' },
      { to: '/admin/users', label: 'Team & access', area: 'users', min: 3 },
      { to: '/admin/audit', label: 'Audit history', area: 'audit' },
    ] },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => can(i.area, i.min ?? 2)) })).filter((g) => g.items.length);
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const nav = useNav();
  return (
    <nav>
      {nav.map((g) => (
        <div key={g.title}>
          <div className="grp">{g.title}</div>
          {g.items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/admin'} onClick={onNavigate}>
              {i.label}{i.off && <span className="off">Off</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

function AdminWordmark() {
  const { settings } = useSite();
  return (
    <Link to="/admin" className="wordmark" style={{ textDecoration: 'none' }}>
      <span className="wm1">{settings?.wordmark_primary ?? 'Studio'}</span>
      <span className="wm2"> Admin</span>
    </Link>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { staff, signOut, can } = useAuth();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMore(false); }, [loc.pathname]);
  const who = (
    <div className="small" style={{ marginTop: 24, color: '#a89a93' }}>
      {staff?.name || staff?.email}<br />{staff?.roles.map((r) => ROLE_LABEL[r]).join(', ')}
      <div className="row" style={{ marginTop: 8 }}>
        <Link to="/" style={{ color: '#d9cfc9', padding: 0 }}>View site</Link>
        <button className="link" style={{ color: '#d9cfc9' }} onClick={() => void signOut()}>Sign out</button>
      </div>
    </div>
  );
  return (
    <div className="admin">
      <aside className="a-side"><AdminWordmark /><NavLinks />{who}</aside>
      <div>
        <div className="a-topbar"><AdminWordmark /><span className="spacer" /><button className="link" style={{ color: '#fff' }} onClick={() => setMore(true)}>Menu</button></div>
        <main className="a-main" id="main">{children}</main>
      </div>
      <nav className="a-bottom" aria-label="Quick">
        <NavLink to="/admin" end>Home</NavLink>
        {can('enquiries', 1) ? <NavLink to="/admin/enquiries">Enquiries</NavLink> : <span />}
        {can('availability', 1) ? <NavLink to="/admin/calendar">Calendar</NavLink> : <span />}
        <button onClick={() => setMore(true)}>More</button>
      </nav>
      {more && (
        <div className="a-more" role="dialog" aria-label="Menu">
          <div className="row"><AdminWordmark /><span className="spacer" /><button className="x" style={{ color: '#fff' }} onClick={() => setMore(false)} aria-label="Close">×</button></div>
          <div className="a-side" style={{ display: 'block', position: 'static', height: 'auto', padding: 0 }}><NavLinks onNavigate={() => setMore(false)} />{who}</div>
        </div>
      )}
    </div>
  );
}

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

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null); setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        void supabase.rpc('log_action', { p_action: 'login', p_entity: 'staff' });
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
    <div className="admin" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', padding: 20, gridTemplateColumns: '1fr' }}>
      <form onSubmit={submit} className="a-panel a-form" style={{ width: 'min(100%, 400px)' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="wordmark" style={{ justifyContent: 'center' }}><span className="wm1">{settings?.wordmark_primary ?? 'Studio'}</span> <span className="wm2">{settings?.wordmark_secondary}</span></div>
          <p className="small muted">Studio admin</p>
        </div>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
        {mode === 'signup' && <div className="field"><label>Your name</label><input className="input" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>}
        <div className="field"><label>Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
        {(mode === 'signin' || mode === 'signup') && (
          <div className="field"><label>Password</label><input className="input" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></div>
        )}
        <button className="btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send link'}</button>
        <div className="row small" style={{ justifyContent: 'center' }}>
          {mode !== 'signin' && <button type="button" className="link" onClick={() => setMode('signin')}>Sign in with password</button>}
          {mode !== 'magic' && <button type="button" className="link" onClick={() => setMode('magic')}>Email me a link</button>}
          {mode !== 'reset' && <button type="button" className="link" onClick={() => setMode('reset')}>Forgot password</button>}
          {mode !== 'signup' && <button type="button" className="link" onClick={() => setMode('signup')}>New team member</button>}
        </div>
        <Link to="/" className="small center muted">← Back to the website</Link>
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
      {msg ? <div className="success">{msg} <Link to="/admin">Continue</Link></div> : (
        <>
          <div className="field"><label>New password</label><input className="input" type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></div>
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
  return (
    <div className="admin" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', padding: 20, gridTemplateColumns: '1fr' }}>
      <div className="a-panel a-form" style={{ width: 'min(100%, 440px)' }}>
        <h3>Signed in as {staff?.email}</h3>
        {err && <div className="error">{err}</div>}
        {staff && !staff.active ? <p>Your access has been turned off. Ask the studio owner if this is a mistake.</p>
          : bootstrap ? (
            <>
              <p>No administrator has been set up yet. As the first person here you can become the Super Administrator.</p>
              <button className="btn" onClick={claim}>Become administrator</button>
            </>
          ) : <p>Your account has been created but has no access yet. Ask the studio owner to give you a role under Team & access.</p>}
        <button className="btn ghost small" onClick={() => void signOut()}>Sign out</button>
      </div>
    </div>
  );
}

function Gate({ area, min = 2, children }: { area: string; min?: number; children: ReactNode }) {
  const { can } = useAuth();
  return can(area, min) ? <>{children}</> : <div className="empty">You don't have access to this area.</div>;
}

function AdminRoutes() {
  const { ready, session, staff, perms } = useAuth();
  const loc = useLocation();
  useEffect(() => { document.title = 'Admin'; const m = document.querySelector("meta[name='robots']"); if (!m) { const r = document.createElement('meta'); r.name = 'robots'; r.content = 'noindex'; document.head.appendChild(r); } }, []);
  if (!ready) return <div className="loading" style={{ minHeight: '100vh' }}>Loading…</div>;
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
