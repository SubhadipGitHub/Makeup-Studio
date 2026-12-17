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
export function Photo({ src, alt, className = '', ratio = 'ratio-portrait', dark, initial }: { src?: string | null; alt?: string | null; className?: string; ratio?: string; dark?: boolean; initial?: string }) {
  const { settings } = useSite();
  const letter = (initial ?? settings?.wordmark_primary ?? 'S').charAt(0);
  return (
    <div className={`frame ${ratio} ${className}`}>
      {src ? <img src={src} alt={alt ?? ''} loading="lazy" decoding="async" /> : <div className={`monogram${dark ? ' dark' : ''}`} aria-hidden="true"><span>{letter}</span></div>}
    </div>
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
