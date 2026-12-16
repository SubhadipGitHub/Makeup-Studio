import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSite } from '../lib/site';
import { supabase } from '../lib/supabase';
import type { Promotion } from '../lib/types';
import { Wordmark } from './ui';
import { MobileBarSlot } from './MobileBar';

function useNavItems() {
  const { hasArtists, switches } = useSite();
  const items = [
    { to: '/looks', label: 'Looks' },
    { to: '/packages', label: 'Packages' },
    { to: '/packages/builder', label: 'Package builder' },
    { to: '/portfolio', label: 'Portfolio' },
    { to: '/masterclass', label: 'Masterclass' },
    { to: '/about', label: 'About' },
  ];
  if (hasArtists) items.push({ to: '/artists', label: 'Our artists' });
  if (switches.shop_products) items.push({ to: '/shop', label: 'Shop' });
  items.push({ to: '/book', label: 'Book / Contact' });
  return items;
}

function Header() {
  const [open, setOpen] = useState(false);
  const items = useNavItems();
  const { settings } = useSite();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const desktop = items.filter((i) => i.to !== '/packages/builder');
  return (
    <header className="site-header">
      <div className="wrap bar">
        <Wordmark />
        <nav className="nav" aria-label="Main">
          {desktop.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/packages'}>{i.label}</NavLink>)}
        </nav>
        <button className="menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><span /></button>
      </div>
      {open && (
        <>
          <div className="drawer-backdrop" onClick={() => setOpen(false)} />
          <nav className="drawer" aria-label="Menu">
            <button className="close" aria-label="Close menu" onClick={() => setOpen(false)}>×</button>
            {items.map((i) => <Link key={i.to} to={i.to}>{i.label}</Link>)}
            {settings && <p className="small muted" style={{ marginTop: 24 }}>{settings.contact_strip_title}: {settings.phone_primary}</p>}
          </nav>
        </>
      )}
    </header>
  );
}

function PromoBanner() {
  const [promo, setPromo] = useState<Promotion | null>(null);
  useEffect(() => {
    supabase.from('promotions').select('id,title,body,type,code').eq('type', 'banner').limit(1).then(({ data }) => setPromo((data?.[0] as Promotion) ?? null));
  }, []);
  if (!promo) return null;
  return <div className="promo"><strong>{promo.title}</strong>{promo.body ? ` — ${promo.body}` : ''}</div>;
}

function Footer() {
  const { settings, pages, tel, whatsapp, switches } = useSite();
  const legal = pages.filter((p) => p.show_in_footer);
  const year = new Date().getFullYear();
  if (!settings) return null;
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div>
            <Wordmark />
            {settings.tagline && <p style={{ marginTop: 16, maxWidth: 360 }}>{settings.tagline}</p>}
            {settings.location_text && <p className="small">{settings.location_text}</p>}
            {settings.service_area && <p className="small">Service area: {settings.service_area}</p>}
          </div>
          <div>
            <h4>Explore</h4>
            <ul>
              <li><Link to="/looks">Looks</Link></li>
              <li><Link to="/services">Services</Link></li>
              <li><Link to="/packages">Packages</Link></li>
              <li><Link to="/portfolio">Portfolio</Link></li>
              <li><Link to="/behind-the-scenes">Behind the scenes</Link></li>
              <li><Link to="/masterclass">Masterclass</Link></li>
            </ul>
          </div>
          <div>
            <h4>{settings.contact_strip_title}</h4>
            <ul>
              {settings.phone_primary && <li><a href={tel}>{settings.phone_primary}</a></li>}
              {settings.show_phone_secondary && settings.phone_secondary && <li><a href={`tel:${settings.phone_secondary.replace(/\D/g, '')}`}>{settings.phone_secondary}</a></li>}
              {whatsapp() && <li><a href={whatsapp()} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>}
              {settings.email && <li><a href={`mailto:${settings.email}`}>{settings.email}</a></li>}
              <li><Link to="/book">Send an enquiry</Link></li>
              {switches.online_booking_confirmation && <li><Link to="/track">Track your enquiry</Link></li>}
            </ul>
          </div>
          <div>
            <h4>Follow</h4>
            <ul>
              {settings.instagram_handle && <li><a href={`https://www.instagram.com/${settings.instagram_handle}/`} target="_blank" rel="noopener noreferrer">Instagram</a></li>}
              {settings.threads_handle && <li><a href={`https://www.threads.net/@${settings.threads_handle}`} target="_blank" rel="noopener noreferrer">Threads</a></li>}
              {settings.facebook_url && <li><a href={settings.facebook_url} target="_blank" rel="noopener noreferrer">Facebook</a></li>}
              {settings.youtube_url && <li><a href={settings.youtube_url} target="_blank" rel="noopener noreferrer">YouTube</a></li>}
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {year} {settings.business_name}</span>
          <span className="row" style={{ gap: 18 }}>
            {legal.map((p) => <Link key={p.slug} to={`/info/${p.slug}`}>{p.title}</Link>)}
            <Link to="/admin">Studio login</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}

export default function Layout() {
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <PromoBanner />
      <Header />
      <main id="main"><Outlet /></main>
      <Footer />
      <MobileBarSlot />
    </>
  );
}
