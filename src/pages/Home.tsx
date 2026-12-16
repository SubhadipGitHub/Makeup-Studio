import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase } from '../lib/supabase';
import { priceLabel } from '../lib/format';
import type { PortfolioItem, Review } from '../lib/types';
import { ContactButtons, Local, Photo } from '../components/ui';
import EnquiryForm from '../components/EnquiryForm';

/** Italicise the last clause of the tagline for the editorial headline. */
function Headline({ text }: { text: string }) {
  const idx = text.lastIndexOf(',');
  if (idx < 0) return <>{text}</>;
  return <>{text.slice(0, idx + 1)} <em>{text.slice(idx + 1).trim()}</em></>;
}

export default function Home() {
  const { settings, looks, catalog, hasReviews } = useSite();
  usePageMeta(null);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [bts, setBts] = useState<PortfolioItem[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);

  useEffect(() => {
    supabase.from('portfolio_items').select('*').eq('kind', 'portfolio').order('featured', { ascending: false }).order('sort_order').limit(6)
      .then(({ data }) => setPortfolio((data as PortfolioItem[]) ?? []));
    supabase.from('portfolio_items').select('*').eq('kind', 'behind_the_scenes').order('sort_order').limit(3)
      .then(({ data }) => setBts((data as PortfolioItem[]) ?? []));
    if (hasReviews) supabase.from('reviews').select('id,display_name,rating,text,photo_url,created_at').eq('state', 'approved').eq('permission_to_publish', true).order('created_at', { ascending: false }).limit(3)
      .then(({ data }) => setReviews((data as Review[]) ?? []));
  }, [hasReviews]);

  if (!settings) return null;
  const featured = (catalog?.templates ?? []).filter((t) => t.featured).slice(0, 3);
  const lookImage = (lookId: string) => portfolio.find((p) => p.look_category_id === lookId)?.image_url;

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          {settings.positioning_text && <div className="eyebrow">{settings.positioning_text}</div>}
          <h1>{settings.tagline ? <Headline text={settings.tagline} /> : settings.business_name}</h1>
          <Local text={settings.tagline_local} />
          <hr className="accent-line" />
          <div className="row">
            <Link className="btn light" to="/book">{settings.booking_cta_label}</Link>
            <Link className="btn outline-light" to="/looks">Explore looks</Link>
          </div>
        </div>
        <div className="hero-media">
          {settings.hero_image_url
            ? <img src={settings.hero_image_url} alt={`${settings.business_name} — bridal look`} fetchPriority="high" />
            : <div className="monogram"><span>{settings.wordmark_primary.charAt(0)}</span></div>}
        </div>
      </section>

      <section className="section">
        <div className="wrap split">
          <Photo src={settings.portrait_image_url} alt={`Portrait of ${settings.owner_display_name}`} ratio="ratio-tall" />
          <div>
            <div className="eyebrow">Meet the artist</div>
            <h2>{settings.business_name}</h2>
            {settings.intro_text && <p style={{ fontSize: '1.1rem' }}>{settings.intro_text}</p>}
            <Local text={settings.intro_text_local} />
            <Link className="link-arrow" to="/about">About the artist</Link>
          </div>
        </div>
      </section>

      {looks.length > 0 && (
        <section className="section bg-alt">
          <div className="wrap">
            <div className="row" style={{ alignItems: 'flex-end', marginBottom: 28 }}>
              <div><div className="eyebrow">Looks</div><h2 style={{ margin: 0 }}>Find your look</h2></div>
              <span className="spacer" />
              <Link className="link-arrow" to="/looks">All looks</Link>
            </div>
            <div className="looks-grid">
              {looks.map((l) => (
                <Link key={l.id} to={`/looks/${l.slug}`} className="look-card">
                  {l.hero_image_url || lookImage(l.id)
                    ? <div className="frame"><img src={l.hero_image_url || lookImage(l.id)!} alt={l.name} loading="lazy" /></div>
                    : <div className="monogram dark"><span>{l.name.charAt(0)}</span></div>}
                  <div className="label"><h3>{l.name}</h3><Local text={l.name_local} as="span" /></div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {featured.length > 0 && (
        <section className="section">
          <div className="wrap">
            <div className="eyebrow">Packages</div>
            <h2>Made around your wedding</h2>
            <div className="grid three" style={{ marginTop: 28 }}>
              {featured.map((t) => (
                <article key={t.id} className="card feature">
                  <h3>{t.name}</h3>
                  <Local text={t.name_local} />
                  {t.description && <p className="muted">{t.description}</p>}
                  <p className="price">{priceLabel(t.price, Boolean(catalog?.prices_visible), 'From ')}</p>
                  <Link className="link-arrow" to={`/packages/builder?template=${t.slug}`}>Customise this package</Link>
                </article>
              ))}
            </div>
            <div className="row" style={{ marginTop: 28 }}>
              <Link className="btn" to="/packages/builder">Build your package</Link>
              <Link className="btn ghost" to="/packages">All packages</Link>
            </div>
          </div>
        </section>
      )}

      {portfolio.length > 0 && (
        <section className="section bg-soft">
          <div className="wrap">
            <div className="row" style={{ alignItems: 'flex-end', marginBottom: 28 }}>
              <div><div className="eyebrow">Portfolio</div><h2 style={{ margin: 0 }}>Real brides</h2></div>
              <span className="spacer" />
              <Link className="link-arrow" to="/portfolio">View portfolio</Link>
            </div>
            <div className="grid three">
              {portfolio.map((p) => <Photo key={p.id} src={p.image_url} alt={p.alt_text ?? p.caption} />)}
            </div>
          </div>
        </section>
      )}

      {bts.length > 0 && (
        <section className="section">
          <div className="wrap split reverse">
            <div className="grid two">{bts.slice(0, 2).map((p) => <Photo key={p.id} src={p.image_url} alt={p.alt_text ?? p.caption} />)}</div>
            <div>
              <div className="eyebrow">Behind the scenes</div>
              <h2>The getting-ready hours</h2>
              <p className="muted">From the first brushstroke to the last pin of the veil.</p>
              <Link className="link-arrow" to="/behind-the-scenes">See more</Link>
            </div>
          </div>
        </section>
      )}

      <section className="section bg-dark">
        <div className="wrap split">
          <div>
            <div className="eyebrow">Masterclass</div>
            <h2 style={{ color: 'var(--bg)' }}>Learn bridal makeup</h2>
            <p>Training sessions with {settings.owner_display_name}. Dates and details are shared on enquiry.</p>
            <Link className="btn light" to="/masterclass">Masterclass details</Link>
          </div>
          <div />
        </div>
      </section>

      {reviews.length > 0 && (
        <section className="section bg-alt">
          <div className="wrap">
            <div className="eyebrow">Kind words</div>
            <h2>From our brides</h2>
            <div className="grid three" style={{ marginTop: 24 }}>
              {reviews.map((r) => (
                <blockquote key={r.id} className="card" style={{ margin: 0 }}>
                  <p style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', fontStyle: 'italic' }}>“{r.text}”</p>
                  {r.display_name && <footer className="small muted">— {r.display_name}</footer>}
                </blockquote>
              ))}
            </div>
            <Link className="link-arrow" to="/reviews">All reviews</Link>
          </div>
        </section>
      )}

      <section className="section ring" id="contact">
        <div className="wrap split">
          <div>
            <div className="eyebrow">{settings.contact_strip_title}</div>
            {settings.phone_primary && <a className="phone" href={`tel:${settings.phone_primary.replace(/\D/g, '')}`}>{settings.phone_primary}</a>}
            <p style={{ marginTop: 12 }}>Call or WhatsApp any time, or send your date and details and {settings.owner_display_name} will reach out.</p>
            <ContactButtons light message="Hi! I would like to enquire about a booking." />
          </div>
          <div className="card" style={{ color: 'var(--text)' }}>
            <h3>Send an enquiry</h3>
            <EnquiryForm />
          </div>
        </div>
      </section>
    </>
  );
}
