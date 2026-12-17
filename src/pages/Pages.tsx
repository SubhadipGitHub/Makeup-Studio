import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase, errorText } from '../lib/supabase';
import { formatDate, formatDateTime } from '../lib/format';
import { Markdown } from '../lib/markdown';
import { BOOKING_STATUS_CUSTOMER, BOOKING_STATUS_LABEL, PRIVACY_PATH, REVIEW_COLUMNS, type ContentPage, type PortfolioItem, type Review } from '../lib/types';
import ReviewCard from '../components/ReviewCard';
import { ContactButtons, Dot, Empty, FaqList, Help, Icon, Loading, Local, OwnerPortrait, PageHead, SocialLinks, Photo, type Tone } from '../components/ui';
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
            <button className={`chip ${!look ? 'on' : ''}`} aria-pressed={!look} onClick={() => setParams({})}>All</button>
            {looks.map((l) => <button key={l.id} className={`chip ${look?.id === l.id ? 'on' : ''}`} aria-pressed={look?.id === l.id} onClick={() => setParams({ look: l.slug })}>{l.name}</button>)}
          </div>
        )}
      </PageHead>
      <section className="section tight">
        <div className="wrap">
          {items === null ? <Loading /> : items.length === 0 ? (
            <Empty>Photos are being added. <Link className="link" to="/book">Send an enquiry</Link> to see recent work.</Empty>
          ) : (
            <div className="masonry">
              {items.map((p, i) => (
                <figure key={p.id} className="reveal" style={{ '--d': i % 6 } as CSSProperties}>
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
          <div className="artist-photo"><OwnerPortrait /></div>
          <div className="rise">
            <div className="eyebrow">About the artist</div>
            <h1>{page?.title ?? settings.owner_display_name}</h1>
            <Local text={page?.title_local} />
            {page ? <Markdown source={page.body} /> : settings.intro_text && <p>{settings.intro_text}</p>}
            {page && <LocalBody page={page} />}
            <div className="row" style={{ marginTop: 24 }}>
              <Link className="btn" to="/book">{settings.booking_cta_label} <Icon name="arrow" /></Link>
              {hasArtists && <Link className="btn ghost" to="/artists">Our artists</Link>}
            </div>
            <SocialLinks only={['instagram', 'youtube']} className="on-light" />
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
              <dt>Dates</dt><dd className="row" style={{ gap: 2 }}>On enquiry <Help label="About masterclass dates">Dates and fees are shared when you send a masterclass enquiry.</Help></dd>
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
  const { hasReviews, loading, settings } = useSite();
  const [reviews, setReviews] = useState<Review[]>([]);
  usePageMeta('Reviews');
  useEffect(() => {
    supabase.from('reviews').select(REVIEW_COLUMNS).eq('state', 'approved').eq('permission_to_publish', true)
      .order('reviewed_on', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
      .then(({ data }) => setReviews((data as Review[]) ?? []));
  }, []);
  if (loading) return <Loading />;
  if (!hasReviews) return <Navigate to="/" replace />;
  const google = settings?.google_reviews_url;
  return (
    <>
      <PageHead eyebrow="Reviews" title="Kind words" intro="Shared by clients, here and on Google, and published with their permission." />
      <section className="section"><div className="wrap">
        <div className="review-grid">
          {reviews.map((r, i) => <ReviewCard key={r.id} r={r} index={i % 4} />)}
        </div>
        {google && (
          <div className="review-more">
            <a className="btn ghost" href={google} target="_blank" rel="noopener noreferrer">Read all our reviews on Google <Icon name="external" size={16} /></a>
          </div>
        )}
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
  const [busy, setBusy] = useState(false);
  const { settings } = useSite();
  usePageMeta('Leave a review');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    const { data, error } = await supabase.rpc('submit_review', { p_reference: ref, p_phone: phone, p_name: name, p_rating: rating, p_text: text, p_permission: permission, p_photo_consent: false });
    setBusy(false);
    if (error) setErr(errorText(error));
    else if (data === false) setErr('We could not find a completed booking with this reference and phone number.');
    else setDone(true);
  };
  return (
    <>
      <PageHead eyebrow="Thank you" title="Leave a review" intro="Reviews are read by the studio before anything is published, and only with your permission." />
      <section className="section"><div className="wrap" style={{ maxWidth: 640 }}>
        {done ? (
          <div className="a-form">
            <div className="success" role="status"><Icon name="check" /> Thank you. Your review has been received.</div>
            {settings?.google_reviews_url && <p>If you have a moment, posting it on Google too helps other brides find the studio. <a href={settings.google_reviews_url} target="_blank" rel="noopener noreferrer">Review us on Google</a></p>}
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            {err && <div className="error">{err}</div>}
            <div className="form-row">
              <div className="field"><div className="label-row"><label htmlFor="r-ref">Booking reference</label><Help label="Where to find your reference">It starts with {settings?.reference_prefix ?? 'the studio code'} and was shared with your booking on WhatsApp.</Help></div><input id="r-ref" className="input" required value={ref} onChange={(e) => setRef(e.target.value)} /></div>
              <div className="field"><label htmlFor="r-ph">Phone used for booking</label><input id="r-ph" className="input" required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            </div>
            <div className="field"><label htmlFor="r-name">Name to show</label><input id="r-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><span className="label">Rating</span>
              <div className="stars" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} out of 5`} className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}>★</button>
                ))}
              </div>
            </div>
            <div className="field"><label htmlFor="r-text">Your review</label><textarea id="r-text" className="textarea" required minLength={5} value={text} onChange={(e) => setText(e.target.value)} /></div>
            <div className="check-row">
              <label className="check"><input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} /> You may publish my review on the website</label>
              <Help label="About publishing">If you leave this unticked, only the studio reads your review.</Help>
            </div>
            <button className="btn" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" /> Sending…</> : 'Send review'}</button>
            <p className="form-foot"><span>How we handle your review and details is set out in the <Link to={PRIVACY_PATH}>privacy notice</Link>.</span></p>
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
  const dateParam = params.get('date');
  const initialDates = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? [dateParam] : undefined;
  if (!settings) return <Loading />;
  return (
    <>
      <PageHead eyebrow={settings.contact_strip_title} title={settings.booking_cta_label} intro={`Send your details and ${settings.owner_display_name} will reach out. No account needed.`}>
        <ContactButtons message="Hi! I would like to enquire about a booking." />
      </PageHead>
      <section className="section tight">
        <div className="wrap book-grid">
          <div className="card form-card"><EnquiryForm initialLooks={initial} initialDates={initialDates} /></div>
          <aside className="book-side">
            <h3>Questions</h3>
            <FaqList topic="booking" />
            <p className="small" style={{ marginTop: 18 }}><Link className="link" to="/info/cancellation-policy">Cancellation policy</Link></p>
          </aside>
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
  const [refCopied, setRefCopied] = useState(false);
  usePageMeta('Enquiry sent');
  if (!state) return <Navigate to="/book" replace />;
  const wa = whatsapp(state.message);
  const copy = async () => { try { await navigator.clipboard.writeText(state.message); setCopied(true); } catch { setCopied(false); } };
  const copyRef = async () => { try { await navigator.clipboard.writeText(state.reference); setRefCopied(true); setTimeout(() => setRefCopied(false), 1800); } catch { /* ignore */ } };
  return (
    <section className="section">
      <div className="wrap rise" style={{ maxWidth: 720 }}>
        <svg className="done-mark" viewBox="0 0 74 74" aria-hidden="true"><circle cx="37" cy="37" r="34" /><path d="M23 38l10 10 18-21" /></svg>
        {state.tracking ? (
          <>
            <h1>Your enquiry is received</h1>
            <p className="lede">The studio will review it and update its status. Nothing is confirmed automatically.</p>
          </>
        ) : (
          <>
            <h1>Sent to {settings?.owner_display_name}</h1>
            <p className="lede">{settings?.enquiry_ack_message}</p>
          </>
        )}
        <div className="row" style={{ margin: '8px 0 26px' }}>
          <span className="ref-chip">
            <span><span className="small muted" style={{ fontWeight: 400, letterSpacing: 0 }}>Reference </span>{state.reference}</span>
            <button type="button" onClick={copyRef} aria-label="Copy reference">{refCopied ? <Icon name="check" size={16} /> : <Icon name="copy" size={16} />}</button>
          </span>
          <Help label="About your reference">Keep this reference. Quote it on WhatsApp or by phone so the studio can find your enquiry quickly.</Help>
        </div>
        {state.tracking ? (
          <div className="row"><Link className="btn" to={`/track?ref=${encodeURIComponent(state.reference)}`}>Check status <Icon name="arrow" /></Link>{wa && <a className="btn ghost" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> Follow up on WhatsApp</a>}</div>
        ) : (
          <>
            <div className="notice" style={{ marginBottom: 16 }}>If WhatsApp didn't open, tap <strong>Send on WhatsApp</strong> and press send.</div>
            <div className="row">
              {wa && <a className="btn" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> Send on WhatsApp</a>}
              <button className="btn ghost" onClick={copy}>{copied ? <><Icon name="check" /> Copied</> : <><Icon name="copy" /> Copy summary</>}</button>
              {tel && <a className="btn ghost" href={tel}><Icon name="phone" /> Call</a>}
            </div>
          </>
        )}
        <div className="grid two" style={{ marginTop: 40, alignItems: 'start' }}>
          <div>
            <h3>What happens next</h3>
            <ol className="steps">
              <li className="now"><span>{settings?.owner_display_name} checks your date and replies.</span></li>
              <li><span>You receive a quote and details.</span></li>
              <li><span>Your date is confirmed with an advance.</span></li>
            </ol>
          </div>
          <details className="faq-lite">
            <summary>Your summary <Icon name="plus" size={16} /></summary>
            <pre className="card summary-box">{state.message}</pre>
          </details>
        </div>
      </div>
    </section>
  );
}

interface TrackResult {
  reference: string; type: string; created_at: string; event_dates: string[]; enquiry_status: string;
  booking_status: string | null; event_date: string | null; deposit_status: string | null; artists: string[];
  history: { status: string; at: string; new_date: string | null }[];
}

const STATUS_TONE: Record<string, Tone> = {
  enquiry: 'busy', approved: 'warn', rescheduled: 'warn', confirmed: 'ok', artist_assigned: 'ok', deposit_received: 'ok', completed: 'brand', cancelled: 'bad', closed: 'idle',
};

export function Track() {
  const { switches, loading, settings } = useSite();
  const [busy, setBusy] = useState(false);
  const [params] = useSearchParams();
  const [ref, setRef] = useState(params.get('ref') ?? '');
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState<TrackResult | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  usePageMeta('Track your enquiry');
  if (loading) return <Loading />;
  if (!switches.online_booking_confirmation) return <Navigate to="/book" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    const { data, error } = await supabase.rpc('track_enquiry', { p_reference: ref, p_phone: phone });
    setBusy(false);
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
            <div className="field"><div className="label-row"><label htmlFor="t-ref">Reference</label><Help label="Where to find your reference">It starts with {settings?.reference_prefix ?? 'the studio code'} and was shown when you sent your enquiry.</Help></div><input id="t-ref" className="input" required value={ref} onChange={(e) => setRef(e.target.value)} /></div>
            <div className="field"><label htmlFor="t-ph">Phone</label><input id="t-ph" className="input" required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          </div>
          <button className="btn" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" /> Checking…</> : 'Check status'}</button>
        </form>
        {res === null && <div className="error" style={{ marginTop: 20 }}>No enquiry matches this reference and phone number. Check both and try again.</div>}
        {res && (
          <div className="card" style={{ marginTop: 24 }}>
            <p className="eyebrow">{res.reference}</p>
            <h2 className="status-head"><Dot tone={STATUS_TONE[current] ?? 'busy'} pulse={current !== 'completed' && current !== 'cancelled' && current !== 'closed'} />{current === 'closed' ? 'This enquiry is closed' : BOOKING_STATUS_CUSTOMER[current] ?? BOOKING_STATUS_LABEL[current]}</h2>
            {res.event_date && <p>Event date: <strong>{formatDate(res.event_date)}</strong></p>}
            {res.artists.length > 0 && <p>Artist: {res.artists.join(', ')}</p>}
            <ul className="timeline" style={{ marginTop: 18 }}>
              <li className={`tone-busy${res.history.length === 0 ? ' current' : ''}`}><strong>Enquiry received</strong><br /><span className="small muted">{formatDateTime(res.created_at)}</span></li>
              {res.history.map((h, i) => (
                <li key={i} className={`tone-${STATUS_TONE[h.status] ?? 'busy'}${i === res.history.length - 1 ? ' current' : ''}`} style={{ animationDelay: `${(i + 1) * 80}ms` }}><strong>{BOOKING_STATUS_LABEL[h.status] ?? h.status}</strong>{h.new_date && h.status === 'rescheduled' ? ` — new date ${formatDate(h.new_date)}` : ''}<br /><span className="small muted">{formatDateTime(h.at)}</span></li>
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
        {products.length === 0 ? <Empty>Products are coming soon.</Empty> : products.map((p) => (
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
      <div className="eyebrow">Page not found</div>
      <h1 className="rise">This page isn't here</h1>
      <p className="muted">It may have moved. Go to the homepage or send an enquiry.</p>
      <div className="row" style={{ justifyContent: 'center' }}><Link className="btn" to="/">Home</Link><Link className="btn ghost" to="/book">Book your date</Link></div>
    </div></section>
  );
}
