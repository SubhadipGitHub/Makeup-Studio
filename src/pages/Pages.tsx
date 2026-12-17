import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase, errorText } from '../lib/supabase';
import { formatDate, formatDateTime } from '../lib/format';
import { Markdown } from '../lib/markdown';
import { BOOKING_STATUS_CUSTOMER, BOOKING_STATUS_LABEL, type ContentPage, type PortfolioItem, type Review } from '../lib/types';
import { ContactButtons, FaqList, Loading, Local, PageHead, Photo } from '../components/ui';
import EnquiryForm, { type SentState } from '../components/EnquiryForm';

function usePage(slug: string) {
  const [page, setPage] = useState<ContentPage | null | undefined>(undefined);
  useEffect(() => {
    supabase.from('content_pages').select('*').eq('slug', slug).eq('state', 'published').maybeSingle()
      .then(({ data }) => setPage((data as ContentPage) ?? null));
  }, [slug]);
  return page;
}

function LocalBody({ page }: { page: ContentPage }) {
  const { settings } = useSite();
  if (!settings?.local_language_enabled || !page.local_approved || !page.body_local) return null;
  return (
    <div className="local" style={{ marginTop: 40, borderTop: '1px solid var(--line)', paddingTop: 32 }} lang="bn">
      {page.title_local && <h2 style={{ fontFamily: 'var(--font-local)' }}>{page.title_local}</h2>}
      <Markdown source={page.body_local} />
    </div>
  );
}

export function Portfolio({ kind = 'portfolio' }: { kind?: 'portfolio' | 'behind_the_scenes' }) {
  const { looks } = useSite();
  const [params, setParams] = useSearchParams();
  const lookSlug = params.get('look');
  const look = looks.find((l) => l.slug === lookSlug);
  const [items, setItems] = useState<PortfolioItem[] | null>(null);
  const isBts = kind === 'behind_the_scenes';
  usePageMeta(isBts ? 'Behind the scenes' : 'Portfolio');
  useEffect(() => {
    let q = supabase.from('portfolio_items').select('*').eq('kind', kind).order('sort_order').order('created_at', { ascending: false });
    if (look) q = q.eq('look_category_id', look.id);
    q.then(({ data }) => setItems((data as PortfolioItem[]) ?? []));
  }, [kind, look]);
  return (
    <>
      <PageHead eyebrow={isBts ? 'Behind the scenes' : 'Portfolio'} title={isBts ? 'Behind the scenes' : 'Portfolio'}
        intro={isBts ? 'The getting-ready hours: styling, draping and the final details.' : 'Real brides and clients, shared with their permission.'}>
        {!isBts && looks.length > 0 && (
          <div className="chips" role="group" aria-label="Filter by look">
            <button className={`chip ${!look ? 'on' : ''}`} onClick={() => setParams({})}>All</button>
            {looks.map((l) => <button key={l.id} className={`chip ${look?.id === l.id ? 'on' : ''}`} onClick={() => setParams({ look: l.slug })}>{l.name}</button>)}
          </div>
        )}
      </PageHead>
      <section className="section">
        <div className="wrap">
          {items === null ? <Loading /> : items.length === 0 ? (
            <div className="empty">Photos are being added. Meanwhile, see the latest work on Instagram or <Link className="link" to="/book">send an enquiry</Link>.</div>
          ) : (
            <div className="masonry">
              {items.map((p) => (
                <figure key={p.id}>
                  <img src={p.image_url} alt={p.alt_text ?? p.caption ?? ''} loading="lazy" />
                  {(p.caption || p.look_category_id) && (
                    <figcaption>
                      {p.caption}
                      {!isBts && p.look_category_id && (() => { const l = looks.find((x) => x.id === p.look_category_id); return l ? <> · <Link to={`/packages/builder?look=${l.slug}`} className="link">Get this look</Link></> : null; })()}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

export function About() {
  const { settings, hasArtists } = useSite();
  const page = usePage('about');
  usePageMeta(page?.title ?? 'About');
  if (page === undefined || !settings) return <Loading />;
  return (
    <>
      <section className="section">
        <div className="wrap split">
          <Photo src={settings.portrait_image_url} alt={`Portrait of ${settings.owner_display_name}`} ratio="ratio-tall" />
          <div>
            <div className="eyebrow">About the artist</div>
            <h1>{page?.title ?? settings.owner_display_name}</h1>
            <Local text={page?.title_local} />
            {page ? <Markdown source={page.body} /> : settings.intro_text && <p>{settings.intro_text}</p>}
            {page && <LocalBody page={page} />}
            <div className="row" style={{ marginTop: 24 }}>
              <Link className="btn" to="/book">{settings.booking_cta_label}</Link>
              {hasArtists && <Link className="btn ghost" to="/artists">Our artists</Link>}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function Masterclass() {
  const page = usePage('masterclass');
  const { settings } = useSite();
  usePageMeta(page?.title ?? 'Masterclass');
  return (
    <>
      <PageHead eyebrow="Masterclass" title={page?.title ?? 'Masterclass'} local={page?.title_local} />
      <section className="section">
        <div className="wrap split" style={{ alignItems: 'start' }}>
          <div>
            {page ? <Markdown source={page.body} /> : <p>Send a masterclass enquiry and we will share the details.</p>}
            {page && <LocalBody page={page} />}
            <dl className="kv" style={{ marginTop: 24 }}>
              <dt>Dates</dt><dd>On enquiry</dd>
              <dt>Fees</dt><dd>On enquiry</dd>
            </dl>
            <div style={{ marginTop: 24 }}><ContactButtons message={`Hi ${settings?.owner_display_name ?? ''}! I'm interested in the masterclass.`} /></div>
          </div>
          <div className="card">
            <h3>Masterclass enquiry</h3>
            <EnquiryForm type="masterclass" submitLabel="Send masterclass enquiry" />
          </div>
        </div>
      </section>
    </>
  );
}

export function Artists() {
  const { hasArtists, loading } = useSite();
  const [artists, setArtists] = useState<{ id: string; name: string; speciality: string | null; photo_url: string | null; bio: string | null; bio_local: string | null }[]>([]);
  usePageMeta('Our artists');
  useEffect(() => { supabase.rpc('public_artists').then(({ data }) => setArtists((data as never[]) ?? [])); }, []);
  if (loading) return <Loading />;
  if (!hasArtists) return <Navigate to="/" replace />;
  return (
    <>
      <PageHead eyebrow="Team" title="Our artists" />
      <section className="section"><div className="wrap grid three">
        {artists.map((a) => (
          <article key={a.id}>
            <Photo src={a.photo_url} alt={a.name} />
            <h3 style={{ marginTop: 14 }}>{a.name}</h3>
            {a.speciality && <p className="eyebrow">{a.speciality}</p>}
            {a.bio && <p className="muted">{a.bio}</p>}
            <Local text={a.bio_local} />
          </article>
        ))}
      </div></section>
    </>
  );
}

export function Reviews() {
  const { hasReviews, loading } = useSite();
  const [reviews, setReviews] = useState<Review[]>([]);
  usePageMeta('Reviews');
  useEffect(() => {
    supabase.from('reviews').select('id,display_name,rating,text,photo_url,created_at').eq('state', 'approved').eq('permission_to_publish', true).order('created_at', { ascending: false })
      .then(({ data }) => setReviews((data as Review[]) ?? []));
  }, []);
  if (loading) return <Loading />;
  if (!hasReviews) return <Navigate to="/" replace />;
  return (
    <>
      <PageHead eyebrow="Reviews" title="Kind words" intro="Shared by clients, published with their permission." />
      <section className="section"><div className="wrap grid two">
        {reviews.map((r) => (
          <blockquote key={r.id} className="card" style={{ margin: 0 }}>
            {r.rating ? <p className="red" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}</p> : null}
            <p style={{ fontFamily: 'var(--font-display)', fontSize: '1.3rem', fontStyle: 'italic' }}>“{r.text}”</p>
            {r.display_name && <footer className="small muted">— {r.display_name}, {formatDate(r.created_at, { month: 'long', year: 'numeric' })}</footer>}
          </blockquote>
        ))}
      </div></section>
    </>
  );
}

export function LeaveReview() {
  const [params] = useSearchParams();
  const [ref, setRef] = useState(params.get('ref') ?? '');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [permission, setPermission] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  usePageMeta('Leave a review');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const { data, error } = await supabase.rpc('submit_review', { p_reference: ref, p_phone: phone, p_name: name, p_rating: rating, p_text: text, p_permission: permission, p_photo_consent: false });
    if (error) setErr(errorText(error));
    else if (data === false) setErr('We could not find a completed booking with this reference and phone number.');
    else setDone(true);
  };
  return (
    <>
      <PageHead eyebrow="Thank you" title="Leave a review" intro="Reviews are read by the studio before anything is published, and only with your permission." />
      <section className="section"><div className="wrap" style={{ maxWidth: 640 }}>
        {done ? <div className="success">Thank you — your review has been received.</div> : (
          <form className="form" onSubmit={submit}>
            {err && <div className="error">{err}</div>}
            <div className="form-row">
              <div className="field"><label htmlFor="r-ref">Booking reference</label><input id="r-ref" className="input" required value={ref} onChange={(e) => setRef(e.target.value)} /></div>
              <div className="field"><label htmlFor="r-ph">Phone used for booking</label><input id="r-ph" className="input" required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            </div>
            <div className="field"><label htmlFor="r-name">Name to show</label><input id="r-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="r-rating">Rating</label>
              <select id="r-rating" className="select" value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select>
            </div>
            <div className="field"><label htmlFor="r-text">Your review</label><textarea id="r-text" className="textarea" required minLength={5} value={text} onChange={(e) => setText(e.target.value)} /></div>
            <label className="check"><input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} /> You may publish my review on the website.</label>
            <button className="btn" type="submit">Send review</button>
          </form>
        )}
      </div></section>
    </>
  );
}

export function InfoPage() {
  const { slug } = useParams();
  const page = usePage(slug ?? '');
  usePageMeta(page?.seo_title || page?.title, page?.seo_description);
  if (page === undefined) return <Loading />;
  if (page === null) return <NotFound />;
  return (
    <>
      <PageHead title={page.title} local={page.title_local} />
      <section className="section"><div className="wrap">
        <Markdown source={page.body} />
        <LocalBody page={page} />
      </div></section>
    </>
  );
}

export function Book() {
  const [params] = useSearchParams();
  const { settings, looks } = useSite();
  usePageMeta('Book your date');
  const lookParam = params.get('look');
  const initial = lookParam ? [looks.find((l) => l.slug === lookParam)?.name ?? lookParam] : undefined;
  if (!settings) return <Loading />;
  return (
    <>
      <PageHead eyebrow={settings.contact_strip_title} title={settings.booking_cta_label} intro={`Call, WhatsApp, or send your details below and ${settings.owner_display_name} will reach out.`}>
        <div className="row">
          {settings.phone_primary && <a className="btn" href={`tel:${settings.phone_primary.replace(/\D/g, '')}`}>Call {settings.phone_primary}</a>}
          <ContactButtons message="Hi! I would like to enquire about a booking." />
        </div>
      </PageHead>
      <section className="section">
        <div className="wrap split" style={{ alignItems: 'start' }}>
          <div>
            <h2>Booking enquiry</h2>
            <p className="muted">No registration needed. Your enquiry is saved with a reference number.</p>
            <FaqList topic="booking" />
            <p className="small" style={{ marginTop: 18 }}><Link className="link" to="/info/cancellation-policy">Cancellation policy</Link></p>
          </div>
          <div className="card"><EnquiryForm initialLooks={initial} /></div>
        </div>
      </section>
    </>
  );
}

export function Sent() {
  const loc = useLocation();
  const state = loc.state as SentState | null;
  const { settings, whatsapp, tel } = useSite();
  const [copied, setCopied] = useState(false);
  usePageMeta('Enquiry sent');
  if (!state) return <Navigate to="/book" replace />;
  const wa = whatsapp(state.message);
  const copy = async () => { try { await navigator.clipboard.writeText(state.message); setCopied(true); } catch { setCopied(false); } };
  return (
    <section className="section">
      <div className="wrap" style={{ maxWidth: 760 }}>
        <div className="eyebrow">Thank you</div>
        {state.tracking ? (
          <>
            <h1>Your enquiry is received</h1>
            <p style={{ fontSize: '1.1rem' }}>Your reference is <strong>{state.reference}</strong>. The studio will review your enquiry and update its status. Nothing is confirmed automatically.</p>
            <div className="row"><Link className="btn" to={`/track?ref=${encodeURIComponent(state.reference)}`}>Check status</Link>{wa && <a className="btn ghost" href={wa} target="_blank" rel="noopener noreferrer">Follow up on WhatsApp</a>}</div>
          </>
        ) : (
          <>
            <h1>Sent to {settings?.owner_display_name}</h1>
            <p style={{ fontSize: '1.1rem' }}>{settings?.enquiry_ack_message}</p>
            <p>Your reference: <strong>{state.reference}</strong></p>
            <div className="notice" style={{ margin: '18px 0' }}>If WhatsApp didn't open, tap <strong>Send on WhatsApp</strong> below and press send — or copy the summary.</div>
            <div className="row">
              {wa && <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}
              <button className="btn ghost" onClick={copy}>{copied ? 'Copied' : 'Copy summary'}</button>
              {tel && <a className="btn ghost" href={tel}>Call</a>}
            </div>
          </>
        )}
        <h3 style={{ marginTop: 36 }}>Your summary</h3>
        <pre className="card" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-body)', fontSize: '.92rem' }}>{state.message}</pre>
        <h3 style={{ marginTop: 28 }}>What happens next</h3>
        <ol className="muted">
          <li>{settings?.owner_display_name} checks the date and replies on WhatsApp or by phone.</li>
          <li>You receive a quote and details.</li>
          <li>Your date is confirmed with an advance.</li>
        </ol>
      </div>
    </section>
  );
}

interface TrackResult {
  reference: string; type: string; created_at: string; event_dates: string[]; enquiry_status: string;
  booking_status: string | null; event_date: string | null; deposit_status: string | null; artists: string[];
  history: { status: string; at: string; new_date: string | null }[];
}

export function Track() {
  const { switches, loading } = useSite();
  const [params] = useSearchParams();
  const [ref, setRef] = useState(params.get('ref') ?? '');
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState<TrackResult | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  usePageMeta('Track your enquiry');
  if (loading) return <Loading />;
  if (!switches.online_booking_confirmation) return <Navigate to="/book" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const { data, error } = await supabase.rpc('track_enquiry', { p_reference: ref, p_phone: phone });
    if (error) { setErr(errorText(error)); return; }
    setRes((data as TrackResult) ?? null);
  };
  const current = res?.booking_status ?? (res?.enquiry_status === 'closed' ? 'closed' : 'enquiry');
  return (
    <>
      <PageHead eyebrow="Status" title="Track your enquiry" intro="Enter your reference and the phone number you used." />
      <section className="section"><div className="wrap" style={{ maxWidth: 640 }}>
        <form className="form" onSubmit={submit}>
          {err && <div className="error">{err}</div>}
          <div className="form-row">
            <div className="field"><label htmlFor="t-ref">Reference</label><input id="t-ref" className="input" required value={ref} onChange={(e) => setRef(e.target.value)} /></div>
            <div className="field"><label htmlFor="t-ph">Phone</label><input id="t-ph" className="input" required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          </div>
          <button className="btn" type="submit">Check status</button>
        </form>
        {res === null && <div className="error" style={{ marginTop: 20 }}>We couldn't find an enquiry with these details.</div>}
        {res && (
          <div className="card" style={{ marginTop: 24 }}>
            <p className="eyebrow">{res.reference}</p>
            <h2>{current === 'closed' ? 'This enquiry is closed' : BOOKING_STATUS_CUSTOMER[current] ?? BOOKING_STATUS_LABEL[current]}</h2>
            {res.event_date && <p>Event date: <strong>{formatDate(res.event_date)}</strong></p>}
            {res.artists.length > 0 && <p>Artist: {res.artists.join(', ')}</p>}
            <ul className="timeline" style={{ marginTop: 18 }}>
              <li><strong>Enquiry received</strong><br /><span className="small muted">{formatDateTime(res.created_at)}</span></li>
              {res.history.map((h, i) => (
                <li key={i} className={i === res.history.length - 1 ? 'current' : ''}><strong>{BOOKING_STATUS_LABEL[h.status] ?? h.status}</strong>{h.new_date && h.status === 'rescheduled' ? ` — new date ${formatDate(h.new_date)}` : ''}<br /><span className="small muted">{formatDateTime(h.at)}</span></li>
              ))}
            </ul>
          </div>
        )}
      </div></section>
    </>
  );
}

export function Shop() {
  const { switches, loading } = useSite();
  const [products, setProducts] = useState<{ id: string; slug: string; name: string; description: string | null; images: string[] }[]>([]);
  usePageMeta('Shop');
  useEffect(() => { if (switches.shop_products) supabase.from('products').select('id,slug,name,description,images').eq('published', true).then(({ data }) => setProducts((data as never[]) ?? [])); }, [switches.shop_products]);
  if (loading) return <Loading />;
  if (!switches.shop_products) return <Navigate to="/" replace />;
  return (
    <>
      <PageHead eyebrow="Shop" title="Shop" />
      <section className="section"><div className="wrap grid three">
        {products.length === 0 ? <div className="empty">Products are coming soon.</div> : products.map((p) => (
          <article key={p.id} className="card"><Photo src={p.images[0]} alt={p.name} ratio="ratio-square" /><h3 style={{ marginTop: 12 }}>{p.name}</h3>{p.description && <p className="muted">{p.description}</p>}<ContactButtons message={`Hi! I'd like to order ${p.name}.`} /></article>
        ))}
      </div></section>
    </>
  );
}

export function NotFound() {
  usePageMeta('Page not found');
  return (
    <section className="section"><div className="wrap center">
      <div className="eyebrow">404</div>
      <h1>This page isn't here</h1>
      <p className="muted">It may have moved. Try the homepage or send us an enquiry.</p>
      <div className="row" style={{ justifyContent: 'center' }}><Link className="btn" to="/">Home</Link><Link className="btn ghost" to="/book">Book your date</Link></div>
    </div></section>
  );
}
