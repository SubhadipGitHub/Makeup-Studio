import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useSite } from '../lib/site';
import { digits, formatDate, todayISO } from '../lib/format';
import { PRIVACY_PATH } from '../lib/types';
import { AvailPill, Dot, Help, Icon, useDateCheck } from './ui';

export interface PackageSummary {
  template?: string | null;
  lines: { group: string; value: string }[];
  estimate?: string | null;
}

export interface SentState {
  reference: string;
  message: string;
  tracking: boolean;
  type: string;
}

const VISIT_TYPES = ['Studio', 'Home visit', 'Venue', 'Not sure yet'];

export function getUtm(): Record<string, string> | null {
  try { const raw = sessionStorage.getItem('utm'); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function isMobileDevice() {
  return typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent));
}

export function buildWhatsAppMessage(opts: {
  businessOwner: string; reference: string; name: string; type: string; dates: string[]; flexible: boolean; looks: string[];
  area?: string; venue?: string; visit?: string; people?: string; time?: string; message?: string; pkg?: PackageSummary | null;
}): string {
  const lines = [`Hi ${opts.businessOwner}! I've sent an enquiry from your website.`, `Reference: ${opts.reference}`, `Name: ${opts.name}`];
  if (opts.type === 'masterclass') lines.push('Enquiry: Masterclass');
  if (opts.dates.length) lines.push(`Date(s): ${opts.dates.map((d) => formatDate(d)).join(', ')}${opts.flexible ? ' (flexible)' : ''}`);
  if (opts.looks.length) lines.push(`Looks: ${opts.looks.join(', ')}`);
  if (opts.pkg) {
    if (opts.pkg.template) lines.push(`Package: ${opts.pkg.template}`);
    opts.pkg.lines.forEach((l) => lines.push(`${l.group}: ${l.value}`));
    if (opts.pkg.estimate) lines.push(`Estimate: ${opts.pkg.estimate}`);
  }
  const where = [opts.venue, opts.area].filter(Boolean).join(', ');
  if (where) lines.push(`Location: ${where}`);
  if (opts.visit) lines.push(`Visit: ${opts.visit}`);
  if (opts.people) lines.push(`People: ${opts.people}`);
  if (opts.time) lines.push(`Preferred time: ${opts.time}`);
  if (opts.message) lines.push(`Message: ${opts.message}`);
  return lines.join('\n');
}

type FieldKey = 'name' | 'phone' | 'email' | 'consent' | 'adult';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function validate(v: { name: string; phone: string; email: string; consent: boolean; adult: boolean | null }): Partial<Record<FieldKey, string>> {
  const e: Partial<Record<FieldKey, string>> = {};
  if (v.name.trim().length < 2) e.name = 'Enter your name.';
  const d = digits(v.phone).length;
  if (d < 10 || d > 15) e.phone = 'Enter a 10-digit mobile number.';
  if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) e.email = 'Check the email address, or leave it blank.';
  if (!v.consent) e.consent = 'Tick this so the studio can reply to you.';
  if (v.adult === false) e.adult = 'Tick this to confirm, or ask a parent or guardian to send the enquiry.';
  return e;
}

/** A labelled input with a help bubble, a green tick once valid and a message once invalid. */
function Field({ id, label, help, error, ok, children }: { id: string; label: string; help?: ReactNode; error?: string | null; ok?: boolean; children: ReactNode }) {
  return (
    <div className={`field${error ? ' invalid' : ''}`}>
      <div className="label-row"><label htmlFor={id}>{label}</label>{help && <Help label={`About ${label.toLowerCase()}`}>{help}</Help>}</div>
      <span className="input-wrap">{children}{ok && <span className="field-ok" aria-hidden="true"><Icon name="check" size={13} /></span>}</span>
      {error && <span className="field-msg" id={`${id}-err`}><Dot tone="bad" />{error}</span>}
    </div>
  );
}

export default function EnquiryForm(props: {
  type?: 'booking' | 'masterclass' | 'package';
  source?: 'form' | 'builder';
  initialLooks?: string[];
  initialDates?: string[];
  pkg?: PackageSummary | null;
  savedToken?: string | null;
  submitLabel?: string;
  peopleDefault?: number;
}) {
  const type = props.type ?? 'booking';
  const { looks: lookCats, settings, switches, whatsapp } = useSite();
  const nav = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [waSame, setWaSame] = useState(true);
  const [wa, setWa] = useState('');
  const [email, setEmail] = useState('');
  const [contactPref, setContactPref] = useState('WhatsApp');
  const [dates, setDates] = useState<string[]>(props.initialDates?.length ? props.initialDates : ['']);
  const [flexible, setFlexible] = useState(false);
  const [looks, setLooks] = useState<string[]>(props.initialLooks ?? []);
  const [venue, setVenue] = useState('');
  const [area, setArea] = useState('');
  const [visit, setVisit] = useState('');
  const [people, setPeople] = useState(props.peopleDefault ? String(props.peopleDefault) : '');
  const [time, setTime] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const { states: availability, check: checkDate } = useDateCheck();
  const owner = settings?.owner_display_name ?? 'the studio';

  useEffect(() => { if (props.initialLooks) setLooks(props.initialLooks); }, [props.initialLooks]);
  useEffect(() => { props.initialDates?.forEach((d) => { if (d) void checkDate(d); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Masterclass students may be under 18; the DPDP Act needs a parent's consent for a child's data.
  const askAge = type === 'masterclass';
  const errors = validate({ name, phone, email, consent, adult: askAge ? adult : null });
  const show = (k: FieldKey) => (touched[k] ? errors[k] ?? null : null);
  const okMark = (k: FieldKey, filled: boolean) => Boolean(touched[k] && filled && !errors[k]);
  const touch = (k: FieldKey) => () => setTouched((t) => ({ ...t, [k]: true }));

  const toggleLook = (l: string) => setLooks((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (Object.keys(errors).length) {
      setTouched({ name: true, phone: true, email: true, consent: true, adult: true });
      const first = (['name', 'phone', 'email', 'adult', 'consent'] as FieldKey[]).find((k) => errors[k]);
      formRef.current?.querySelector<HTMLElement>(`#ef-${first}`)?.focus();
      return;
    }
    setBusy(true);
    // On phones, open WhatsApp in the same gesture so the browser doesn't block it.
    const autoOpen = !switches.online_booking_confirmation && isMobileDevice();
    const win = autoOpen ? window.open('', '_blank') : null;
    const cleanDates = dates.filter(Boolean);
    const { data, error } = await supabase.rpc('submit_enquiry', {
      p: {
        name, phone, whatsapp_same: waSame, whatsapp: waSame ? '' : wa, email, preferred_contact: contactPref,
        type: type === 'package' ? 'package' : type, source: props.source ?? 'form',
        event_dates: cleanDates, date_flexible: flexible, looks, venue, area, visit_type: visit,
        people_count: people, preferred_time: time, message, consent,
        saved_package_token: props.savedToken ?? '', package_summary: props.pkg ?? null, utm: getUtm(),
      },
    });
    setBusy(false);
    if (error || !data) {
      win?.close();
      setErr(errorText(error));
      return;
    }
    const reference = (data as { reference: string }).reference;
    const msg = buildWhatsAppMessage({
      businessOwner: settings?.owner_display_name ?? 'there', reference, name, type, dates: cleanDates, flexible, looks,
      area, venue, visit, people, time, message, pkg: props.pkg,
    });
    if (win) {
      const href = whatsapp(msg);
      if (href) win.location.href = href; else win.close();
    }
    const state: SentState = { reference, message: msg, tracking: Boolean((data as { tracking_enabled: boolean }).tracking_enabled), type };
    nav('/book/sent', { state });
  };

  const showEventFields = type !== 'masterclass';
  const label = props.submitLabel ?? (switches.online_booking_confirmation ? 'Send enquiry' : 'Send enquiry on WhatsApp');

  return (
    <form className="form" onSubmit={submit} noValidate ref={formRef}>
      {err && <div className="error" role="alert">{err}</div>}

      <div className="form-row">
        <Field id="ef-name" label="Your name" error={show('name')} ok={okMark('name', Boolean(name))}>
          <input id="ef-name" className="input" required autoComplete="name" value={name} aria-invalid={Boolean(show('name'))}
            aria-describedby={show('name') ? 'ef-name-err' : undefined} onChange={(e) => setName(e.target.value)} onBlur={touch('name')} />
        </Field>
        <Field id="ef-phone" label="Phone" error={show('phone')} ok={okMark('phone', Boolean(phone))}
          help={<>Used to reply to this enquiry on WhatsApp or by phone.</>}>
          <input id="ef-phone" className="input" required type="tel" inputMode="tel" autoComplete="tel" placeholder="10-digit mobile" value={phone}
            aria-invalid={Boolean(show('phone'))} aria-describedby={show('phone') ? 'ef-phone-err' : undefined}
            onChange={(e) => setPhone(e.target.value)} onBlur={touch('phone')} />
        </Field>
      </div>
      <label className="check"><input type="checkbox" checked={waSame} onChange={(e) => setWaSame(e.target.checked)} /> My WhatsApp number is the same</label>
      {!waSame && (
        <div className="field">
          <label htmlFor="ef-wa">WhatsApp number</label>
          <input id="ef-wa" className="input" type="tel" inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} />
        </div>
      )}
      <div className="form-row">
        <Field id="ef-email" label="Email (optional)" error={show('email')} ok={okMark('email', Boolean(email.trim()))}>
          <input id="ef-email" className="input" type="email" autoComplete="email" value={email} aria-invalid={Boolean(show('email'))}
            aria-describedby={show('email') ? 'ef-email-err' : undefined} onChange={(e) => setEmail(e.target.value)} onBlur={touch('email')} />
        </Field>
        <div className="field">
          <label htmlFor="ef-pref">Preferred contact</label>
          <select id="ef-pref" className="select" value={contactPref} onChange={(e) => setContactPref(e.target.value)}>
            <option>WhatsApp</option><option>Call</option><option>Email</option>
          </select>
        </div>
      </div>

      {showEventFields && (
        <>
          <div className="field">
            <div className="label-row">
              <span className="label">Event date(s)</span>
              <Help label="About event dates">Add each day you need makeup, such as the wedding and the reception. Each date is checked against the studio calendar as you pick it.</Help>
            </div>
            {dates.map((d, i) => (
              <div key={i} className="date-line">
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <input aria-label={`Event date ${i + 1}`} className="input" type="date" min={todayISO()} value={d}
                    onChange={(e) => { const v = e.target.value; setDates((cur) => cur.map((x, j) => (j === i ? v : x))); void checkDate(v); }} />
                  {dates.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove date ${i + 1}`} onClick={() => setDates((cur) => cur.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>}
                </div>
                {d && availability[d] && <AvailPill state={availability[d]} prefix={dates.filter(Boolean).length > 1 ? `${formatDate(d, { day: 'numeric', month: 'short' })}:` : undefined} />}
              </div>
            ))}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              {dates.length < 6 && <button type="button" className="link-arrow" onClick={() => setDates((cur) => [...cur, ''])}><Icon name="plus" size={16} /> Add another date</button>}
              <label className="check"><input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} /> My date is flexible</label>
            </div>
          </div>

          {lookCats.length > 0 && (
            <div className="field">
              <span className="label">Looks needed</span>
              <div className="pill-options">
                {[...lookCats.map((l) => l.name), 'Other'].map((l) => (
                  <label key={l} className={looks.includes(l) ? 'on' : ''}>
                    <input type="checkbox" checked={looks.includes(l)} onChange={() => toggleLook(l)} /> {l}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="form-row">
            <div className="field">
              <label htmlFor="ef-venue">Venue or address</label>
              <input id="ef-venue" className="input" value={venue} onChange={(e) => setVenue(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ef-area">Area / city</label>
              <input id="ef-area" className="input" value={area} onChange={(e) => setArea(e.target.value)} />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <div className="label-row">
                <label htmlFor="ef-visit">Studio or home visit</label>
                {settings?.service_area && <Help label="About the service area">We currently cover {settings.service_area}.</Help>}
              </div>
              <select id="ef-visit" className="select" value={visit} onChange={(e) => setVisit(e.target.value)}>
                <option value="">Choose…</option>
                {VISIT_TYPES.map((v) => <option key={v}>{v}</option>)}
              </select>
            </div>
            <div className="field">
              <div className="label-row">
                <label htmlFor="ef-people">Number of people</label>
                <Help label="About number of people">Everyone who needs makeup or draping that day, including the bride.</Help>
              </div>
              <input id="ef-people" className="input" type="number" min={1} max={50} inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ef-time">Preferred time (optional)</label>
            <input id="ef-time" className="input" placeholder="e.g. morning, 4 pm" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </>
      )}

      <div className="field">
        <label htmlFor="ef-msg">{type === 'masterclass' ? 'Tell us about yourself (optional)' : 'Message or inspiration (optional)'}</label>
        <textarea id="ef-msg" className="textarea" maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={type === 'masterclass' ? 'Your experience level, what you want to learn…' : 'Your saree colour, a look you love, or an inspiration link…'} />
      </div>

      {askAge && (
        <div className={`field${show('adult') ? ' invalid' : ''}`}>
          <div className="check-row">
            <label className="check">
              <input id="ef-adult" type="checkbox" checked={adult} onChange={(e) => { setAdult(e.target.checked); touch('adult')(); }} aria-invalid={Boolean(show('adult'))} />
              <span>I am 18 or older, or I am the parent or guardian of the student and agree to this enquiry for them</span>
            </label>
          </div>
          {show('adult') && <span className="field-msg"><Dot tone="bad" />{show('adult')}</span>}
        </div>
      )}

      <div className={`field${show('consent') ? ' invalid' : ''}`}>
        <div className="check-row">
          <label className="check">
            <input id="ef-consent" type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); touch('consent')(); }} aria-invalid={Boolean(show('consent'))} />
            <span>I agree to be contacted about this enquiry, as set out in the <Link to={PRIVACY_PATH} target="_blank" rel="noopener">privacy notice</Link></span>
          </label>
          <Help label="What you are agreeing to">{owner} uses your details only to reply to this enquiry and arrange your booking. You can withdraw at any time by asking {owner} to delete your details.</Help>
        </div>
        {show('consent') && <span className="field-msg"><Dot tone="bad" />{show('consent')}</span>}
      </div>

      <button className="btn block" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spin" aria-hidden="true" /> Sending…</> : <>{!switches.online_booking_confirmation && <Icon name="chat" />}{label}</>}
      </button>
      <p className="form-foot">
        <span>Nothing is booked or paid until you confirm with {owner}.</span>
        {!switches.online_booking_confirmation && <Help label="What happens when you send">Your enquiry is saved with a reference number, then WhatsApp opens with your details ready to send to {owner}.</Help>}
      </p>
    </form>
  );
}
