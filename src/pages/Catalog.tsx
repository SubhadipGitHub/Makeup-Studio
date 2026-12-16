import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase } from '../lib/supabase';
import { PRICE_ON_ENQUIRY, priceLabel } from '../lib/format';
import type { PortfolioItem } from '../lib/types';
import { ContactButtons, FaqList, Loading, Local, PageHead, Photo } from '../components/ui';

function usePortfolio(lookId?: string | null, limit = 12) {
  const [items, setItems] = useState<PortfolioItem[] | null>(null);
  useEffect(() => {
    let q = supabase.from('portfolio_items').select('*').eq('kind', 'portfolio').order('sort_order').limit(limit);
    if (lookId) q = q.eq('look_category_id', lookId);
    q.then(({ data }) => setItems((data as PortfolioItem[]) ?? []));
  }, [lookId, limit]);
  return items;
}

export function Looks() {
  const { looks } = useSite();
  usePageMeta('Looks');
  const items = usePortfolio(null, 60);
  return (
    <>
      <PageHead eyebrow="Looks" title="Find your look" intro="Browse by occasion. Every photo is of a real bride or client." />
      <section className="section">
        <div className="wrap looks-grid">
          {looks.map((l) => {
            const img = l.hero_image_url || items?.find((p) => p.look_category_id === l.id)?.image_url;
            return (
              <Link key={l.id} to={`/looks/${l.slug}`} className="look-card">
                {img ? <div className="frame"><img src={img} alt={l.name} loading="lazy" /></div> : <div className="monogram dark"><span>{l.name.charAt(0)}</span></div>}
                <div className="label"><h3>{l.name}</h3><Local text={l.name_local} as="span" /></div>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}

export function LookDetail() {
  const { slug } = useParams();
  const { looks, loading, catalog } = useSite();
  const look = looks.find((l) => l.slug === slug);
  usePageMeta(look?.name, look?.description);
  const items = usePortfolio(look?.id ?? '00000000-0000-0000-0000-000000000000', 60);
  if (loading) return <Loading />;
  if (!look) return <Navigate to="/looks" replace />;
  const services = (catalog?.services ?? []).filter((s) => s.look_category_id === look.id);
  return (
    <>
      <PageHead eyebrow="Look" title={look.name} local={look.name_local} intro={look.description} crumbs={[{ to: '/looks', label: 'Looks' }]}>
        <div className="row">
          <Link className="btn" to={`/packages/builder?look=${look.slug}`}>Get this look</Link>
          {services[0] && <Link className="btn ghost" to={`/services/${services[0].slug}`}>Service details</Link>}
        </div>
      </PageHead>
      <section className="section">
        <div className="wrap">
          {items === null ? <Loading /> : items.length === 0
            ? <div className="empty">New photos for this look are coming soon. Meanwhile, see more on Instagram or send an enquiry.</div>
            : <div className="masonry">{items.map((p) => (
                <figure key={p.id}>
                  <img src={p.image_url} alt={p.alt_text ?? p.caption ?? look.name} loading="lazy" />
                  {p.caption && <figcaption>{p.caption}</figcaption>}
                </figure>
              ))}</div>}
        </div>
      </section>
    </>
  );
}

export function Services() {
  const { catalog } = useSite();
  usePageMeta('Services');
  const services = catalog?.services ?? [];
  return (
    <>
      <PageHead eyebrow="Services" title="Services" intro="Every booking starts with an enquiry. Prices are shared once we know your dates and needs." />
      <section className="section">
        <div className="wrap grid three">
          {services.map((s) => (
            <article key={s.id} className="card">
              <Photo src={s.images[0]} alt={s.name} ratio="ratio-wide" />
              <h3 style={{ marginTop: 18 }}>{s.name}</h3>
              <Local text={s.name_local} />
              {s.summary && <p className="muted">{s.summary}</p>}
              <p className="price">{priceLabel(s.starting_price, Boolean(catalog?.prices_visible), 'From ')}</p>
              <Link className="link-arrow" to={`/services/${s.slug}`}>Details</Link>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

export function ServiceDetail() {
  const { slug } = useParams();
  const { catalog, loading, looks, settings } = useSite();
  const service = catalog?.services.find((s) => s.slug === slug);
  const [active, setActive] = useState(0);
  usePageMeta(service?.name, service?.summary);
  const look = looks.find((l) => l.id === service?.look_category_id);
  const items = usePortfolio(look?.id ?? '00000000-0000-0000-0000-000000000000', 8);
  if (loading) return <Loading />;
  if (!service) return <Navigate to="/services" replace />;
  const gallery = service.images.length ? service.images : (items ?? []).map((p) => p.image_url);
  const pricesOn = Boolean(catalog?.prices_visible);
  return (
    <>
      <section className="section tight">
        <div className="wrap split">
          <div>
            <Photo src={gallery[active]} alt={service.name} className="gallery-main" ratio="" />
            {gallery.length > 1 && (
              <div className="thumbs">{gallery.map((g, i) => (
                <button key={g} className={i === active ? 'on' : ''} onClick={() => setActive(i)} aria-label={`Photo ${i + 1}`}><img src={g} alt="" /></button>
              ))}</div>
            )}
          </div>
          <div>
            <nav className="breadcrumbs"><Link to="/services">Services</Link></nav>
            <h1>{service.name}</h1>
            <Local text={service.name_local} />
            <dl className="kv" style={{ margin: '18px 0' }}>
              <dt>Price</dt><dd className="red" style={{ fontFamily: 'var(--font-display)', fontSize: '1.3rem', fontStyle: 'italic' }}>{priceLabel(service.starting_price, pricesOn, 'From ')}</dd>
              <dt>Duration</dt><dd>{service.duration_text || 'On enquiry'}</dd>
            </dl>
            {service.description ? <p>{service.description}</p> : service.summary && <p>{service.summary}</p>}
            <div className="row" style={{ margin: '20px 0' }}>
              <Link className="btn" to={`/book?look=${encodeURIComponent(look?.name ?? service.name)}`}>Book this service</Link>
              <Link className="btn ghost" to={`/packages/builder${look ? `?look=${look.slug}` : ''}`}>Build a package</Link>
            </div>
            <ContactButtons message={`Hi ${settings?.owner_display_name ?? ''}! I'm interested in ${service.name}.`} />
          </div>
        </div>
      </section>

      {(service.inclusions.length > 0 || service.add_ons.length > 0) && (
        <section className="section bg-alt">
          <div className="wrap grid two">
            {service.inclusions.length > 0 && (
              <div><h3>What's included</h3><ul className="list-clean">{service.inclusions.map((i) => <li key={i}>{i}</li>)}</ul></div>
            )}
            {service.add_ons.length > 0 && (
              <div><h3>Add-ons</h3><ul className="list-clean">{service.add_ons.map((a) => (
                <li key={a.id}><span style={{ flex: 1 }}>{a.name}</span><span className="muted small">{priceLabel(a.price, pricesOn)}</span></li>
              ))}</ul></div>
            )}
          </div>
        </section>
      )}

      {items && items.length > 0 && (
        <section className="section">
          <div className="wrap">
            <div className="eyebrow">Real brides</div>
            <div className="grid four">{items.slice(0, 4).map((p) => <Photo key={p.id} src={p.image_url} alt={p.alt_text ?? p.caption} />)}</div>
          </div>
        </section>
      )}

      <section className="section">
        <div className="wrap">
          <h2>Questions</h2>
          <FaqList extra={service.faq} />
          <div className="row" style={{ marginTop: 28 }}><Link className="btn" to="/book">{settings?.booking_cta_label ?? 'Book your date'}</Link></div>
        </div>
      </section>
    </>
  );
}

export function Packages() {
  const { catalog } = useSite();
  usePageMeta('Packages');
  const templates = catalog?.templates ?? [];
  const pricesOn = Boolean(catalog?.prices_visible);
  return (
    <>
      <PageHead eyebrow="Packages" title="Packages" intro="Start from a package or build your own. Your final price is confirmed personally.">
        <Link className="btn" to="/packages/builder">Build your package</Link>
      </PageHead>
      <section className="section">
        <div className="wrap grid three">
          {templates.map((t) => (
            <article key={t.id} className="card feature">
              <h3>{t.name}</h3>
              <Local text={t.name_local} />
              {t.description && <p className="muted">{t.description}</p>}
              {t.inclusions.length > 0 && <ul className="list-clean">{t.inclusions.map((i) => <li key={i}>{i}</li>)}</ul>}
              <p className="price">{priceLabel(t.price, pricesOn, 'From ')}</p>
              <Link className="btn ghost small" to={`/packages/builder?template=${t.slug}`}>Customise</Link>
            </article>
          ))}
          <article className="card" style={{ background: 'var(--primary-dark)', color: 'var(--bg)', borderColor: 'var(--primary-dark)' }}>
            <h3 style={{ color: 'var(--bg)' }}>Start from scratch</h3>
            <p>Pick your events, people and styling, then send it to us on WhatsApp.</p>
            <p className="price" style={{ color: 'var(--accent)' }}>{PRICE_ON_ENQUIRY}</p>
            <Link className="btn light small" to="/packages/builder">Open the builder</Link>
          </article>
        </div>
      </section>
    </>
  );
}
