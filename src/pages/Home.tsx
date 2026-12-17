import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase } from '../lib/supabase';
import { priceLabel } from '../lib/format';
import type { PortfolioItem, Review } from '../lib/types';
import { ContactButtons, DateCheck, Icon, Local, LookCard, Photo, PriceTag } from '../components/ui';
import { PackageCard } from './Catalog';

/** Split the tagline into words so they can rise in one after another; the last clause is set in italic. */
function Headline({ text }: { text: string }) {
  const idx = text.lastIndexOf(',');
  const head = idx < 0 ? text : text.slice(0, idx + 1);
  const tail = idx < 0 ? '' : text.slice(idx + 1).trim();
  let n = 0;
  const words = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => {
    const i = n++;
    return <Fragment key={i}><span className="w" style={{ '--i': i } as CSSProperties}>{w}</span>{' '}</Fragment>;
  });
  return <>{words(head)}{tail && <em>{words(tail)}</em>}</>;
}

/**
 * The vanity mirror: an arched glass framed by bulbs that switch on in sequence.
 * Bulb positions follow the arch: a half-circle on top, then straight down both sides.
 */
const ARC = 9;
const SIDE = 4;
const BULBS = (() => {
  const pts: { x: number; y: number }[] = [];
  const W = 100, H = 135, inset = 3.2, r = 50 - inset;
  for (let i = 0; i < ARC; i++) {
    const a = Math.PI - (i / (ARC - 1)) * Math.PI;
    pts.push({ x: 50 + r * Math.cos(a), y: 50 - r * Math.sin(a) });
  }
  const side = (x: number) => Array.from({ length: SIDE }, (_, i) => ({ x, y: 50 + ((i + 1) * (H - 50 - 8)) / SIDE }));
  const left = side(inset).reverse();
  const right = side(W - inset);
  return [...left, ...pts, ...right].map((p) => ({ left: `${p.x}%`, top: `${(p.y / H) * 100}%` }));
})();

function Mirror({ image, alt, initial }: { image?: string | null; alt: string; initial: string }) {
  return (
    <div className="mirror" aria-hidden={image ? undefined : true}>
      <div className="mirror-frame">
        <div className="mirror-glass">
          {image ? <img src={image} alt={alt} fetchPriority="high" /> : <span className="mirror-mono">{initial}</span>}
          <span className="mirror-sheen" />
        </div>
      </div>
      {BULBS.map((b, i) => <span key={i} className="bulb" style={{ ...b, '--i': i } as CSSProperties} />)}
    </div>
  );
}

export default function Home() {
  const { settings, looks, catalog, hasReviews } = useSite();
  usePageMeta(null);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);

  useEffect(() => {
    supabase.from('portfolio_items').select('*').eq('kind', 'portfolio').order('featured', { ascending: false }).order('sort_order').limit(6)
      .then(({ data }) => setPortfolio((data as PortfolioItem[]) ?? []));
    if (hasReviews) supabase.from('reviews').select('id,display_name,rating,text,photo_url,created_at').eq('state', 'approved').eq('permission_to_publish', true).order('created_at', { ascending: false }).limit(3)
      .then(({ data }) => setReviews((data as Review[]) ?? []));
  }, [hasReviews]);

  if (!settings) return null;
  const featured = (catalog?.templates ?? []).filter((t) => t.featured).slice(0, 3);
  const lookImage = (lookId: string) => portfolio.find((p) => p.look_category_id === lookId)?.image_url;
  const pricesOn = Boolean(catalog?.prices_visible);

  return (
    <>
      <section className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="wrap hero-grid">
          <div className="hero-text">
            {settings.positioning_text && <div className="eyebrow">{settings.positioning_text}</div>}
            <h1 className="headline">{settings.tagline ? <Headline text={settings.tagline} /> : settings.business_name}</h1>
            <Local text={settings.tagline_local} />
            <div className="row hero-cta">
              <Link className="btn light" to="/book">{settings.booking_cta_label}</Link>
              <Link className="btn outline-light" to="/looks">Explore looks</Link>
            </div>
            <DateCheck />
          </div>
          <Mirror image={settings.hero_image_url} alt={`${settings.business_name}: bridal look`} initial={settings.wordmark_primary.charAt(0)} />
        </div>
      </section>

      {looks.length > 0 && (
        <section className="section">
          <div className="wrap">
            <div className="section-head reveal">
              <div><div className="eyebrow">Looks</div><h2>Find your look</h2></div>
              <Link className="link-arrow" to="/looks">All looks <Icon name="arrow" /></Link>
            </div>
            <div className="looks-row">
              {looks.map((l, i) => (
                <LookCard key={l.id} index={i} to={`/looks/${l.slug}`} name={l.name} nameLocal={l.name_local} image={l.hero_image_url || lookImage(l.id)} />
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section bg-alt">
        <div className="wrap artist reveal">
          <Photo src={settings.portrait_image_url} alt={`Portrait of ${settings.owner_display_name}`} ratio="ratio-tall" className="arch" />
          <div>
            <div className="eyebrow">Meet the artist</div>
            <h2>{settings.owner_display_name}</h2>
            {settings.intro_text && <p className="lede">{settings.intro_text}</p>}
            <Local text={settings.intro_text_local} />
            <Link className="link-arrow" to="/about">About {settings.owner_display_name} <Icon name="arrow" /></Link>
          </div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="section">
          <div className="wrap">
            <div className="section-head reveal">
              <div><div className="eyebrow">Packages</div><h2>Made around your wedding</h2></div>
              <Link className="link-arrow" to="/packages">All packages <Icon name="arrow" /></Link>
            </div>
            <div className="grid three">
              {featured.map((t, i) => <PackageCard key={t.id} t={t} index={i} />)}
            </div>
            <div className="row reveal" style={{ marginTop: 28 }}>
              <Link className="btn" to="/packages/builder"><Icon name="sparkle" /> Build your package</Link>
              {!pricesOn && <PriceTag text={priceLabel(null, false)} />}
            </div>
          </div>
        </section>
      )}

      {portfolio.length > 0 && (
        <section className="section bg-soft">
          <div className="wrap">
            <div className="section-head reveal">
              <div><div className="eyebrow">Portfolio</div><h2>Real brides</h2></div>
              <Link className="link-arrow" to="/portfolio">View portfolio <Icon name="arrow" /></Link>
            </div>
            <div className="grid three">
              {portfolio.map((p, i) => <div key={p.id} className="reveal" style={{ '--d': i } as CSSProperties}><Photo src={p.image_url} alt={p.alt_text ?? p.caption} className="rounded" /></div>)}
            </div>
          </div>
        </section>
      )}

      {reviews.length > 0 && (
        <section className="section bg-alt">
          <div className="wrap">
            <div className="section-head reveal">
              <div><div className="eyebrow">Kind words</div><h2>From our brides</h2></div>
              <Link className="link-arrow" to="/reviews">All reviews <Icon name="arrow" /></Link>
            </div>
            <div className="grid three">
              {reviews.map((r, i) => (
                <blockquote key={r.id} className="quote reveal" style={{ '--d': i } as CSSProperties}>
                  <p>“{r.text}”</p>
                  {r.display_name && <footer>{r.display_name}</footer>}
                </blockquote>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section tight">
        <div className="wrap">
          <Link to="/masterclass" className="band reveal">
            <span className="eyebrow">Masterclass</span>
            <span className="band-title">Learn bridal makeup with {settings.owner_display_name}</span>
            <span className="band-go"><Icon name="arrow" size={22} /></span>
          </Link>
        </div>
      </section>

      <section className="ring" id="contact">
        <div className="hero-glow" aria-hidden="true" />
        <div className="wrap ring-inner reveal">
          <div className="eyebrow">{settings.contact_strip_title}</div>
          {settings.phone_primary && <a className="phone" href={`tel:${settings.phone_primary.replace(/\D/g, '')}`}>{settings.phone_primary}</a>}
          <div className="row" style={{ justifyContent: 'center' }}>
            <ContactButtons light message="Hi! I would like to enquire about a booking." />
            <Link className="btn outline-light" to="/book">Send an enquiry <Icon name="arrow" /></Link>
          </div>
        </div>
      </section>
    </>
  );
}
