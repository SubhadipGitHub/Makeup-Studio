import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSite } from '../lib/site';
import { supabase } from '../lib/supabase';
import { PRICE_ON_ENQUIRY, todayISO } from '../lib/format';
import type { Faq } from '../lib/types';

/* ------------------------------------------------------------------ */
/* Icons (stroke icons, 24px grid, inherit currentColor)               */
/* ------------------------------------------------------------------ */
const ICONS: Record<string, ReactNode> = {
  instagram: <><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5.2" /><circle cx="12" cy="12" r="4.1" /><path d="M17.3 6.7h.01" strokeWidth="2.4" /></>,
  youtube: <><rect x="2.4" y="5.4" width="19.2" height="13.2" rx="4.2" /><path d="M10.1 9.2v5.6l4.8-2.8z" fill="currentColor" /></>,
  facebook: <path d="M14.2 21v-7.6h2.6l.4-3.1h-3V8.4c0-.9.3-1.5 1.6-1.5h1.6V4.2a21 21 0 0 0-2.4-.1c-2.4 0-4 1.4-4 4.1v2.1H8.4v3.1H11V21" />,
  threads: <path d="M16.6 11.3c-.4-2.5-2-3.8-4.4-3.8-1.6 0-2.9.7-3.6 1.9m7.8 2c-4.3-.7-7 .6-6.9 2.8.1 1.5 1.6 2.4 3.3 2.3 2.6-.2 4-2 4-5.1 0-3.7-1.9-7-5.6-7-4.2 0-7 3.1-7 7.8S6.9 20 11.3 20c2.6 0 4.5-.8 5.8-2.5" />,
  help: <><circle cx="12" cy="12" r="9.5" /><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.5-2.7 2.5" /><path d="M12 16.6h.01" /></>,
  chat: <path d="M20.5 11.6a8.3 8.3 0 0 1-12.2 7.3L3.5 20.5l1.6-4.6a8.3 8.3 0 1 1 15.4-4.3z" />,
  phone: <path d="M21 16.4v3a2 2 0 0 1-2.2 2 19.6 19.6 0 0 1-8.5-3 19.3 19.3 0 0 1-6-6 19.6 19.6 0 0 1-3-8.6A2 2 0 0 1 3.3 1.6h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L7.3 9.4a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />,
  arrow: <><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>,
  check: <path d="M4.5 12.5l5 5 10-11" />,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M8 3v4M16 3v4M3.5 10h17" /></>,
  sparkle: <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z" />,
  share: <><path d="M4.5 12.5v6a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6" /><path d="M16 6.5l-4-4-4 4" /><path d="M12 2.5v12" /></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  image: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 16l5-5 4 4 3-3 6 6" /><circle cx="15.5" cy="8.5" r="1.5" /></>,
  /* admin */
  home: <><path d="M3.5 11 12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5h4v5" /></>,
  inbox: <><path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5" /><path d="M5.6 5.5h12.8l2.1 8V19a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 19v-5.5z" /></>,
  bookmark: <path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.8a3.3 3.3 0 0 1 0 6.4M18 14.8c1.9.7 3.1 2.4 3.5 5.2" /></>,
  tag: <><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0z" /><circle cx="8" cy="8" r="1.4" /></>,
  layers: <><path d="M12 3.5 21 8l-9 4.5L3 8z" /><path d="M3 12.5l9 4.5 9-4.5" /><path d="M3 16.5l9 4.5 9-4.5" /></>,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
  sliders: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  percent: <><path d="M19 5 5 19" /><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /></>,
  star: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />,
  file: <><path d="M6.5 3.5h7l4 4v13h-11z" /><path d="M13.5 3.5v4h4M9 12.5h6M9 16h6" /></>,
  palette: <><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.7 0-1 .8-1.6 1.8-1.6H17a3.5 3.5 0 0 0 3.5-3.5c0-4.2-3.8-7.5-8.5-7.5z" /><circle cx="7.8" cy="11" r="1" /><circle cx="10.5" cy="7.5" r="1" /><circle cx="15" cy="7.8" r="1" /></>,
  brush: <><path d="M18.5 3.5 10 12l2 2 8.5-8.5a1.4 1.4 0 0 0-2-2z" /><path d="M10 12c-2.5 0-4 1.5-4 4 0 1.5-1 2.5-2.5 2.5 1.2 1.3 3 2 4.5 2 2.8 0 4-2.2 4-4.5" /></>,
  bag: <><path d="M5 7.5h14l-1 13H6z" /><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5" /></>,
  box: <><path d="M12 3 20.5 7.5v9L12 21l-8.5-4.5v-9z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></>,
  print: <><path d="M7 8V3.5h10V8" /><rect x="3.5" y="8" width="17" height="9" rx="2" /><path d="M7 13.5h10v7H7z" /></>,
  receipt: <><path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" /><path d="M9 8h6M9 12h6" /></>,
  toggle: <><rect x="2.5" y="7" width="19" height="10" rx="5" /><circle cx="16.5" cy="12" r="3" /></>,
  shield: <><path d="M12 3 19.5 6v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" /><path d="M9 12l2 2 4-4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  logout: <><path d="M14.5 4.5h3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3" /><path d="M10 16.5 5.5 12 10 7.5M5.5 12h10" /></>,
  external: <><path d="M14 4.5h5.5V10M19.5 4.5 11 13" /><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  chevL: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  chevR: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  trash: <path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13.5h9l1-13.5" />,
  tasks: <><path d="M10 6.5h10M10 12h10M10 17.5h10" /><path d="M3.5 6.5l1.6 1.6 2.6-2.8M3.5 12l1.6 1.6 2.6-2.8" /><circle cx="5.3" cy="17.5" r="1.4" /></>,
  cart: <><path d="M2.8 4h2.4l2.3 10.6a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L21 7.3H6.1" /><circle cx="9.5" cy="19.6" r="1.3" /><circle cx="17" cy="19.6" r="1.3" /></>,
  wallet: <><rect x="3.5" y="6" width="17" height="13" rx="3" /><path d="M3.5 10h17M16 14.5h1.5" /></>,
  alert: <><path d="M12 4 21 19.5H3z" /><path d="M12 10v4M12 17h.01" /></>,
  chart: <path d="M4 20V11M10 20V5M16 20v-7M21 20H3" />,
};

export function Icon({ name, size = 18, className = '' }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Help: a "?" that explains a field or a rule without adding copy     */
/* ------------------------------------------------------------------ */
export function Help({ children, label = 'More information' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className={`help${open ? ' open' : ''}`} ref={ref}>
      <button type="button" className="help-btn" aria-label={label} aria-expanded={open} aria-describedby={id}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}>
        <Icon name="help" size={16} />
      </button>
      <span role="tooltip" id={id} className="help-pop">{children}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Status indicators                                                   */
/* ------------------------------------------------------------------ */
export type Tone = 'ok' | 'warn' | 'bad' | 'idle' | 'brand' | 'busy';

export function Dot({ tone, pulse }: { tone: Tone; pulse?: boolean }) {
  return <span className={`dot tone-${tone}${pulse ? ' pulse' : ''}`} aria-hidden="true" />;
}

export type DateState = 'idle' | 'checking' | 'looks_available' | 'please_ask' | 'past' | 'error';

export const DATE_STATE: Record<Exclude<DateState, 'idle'>, { tone: Tone; text: string }> = {
  checking: { tone: 'busy', text: 'Checking the calendar…' },
  looks_available: { tone: 'ok', text: 'Looks free. Send an enquiry to hold it.' },
  please_ask: { tone: 'warn', text: 'Might be taken. Ask and we will check.' },
  past: { tone: 'idle', text: 'This date has passed.' },
  error: { tone: 'warn', text: 'Could not check right now. Ask on WhatsApp.' },
};

export function AvailPill({ state, prefix }: { state: DateState; prefix?: string }) {
  if (state === 'idle') return null;
  const s = DATE_STATE[state];
  return (
    <span className={`avail tone-${s.tone}`}>
      <Dot tone={s.tone} pulse={state === 'looks_available' || state === 'checking'} />
      {prefix && <strong>{prefix}</strong>}
      {s.text}
    </span>
  );
}

/** Ask the studio calendar about one date; ignores answers to dates the user has already changed. */
export function useDateCheck() {
  const [states, setStates] = useState<Record<string, DateState>>({});
  const latest = useRef<Record<string, number>>({});
  const check = async (d: string) => {
    if (!d) return;
    const n = (latest.current[d] ?? 0) + 1;
    latest.current[d] = n;
    setStates((s) => ({ ...s, [d]: 'checking' }));
    const { data, error } = await supabase.rpc('check_date', { p_date: d });
    if (latest.current[d] !== n) return;
    const next: DateState = error || typeof data !== 'string' ? 'error' : (data as DateState) in DATE_STATE ? (data as DateState) : 'please_ask';
    setStates((s) => ({ ...s, [d]: next }));
  };
  return { states, check };
}

/** "Is your date free?": the first question every bride asks. */
export function DateCheck() {
  const { settings } = useSite();
  const [date, setDate] = useState('');
  const { states, check } = useDateCheck();
  const state: DateState = date ? states[date] ?? 'idle' : 'idle';
  const owner = settings?.owner_display_name ?? 'The studio';
  return (
    <div className="datecheck">
      <div className="label-row">
        <label htmlFor="dc-date">Is your date free?</label>
        <Help label="How the date check works">
          This checks the studio calendar. A date is only held once {owner} confirms it with you.
        </Help>
      </div>
      <div className="datecheck-row">
        <span className="datecheck-field">
          <Icon name="calendar" />
          <input id="dc-date" type="date" min={todayISO()} value={date}
            onChange={(e) => { setDate(e.target.value); void check(e.target.value); }} />
        </span>
        <Link className={`btn${date && state !== 'past' ? '' : ' is-muted'}`} to={date && state !== 'past' ? `/book?date=${date}` : '/book'}>
          Enquire <Icon name="arrow" />
        </Link>
      </div>
      <div className="datecheck-out" aria-live="polite"><AvailPill state={state} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Brand pieces                                                        */
/* ------------------------------------------------------------------ */
export function Wordmark({ large, to = '/' }: { large?: boolean; to?: string }) {
  const { settings } = useSite();
  if (settings?.logo_url) {
    return <Link to={to} className={`wordmark${large ? ' large' : ''}`} aria-label={settings.business_name}><img src={settings.logo_url} alt={settings.business_name} /></Link>;
  }
  return (
    <Link to={to} className={`wordmark${large ? ' large' : ''}`} aria-label={settings?.business_name ?? 'Home'}>
      <span className="wm1">{settings?.wordmark_primary ?? 'Studio'}</span>
      <span className="wm2">{settings?.wordmark_secondary ?? ''}</span>
    </Link>
  );
}

/** A secondary-language line, shown only when the owner has approved local-language copy. */
export function Local({ text, as: Tag = 'p', className = '' }: { text?: string | null; as?: 'p' | 'span' | 'div'; className?: string }) {
  const { local, settings } = useSite();
  const t = local(text);
  if (!t) return null;
  return <Tag className={`local ${className}`} lang={settings?.local_language_name === 'Bengali' ? 'bn' : undefined}>{t}</Tag>;
}

/** Real photo, or a typographic monogram while no authentic photo has been supplied. */
export function Photo({ src, alt, className = '', ratio = 'ratio-portrait', dark, initial, note }: { src?: string | null; alt?: string | null; className?: string; ratio?: string; dark?: boolean; initial?: string; note?: string }) {
  const { settings } = useSite();
  const letter = (initial ?? settings?.wordmark_primary ?? 'S').charAt(0);
  return (
    <div className={`frame ${ratio} ${className}`}>
      {src ? <img src={src} alt={alt ?? ''} loading="lazy" decoding="async" /> : <div className={`monogram${dark ? ' dark' : ''}`} aria-hidden="true"><span>{letter}</span></div>}
      {src && note && <span className="frame-note">{note}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Social profile links, shown as round icon buttons                   */
/* ------------------------------------------------------------------ */
type SocialKey = 'instagram' | 'youtube' | 'facebook' | 'threads';
const handle = (v: string) => v.trim().replace(/^@/, '');
const SOCIALS: { key: SocialKey; label: string; href: (s: NonNullable<ReturnType<typeof useSite>['settings']>) => string | null }[] = [
  { key: 'instagram', label: 'Instagram', href: (s) => (s.instagram_handle ? `https://www.instagram.com/${handle(s.instagram_handle)}/` : null) },
  { key: 'youtube', label: 'YouTube', href: (s) => s.youtube_url || null },
  { key: 'facebook', label: 'Facebook', href: (s) => (s.facebook_url ? (/^https?:\/\//.test(s.facebook_url) ? s.facebook_url : `https://www.facebook.com/${handle(s.facebook_url)}`) : null) },
  { key: 'threads', label: 'Threads', href: (s) => (s.threads_handle ? `https://www.threads.net/@${handle(s.threads_handle)}` : null) },
];

export function SocialLinks({ only, className = '' }: { only?: SocialKey[]; className?: string }) {
  const { settings } = useSite();
  if (!settings) return null;
  const links = SOCIALS.filter((x) => !only || only.includes(x.key))
    .map((x) => ({ ...x, url: x.href(settings) }))
    .filter((x): x is typeof x & { url: string } => !!x.url);
  if (!links.length) return null;
  return (
    <ul className={`socials ${className}`}>
      {links.map((x) => (
        <li key={x.key}>
          <a className={`social social-${x.key}`} href={x.url} target="_blank" rel="noopener noreferrer"
            aria-label={`${x.label} (opens in a new tab)`} title={x.label}>
            <Icon name={x.key} size={20} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The owner's portrait. Labelled as an illustration when the studio marks it as one. */
export function OwnerPortrait() {
  const { settings } = useSite();
  if (!settings) return null;
  const name = settings.owner_display_name;
  const illustration = !!settings.portrait_is_illustration && !!settings.portrait_image_url;
  return (
    <Photo src={settings.portrait_image_url} alt={illustration ? `Illustration of ${name}` : `Portrait of ${name}`}
      ratio="ratio-tall" className="arch" note={illustration ? 'Illustration' : undefined} />
  );
}

/** Colour swatches for looks without a photo: each look gets its own shade of the brand palette. */
const TINTS = [
  'var(--primary)',
  'var(--accent)',
  'color-mix(in srgb, var(--primary) 55%, var(--accent))',
  'var(--primary-dark)',
  'color-mix(in srgb, var(--accent) 55%, var(--bg-soft))',
  'color-mix(in srgb, var(--primary) 45%, var(--bg-soft))',
];
export const tint = (i: number) => ({ '--tint': TINTS[i % TINTS.length] }) as CSSProperties;

export function LookCard({ to, name, nameLocal, image, index }: { to: string; name: string; nameLocal?: string | null; image?: string | null; index: number }) {
  return (
    <Link to={to} className="look reveal" style={{ ...tint(index), '--d': index } as CSSProperties}>
      <span className="look-arch">
        {image ? <img src={image} alt={name} loading="lazy" decoding="async" /> : <span className="look-mono" aria-hidden="true">{name.charAt(0)}</span>}
        <span className="shine" aria-hidden="true" />
      </span>
      <span className="look-name">
        <span>{name}</span>
        <Icon name="arrow" />
      </span>
      <Local text={nameLocal} as="span" />
    </Link>
  );
}

/** "Price on enquiry" carries its explanation in a help bubble rather than extra copy. */
export function PriceTag({ text }: { text: string }) {
  const { settings } = useSite();
  const onEnquiry = text === PRICE_ON_ENQUIRY;
  return (
    <span className={`price-tag${onEnquiry ? ' on-enquiry' : ''}`}>
      <span>{text}</span>
      {onEnquiry && <Help label="Why is the price on enquiry?">{settings?.owner_display_name ?? 'The studio'} shares the exact price once your dates, location and number of people are known.</Help>}
    </span>
  );
}

export function PageHead({ eyebrow, title, local, intro, crumbs, children }: { eyebrow?: string; title: ReactNode; local?: string | null; intro?: ReactNode; crumbs?: { to: string; label: string }[]; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="wrap">
        {crumbs && (
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => <span key={c.to}>{i > 0 && ' / '}<Link to={c.to}>{c.label}</Link></span>)}
          </nav>
        )}
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="rise">{title}</h1>
        <Local text={local} />
        {intro && <p className="lede">{intro}</p>}
        {children && <div className="page-head-actions">{children}</div>}
      </div>
    </header>
  );
}

export function FaqList({ topic, extra }: { topic?: string; extra?: { q: string; a: string }[] }) {
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const { local } = useSite();
  useEffect(() => {
    let q = supabase.from('faqs').select('*').eq('visible', true).order('sort_order');
    if (topic) q = q.eq('topic', topic);
    q.then(({ data }) => setFaqs((data as Faq[]) ?? []));
  }, [topic]);
  const items = [...(extra ?? []).map((e, i) => ({ id: `x${i}`, question: e.q, answer: e.a, question_local: null, answer_local: null })), ...faqs];
  if (!items.length) return null;
  return (
    <div className="faq">
      {items.map((f) => (
        <details key={f.id}>
          <summary>{f.question}<span className="faq-icon" aria-hidden="true"><Icon name="plus" size={16} /></span></summary>
          <div className="faq-body">
            <p>{f.answer}</p>
            {local(f.answer_local) && <p className="local">{local(f.answer_local)}</p>}
          </div>
        </details>
      ))}
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="wrap skel" role="status" aria-label={label}>
      <span className="sk sk-title" /><span className="sk" /><span className="sk sk-short" />
      <div className="sk-row"><span className="sk sk-card" /><span className="sk sk-card" /><span className="sk sk-card" /></div>
    </div>
  );
}

export function Empty({ icon = 'image', children }: { icon?: string; children: ReactNode }) {
  return <div className="empty"><span className="empty-icon"><Icon name={icon} size={22} /></span><div>{children}</div></div>;
}

export function ContactButtons({ message, light }: { message?: string; light?: boolean }) {
  const { whatsapp, tel } = useSite();
  return (
    <div className="row">
      {whatsapp() && <a className={`btn ${light ? 'light' : ''}`} href={whatsapp(message)} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> WhatsApp</a>}
      {tel && <a className={`btn ${light ? 'outline-light' : 'ghost'}`} href={tel}><Icon name="phone" /> Call</a>}
    </div>
  );
}
