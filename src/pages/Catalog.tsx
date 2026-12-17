import { useEffect, useState, type CSSProperties } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase } from '../lib/supabase';
import { PRICE_ON_ENQUIRY, priceLabel } from '../lib/format';
import type { PackageTemplate, PortfolioItem } from '../lib/types';
import { ContactButtons, Empty, FaqList, Help, Icon, Loading, Local, LookCard, PageHead, Photo, PriceTag, tint } from '../components/ui';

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
      <section className="section tight">
        <div className="wrap looks-grid">
          {looks.map((l, i) => (
            <LookCard key={l.id} index={i} to={`/looks/${l.slug}`} name={l.name} nameLocal={l.name_local}
              image={l.hero_image_url || items?.find((p) => p.look_category_id === l.id)?.image_url} />
          ))}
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
          <Link className="btn" to={`/packages/builder?look=${look.slug}`}><Icon name="sparkle" /> Get this look</Link>
          {services[0] && <Link className="btn ghost" to={`/services/${services[0].slug}`}>Service details</Link>}
        </div>
      </PageHead>
      <section className="section">
        <div className="wrap">
          {items === null ? <Loading /> : items.length === 0
            ? <Empty>New photos for this look are on their way. <Link className="link" to="/book">Send an enquiry</Link> to see more.</Empty>
            : <div className="masonry">{items.map((p, i) => (
                <figure key={p.id} className="reveal" style={{ '--d': i % 6 } as CSSProperties}>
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
      <PageHead eyebrow="Services" title="Services" intro="Every booking starts with an enquiry.">
        {!catalog?.prices_visible && <PriceTag text={priceLabel(null, false)} />}
      </PageHead>
      <section className="section tight">
        <div className="wrap grid three">
          {services.map((s, i) => (
            <div key={s.id} className="reveal" style={{ '--d': i % 3 } as CSSProperties}>
              <Link className="pkg" to={`/services/${s.slug}`}>
                <Photo src={s.images[0]} alt={s.name} ratio="ratio-wide" initial={s.name} className="pkg-photo" />
                <h3 style={{ marginTop: 14 }}>{s.name}</h3>
                <Local text={s.name_local} />
                {s.summary && <p className="muted">{s.summary}</p>}
                <span className="pkg-foot"><span className="price-plain">{priceLabel(s.starting_price, Boolean(catalog?.prices_visible), 'From ')}</span><span className="pkg-go">Details <Icon name="arrow" /></span></span>
              </Link>
            </div>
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
              <dt>Price</dt><dd><PriceTag text={priceLabel(service.starting_price, pricesOn, 'From ')} /></dd>
              <dt>Duration</dt><dd className="row" style={{ gap: 2 }}>{service.duration_text || 'On enquiry'}{!service.duration_text && <Help label="About duration">Timing is planned with you before the day.</Help>}</dd>
            </dl>
            {service.description ? <p>{service.description}</p> : service.summary && <p>{service.summary}</p>}
            <div className="row" style={{ margin: '20px 0' }}>
              <Link className="btn" to={`/book?look=${encodeURIComponent(look?.slug ?? '')}`}>Book this service <Icon name="arrow" /></Link>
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
            <div className="grid four">{items.slice(0, 4).map((p) => <Photo key={p.id} src={p.image_url} alt={p.alt_text ?? p.caption} className="rounded" />)}</div>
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
      <PageHead eyebrow="Packages" title="Packages" intro="Start from a package or build your own.">
        <Link className="btn" to="/packages/builder"><Icon name="sparkle" /> Build your package</Link>
        {!pricesOn && <PriceTag text={PRICE_ON_ENQUIRY} />}
      </PageHead>
      <section className="section tight">
        <div className="wrap grid three">
          {templates.map((t, i) => <PackageCard key={t.id} t={t} index={i} showInclusions />)}
          <div className="reveal" style={{ '--d': templates.length % 3 } as CSSProperties}>
            <Link className="pkg dark" to="/packages/builder">
              <h3>Start from scratch</h3>
              <p className="muted">Pick your events, people and styling, then send it to us on WhatsApp.</p>
              <span className="pkg-foot"><span className="price-plain">{PRICE_ON_ENQUIRY}</span><span className="pkg-go">Open the builder <Icon name="arrow" /></span></span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

/** A package as a card: its events as colour-coded tags, the price (or "Price on enquiry") and a link into the builder. */
export function PackageCard({ t, index, showInclusions }: { t: PackageTemplate; index: number; showInclusions?: boolean }) {
  const { catalog } = useSite();
  const pricesOn = Boolean(catalog?.prices_visible);
  const eventOpts = catalog?.groups.find((g) => g.key === 'events')?.options ?? [];
  const evKeys = Array.isArray(t.default_selections?.events) ? (t.default_selections.events as string[]) : [];
  return (
    <div className="reveal" style={{ '--d': index % 3 } as CSSProperties}>
      <Link className="pkg" to={`/packages/builder?template=${t.slug}`}>
        <h3>{t.name}</h3>
        <Local text={t.name_local} />
        {evKeys.length > 0 && (
          <span className="tags">{evKeys.map((k) => {
            const idx = eventOpts.findIndex((o) => o.key === k);
            return <span key={k} className="tag"><span className="swatch" style={tint(Math.max(0, idx))} />{eventOpts[idx]?.name ?? k}</span>;
          })}</span>
        )}
        {t.description && <p className="muted">{t.description}</p>}
        {showInclusions && t.inclusions.length > 0 && <ul className="list-clean" style={{ marginTop: 12 }}>{t.inclusions.map((x) => <li key={x}>{x}</li>)}</ul>}
        <span className="pkg-foot"><span className="price-plain">{priceLabel(t.price, pricesOn, 'From ')}</span><span className="pkg-go">Customise <Icon name="arrow" /></span></span>
      </Link>
    </div>
  );
}
