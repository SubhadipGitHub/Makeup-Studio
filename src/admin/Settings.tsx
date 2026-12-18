import { useEffect, useState } from 'react';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { DEFAULT_COLORS, DEFAULT_FONTS, applyTheme, useSite } from '../lib/site';
import { formatDateTime } from '../lib/format';
import type { FeatureSwitch } from '../lib/types';
import { ASkel, FieldInput, Toggle, type Field, type Row } from './Crud';
import { Dot, Help, Icon } from '../components/ui';

type Section = { title: string; help?: string; fields: Field[] };

const SECTIONS: Section[] = [
  {
    title: 'Identity',
    help: 'The wordmark is typographic: the first line is set large in the display font, the second small in capitals.',
    fields: [
      { name: 'business_name', label: 'Business name', type: 'text', required: true },
      { name: 'wordmark_primary', label: 'Wordmark — first line', type: 'text', required: true },
      { name: 'wordmark_secondary', label: 'Wordmark — second line', type: 'text' },
      { name: 'owner_display_name', label: 'Owner name (used in messages)', type: 'text' },
      { name: 'tagline', label: 'Tagline', type: 'text', full: true },
      { name: 'intro_text', label: 'Home intro', type: 'textarea', full: true },
      { name: 'positioning_text', label: 'Positioning line', type: 'textarea', full: true },
      { name: 'logo_url', label: 'Logo image (optional — the wordmark is used if blank)', type: 'image' },
      { name: 'hero_image_url', label: 'Home hero photo (authentic photos only)', type: 'image' },
      { name: 'portrait_image_url', label: 'Owner portrait (authentic photo only)', type: 'image' },
      { name: 'portrait_is_illustration', label: 'Portrait is an illustration, not a photo', type: 'bool', help: 'Shows an "Illustration" label on the portrait. Turn it off once you upload a real photo.' },
    ],
  },
  {
    title: 'Contact',
    fields: [
      { name: 'phone_primary', label: 'Primary phone', type: 'text' },
      { name: 'whatsapp_number', label: 'WhatsApp number (enquiries are sent here)', type: 'text' },
      { name: 'country_dial_code', label: 'Country dial code', type: 'text', help: 'Digits only, e.g. 91' },
      { name: 'phone_secondary', label: 'Secondary phone', type: 'text' },
      { name: 'show_phone_secondary', label: 'Show secondary phone publicly', type: 'bool' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'instagram_handle', label: 'Instagram handle', type: 'text' },
      { name: 'threads_handle', label: 'Threads handle', type: 'text' },
      { name: 'facebook_url', label: 'Facebook (URL or handle)', type: 'text' },
      { name: 'youtube_url', label: 'YouTube URL', type: 'text' },
      { name: 'google_reviews_url', label: 'Google reviews link', type: 'text', help: 'Your Google Business Profile reviews link (Share → Copy link, or “Ask for reviews”). Shown on the reviews page and after a client leaves a review.' },
      { name: 'location_text', label: 'Location', type: 'text' },
      { name: 'service_area', label: 'Service area', type: 'text' },
      { name: 'contact_strip_title', label: 'Contact strip heading', type: 'text' },
    ],
  },
  {
    title: 'Enquiries & bookings',
    fields: [
      { name: 'booking_cta_label', label: 'Main button label', type: 'text' },
      { name: 'enquiry_ack_message', label: 'Message shown after an enquiry is sent', type: 'textarea', full: true },
      { name: 'reference_prefix', label: 'Reference prefix', type: 'text', help: '2–5 capital letters, e.g. MMA' },
      { name: 'daily_booking_capacity', label: 'Bookings per day before a date shows “please ask”', type: 'number' },
      { name: 'send_enquiry_confirmation', label: 'Email customers a confirmation', type: 'bool', help: 'Customers who give an email address get a short receipt with their reference and your WhatsApp number. It never repeats their message.' },
      { name: 'send_booking_status_emails', label: 'Email customers when their booking status changes', type: 'bool', help: 'Approved, confirmed, artist assigned, advance received, rescheduled, cancelled and completed. Staff notes and cancellation reasons are never included.' },
      { name: 'online_payments', label: 'Take payments online (Razorpay payment links)', type: 'bool', help: 'Adds a Payment link button to due payments, which you send on WhatsApp. The client pays by UPI, card or net banking, and the payment is marked paid by itself. Needs the Razorpay keys saved in Supabase first (see the README); Razorpay charges about 2% a payment.' },
      { name: 'notification_sender', label: 'Send customer and team emails from', type: 'text', help: 'An address on the domain verified in Resend, e.g. enquiries@yourdomain.com. Who on the team receives new-enquiry emails is set per person under Team & access. Customer replies go to the Contact email, if set.' },
    ],
  },
  {
    title: 'Second language',
    help: 'Second-language text stays hidden from visitors until it has been checked and this switch is turned on.',
    fields: [
      { name: 'local_language_name', label: 'Language name', type: 'text' },
      { name: 'local_language_label', label: 'Short label (e.g. বাংলা)', type: 'text' },
      { name: 'tagline_local', label: 'Tagline (second language)', type: 'text', full: true },
      { name: 'intro_text_local', label: 'Home intro (second language)', type: 'textarea', full: true },
      { name: 'local_language_enabled', label: 'Show approved second-language text on the site', type: 'bool' },
    ],
  },
  {
    title: 'Search engines & link previews',
    fields: [
      { name: 'seo_title', label: 'Page title', type: 'text', full: true },
      { name: 'seo_description', label: 'Description', type: 'textarea', full: true },
      { name: 'site_url', label: 'Website address', type: 'text', full: true, help: 'e.g. https://www.yourstudio.com. Used for the "Open in admin" link in enquiry emails.' },
      { name: 'share_image_url', label: 'Link preview image (1200 × 630, authentic photos only)', type: 'image', help: 'Shown when the site is shared on WhatsApp or social media. The home hero photo is used if blank. Previews update after the next deploy.' },
    ],
  },
];

const COLOR_LABELS: Record<string, string> = {
  bg: 'Background', bg_alt: 'Background (light)', bg_soft: 'Background (soft)', text: 'Text', muted: 'Muted text', line: 'Lines',
  primary: 'Primary (buttons)', primary_dark: 'Primary dark', accent: 'Accent', accent_dark: 'Accent dark',
};

export function Branding() {
  const { can } = useAuth();
  const { settings, reload } = useSite();
  const [s, setS] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (settings && !s) setS({ ...settings, colors: { ...DEFAULT_COLORS, ...settings.colors }, fonts: { ...DEFAULT_FONTS, ...settings.fonts } }); }, [settings, s]);
  useEffect(() => () => { applyTheme(settings); }, [settings]); // undo unsaved previews on leave
  if (!s) return <ASkel rows={8} />;
  const editable = can('settings', 3);

  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });
  const setColor = (k: string, v: string) => { const next = { ...s, colors: { ...s.colors, [k]: v } }; setS(next); applyTheme(next as never); };
  const setFont = (k: string, v: string) => { const next = { ...s, fonts: { ...s.fonts, [k]: v } }; setS(next); applyTheme(next as never); };

  const save = async () => {
    setErr(null); setMsg(null); setSaving(true);
    const { id, updated_at, created_at, ...patch } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
    if (patch.whatsapp_number) patch.whatsapp_number = String(patch.whatsapp_number).replace(/\D/g, '');
    if (patch.country_dial_code) patch.country_dial_code = String(patch.country_dial_code).replace(/\D/g, '');
    if (patch.reference_prefix) patch.reference_prefix = String(patch.reference_prefix).toUpperCase();
    const { error } = await supabase.from('studio_settings').update(patch).eq('id', 1);
    setSaving(false);
    if (error) { setErr(errorText(error)); return; }
    setMsg('Saved. The public site now uses these settings.');
    await reload();
  };

  return (
    <div>
      <div className="a-top">
        <h1>Branding & settings</h1>
        <Help>Changes go live on the public site as soon as you save.</Help>
        <span className="spacer" />
        {editable && <button className="btn small" onClick={save} disabled={saving}>{saving ? <><span className="spin" aria-hidden="true" /> Saving</> : <><Icon name="check" size={16} />Save changes</>}</button>}
      </div>
      {!editable && <div className="notice">You can view these settings but not change them.</div>}
      {err && <div className="error">{err}</div>}
      {msg && <div className="success" key={msg}><Icon name="check" size={18} />{msg}</div>}
      <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }}>
        {SECTIONS.map((sec) => (
          <div key={sec.title} className="a-panel">
            <h3 className="a-h3">{sec.title}{sec.help && <Help>{sec.help}</Help>}</h3>
            <div className="a-grid two">
              {sec.fields.map((f) => (
                <div key={f.name} style={f.full ? { gridColumn: '1 / -1' } : undefined}>
                  {f.type === 'bool' ? (
                    <label className="a-switch-line"><Toggle checked={!!s[f.name]} onChange={(v) => set(f.name, v)} disabled={!editable} label={f.label} /><span>{f.label}</span>{f.help && <Help>{f.help}</Help>}</label>
                  ) : (
                    <FieldInput field={f} value={s[f.name]} onChange={(v) => set(f.name, f.type === 'number' ? (v === '' || v == null ? 1 : Number(v)) : v)} folder="brand" disabled={!editable} />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="a-panel">
          <h3 className="a-h3">Colours<Help>Changes preview immediately in this window; visitors see them after you save. Keep enough contrast between text and background.</Help></h3>
          <div className="a-palette" aria-hidden="true">{Object.keys(COLOR_LABELS).map((k) => <span key={k} style={{ background: s.colors[k] }} title={COLOR_LABELS[k]} />)}</div>
          <div className="a-grid two">
            {Object.keys(COLOR_LABELS).map((k) => (
              <div key={k} className="a-color">
                <span className="a-swatch" style={{ background: s.colors[k] ?? '#000' }}>
                  <input type="color" value={s.colors[k] ?? '#000000'} onChange={(e) => setColor(k, e.target.value)} aria-label={COLOR_LABELS[k]} />
                </span>
                <input className="input" value={s.colors[k] ?? ''} onChange={(e) => setColor(k, e.target.value)} aria-label={`${COLOR_LABELS[k]} hex`} />
                <span className="small">{COLOR_LABELS[k]}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="a-panel">
          <h3 className="a-h3">Fonts<Help>Any Google Fonts family name.</Help></h3>
          <div className="a-grid two">
            {(['display', 'body', 'local'] as const).map((k) => (
              <div key={k} className="field">
                <label>{k === 'display' ? 'Display (headings, wordmark)' : k === 'body' ? 'Body text' : 'Second language'}</label>
                <input className="input" value={s.fonts[k] ?? ''} onChange={(e) => setFont(k, e.target.value)} />
              </div>
            ))}
          </div>
          <div className="a-font-preview"><span className="wm1">{s.wordmark_primary}</span> <em>{s.wordmark_secondary}</em><p>The quick brown fox jumps over the lazy dog.</p></div>
        </div>
      </fieldset>
    </div>
  );
}

export function Switches() {
  const { can } = useAuth();
  const { reload } = useSite();
  const [rows, setRows] = useState<FeatureSwitch[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [staffNames, setStaffNames] = useState<Record<string, string>>({});
  const editable = can('switches', 4);

  const load = async () => {
    const { data } = await supabase.from('feature_switches').select('*').order('sort_order');
    setRows((data as FeatureSwitch[]) ?? []);
    const ids = Array.from(new Set(((data as FeatureSwitch[]) ?? []).map((r) => r.updated_by).filter(Boolean))) as string[];
    if (ids.length) {
      const { data: st } = await supabase.from('staff').select('id,name,email').in('id', ids);
      const m: Record<string, string> = {};
      (st ?? []).forEach((x: Row) => { m[x.id] = x.name || x.email; });
      setStaffNames(m);
    }
  };
  useEffect(() => { void load(); }, []);

  const flip = async (r: FeatureSwitch, enabled: boolean) => {
    const msg = enabled ? `Turn ON “${r.label}”?\n\n${r.description_on ?? ''}` : `Turn OFF “${r.label}”?\n\n${r.description_off ?? ''}`;
    if (!window.confirm(msg)) return;
    setErr(null);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('feature_switches').update({ enabled, updated_by: u.user?.id ?? null, updated_at: new Date().toISOString() }).eq('key', r.key);
    if (error) { setErr(errorText(error)); return; }
    await load(); await reload();
  };

  return (
    <div>
      <div className="a-top"><h1>Feature switches</h1><Help>Each switch changes what visitors see straight away. Every change is recorded in the audit history.</Help></div>
      {!editable && <div className="notice">Only the owner or a super administrator can change these.</div>}
      {err && <div className="error">{err}</div>}
      <div className="a-panel">
        {rows === null ? <ASkel rows={3} /> : rows.map((r) => (
          <div key={r.key} className={`switch-row ${r.enabled ? 'is-on' : ''}`}>
            <Toggle checked={r.enabled} onChange={(v) => flip(r, v)} disabled={!editable} label={r.label} />
            <div style={{ flex: 1 }}>
              <div className="row" style={{ gap: 8 }}><strong>{r.label}</strong><span className={`badge ${r.enabled ? 'on' : 'off'}`}>{r.enabled ? 'On' : 'Off'}</span></div>
              <p className="a-now"><Dot tone={r.enabled ? 'ok' : 'idle'} />{r.enabled ? r.description_on : r.description_off}</p>
              <p className="small muted" style={{ margin: '4px 0 0' }}>{r.enabled ? 'When off' : 'When on'}: {r.enabled ? r.description_off : r.description_on}</p>
              <p className="small muted" style={{ margin: '6px 0 0' }}><Icon name="clock" size={13} /> {formatDateTime(r.updated_at)}{r.updated_by ? ` · ${staffNames[r.updated_by] ?? 'a team member'}` : ''}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
