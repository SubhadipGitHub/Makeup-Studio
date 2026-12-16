import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSite } from '../lib/site';
import { supabase } from '../lib/supabase';
import type { Faq } from '../lib/types';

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
export function Photo({ src, alt, className = '', ratio = 'ratio-portrait', dark }: { src?: string | null; alt?: string | null; className?: string; ratio?: string; dark?: boolean }) {
  const { settings } = useSite();
  const initial = (settings?.wordmark_primary ?? 'S').charAt(0);
  return (
    <div className={`frame ${ratio} ${className}`}>
      {src ? <img src={src} alt={alt ?? ''} loading="lazy" decoding="async" /> : <div className={`monogram${dark ? ' dark' : ''}`} aria-hidden="true"><span>{initial}</span></div>}
    </div>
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
        <h1>{title}</h1>
        <Local text={local} />
        {intro && <p>{intro}</p>}
        {children}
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
          <summary>{f.question}</summary>
          <p>{f.answer}</p>
          {local(f.answer_local) && <p className="local">{local(f.answer_local)}</p>}
        </details>
      ))}
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div className="loading" role="status">{label}…</div>;
}

export function ContactButtons({ message, light }: { message?: string; light?: boolean }) {
  const { whatsapp, tel } = useSite();
  return (
    <div className="row">
      {whatsapp() && <a className={`btn ${light ? 'light' : ''}`} href={whatsapp(message)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
      {tel && <a className={`btn ${light ? 'outline-light' : 'ghost'}`} href={tel}>Call</a>}
    </div>
  );
}
