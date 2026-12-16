import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useSite } from '../lib/site';
import { formatDate, todayISO } from '../lib/format';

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

export default function EnquiryForm(props: {
  type?: 'booking' | 'masterclass' | 'package';
  source?: 'form' | 'builder';
  initialLooks?: string[];
  pkg?: PackageSummary | null;
  savedToken?: string | null;
  submitLabel?: string;
  peopleDefault?: number;
}) {
  const type = props.type ?? 'booking';
  const { looks: lookCats, settings, switches, whatsapp } = useSite();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [waSame, setWaSame] = useState(true);
  const [wa, setWa] = useState('');
  const [email, setEmail] = useState('');
  const [contactPref, setContactPref] = useState('WhatsApp');
  const [dates, setDates] = useState<string[]>(['']);
  const [flexible, setFlexible] = useState(false);
  const [looks, setLooks] = useState<string[]>(props.initialLooks ?? []);
  const [venue, setVenue] = useState('');
  const [area, setArea] = useState('');
  const [visit, setVisit] = useState('');
  const [people, setPeople] = useState(props.peopleDefault ? String(props.peopleDefault) : '');
  const [time, setTime] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [availability, setAvailability] = useState<Record<string, string>>({});

  useEffect(() => { if (props.initialLooks) setLooks(props.initialLooks); }, [props.initialLooks]);

  const checkDate = async (d: string) => {
    if (!d) return;
    const { data } = await supabase.rpc('check_date', { p_date: d });
    if (typeof data === 'string') setAvailability((a) => ({ ...a, [d]: data }));
  };

  const toggleLook = (l: string) => setLooks((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!consent) { setErr('Please agree to be contacted about this enquiry.'); return; }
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

  return (
    <form className="form" onSubmit={submit} noValidate>
      {err && <div className="error" role="alert">{err}</div>}

      <div className="form-row">
        <div className="field">
          <label htmlFor="ef-name">Your name *</label>
          <input id="ef-name" className="input" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ef-phone">Phone *</label>
          <input id="ef-phone" className="input" required type="tel" inputMode="tel" autoComplete="tel" placeholder="10-digit mobile" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      <label className="check"><input type="checkbox" checked={waSame} onChange={(e) => setWaSame(e.target.checked)} /> My WhatsApp number is the same</label>
      {!waSame && (
        <div className="field">
          <label htmlFor="ef-wa">WhatsApp number</label>
          <input id="ef-wa" className="input" type="tel" inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} />
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="ef-email">Email (optional)</label>
          <input id="ef-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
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
            <span className="label">Event date(s)</span>
            {dates.map((d, i) => (
              <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
                <input aria-label={`Event date ${i + 1}`} className="input" type="date" min={todayISO()} value={d}
                  onChange={(e) => { const v = e.target.value; setDates((cur) => cur.map((x, j) => (j === i ? v : x))); void checkDate(v); }} />
                {dates.length > 1 && <button type="button" className="btn ghost small" onClick={() => setDates((cur) => cur.filter((_, j) => j !== i))}>Remove</button>}
              </div>
            ))}
            {dates.filter(Boolean).map((d) => availability[d] && (
              <span key={d} className="hint">{formatDate(d)}: {availability[d] === 'looks_available' ? 'This date looks available — we will confirm.' : availability[d] === 'past' ? 'This date has passed.' : 'Please ask — we will check this date for you.'}</span>
            ))}
            {dates.length < 6 && <button type="button" className="link-arrow" style={{ background: 'none', border: 0, padding: 0, justifySelf: 'start', cursor: 'pointer' }} onClick={() => setDates((cur) => [...cur, ''])}>Add another date</button>}
            <label className="check"><input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} /> My date is flexible</label>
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
              <label htmlFor="ef-visit">Studio or home visit</label>
              <select id="ef-visit" className="select" value={visit} onChange={(e) => setVisit(e.target.value)}>
                <option value="">Choose…</option>
                {VISIT_TYPES.map((v) => <option key={v}>{v}</option>)}
              </select>
              {settings?.service_area ? <span className="hint">We currently cover {settings.service_area}.</span> : null}
            </div>
            <div className="field">
              <label htmlFor="ef-people">Number of people</label>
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
        <label htmlFor="ef-msg">{type === 'masterclass' ? 'Tell us about yourself (optional)' : 'Message / inspiration (optional)'}</label>
        <textarea id="ef-msg" className="textarea" maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={type === 'masterclass' ? 'Your experience level, what you want to learn…' : 'Tell us about your look, your saree colour, or paste an inspiration link…'} />
      </div>

      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
        <span>I agree to be contacted about this enquiry. *</span>
      </label>

      <button className="btn block" type="submit" disabled={busy}>{busy ? 'Sending…' : (props.submitLabel ?? (switches.online_booking_confirmation ? 'Send enquiry' : 'Send enquiry on WhatsApp'))}</button>
      {!switches.online_booking_confirmation && (
        <p className="small muted">Your enquiry is saved with a reference number and sent to {settings?.owner_display_name ?? 'the studio'} on WhatsApp. Nothing is booked or paid until you confirm together.</p>
      )}
    </form>
  );
}
