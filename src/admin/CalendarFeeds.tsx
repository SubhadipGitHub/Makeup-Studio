import { useCallback, useEffect, useState } from 'react';
import { supabase, errorText, calendarFeedUrl } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';
import { Modal, type Row } from './Crud';
import { Icon } from '../components/ui';

const SCOPE_LABEL: Record<string, string> = { mine: 'My bookings', studio: 'Whole studio' };

/** "Add to your calendar": creates, shows once and removes a person's private calendar links. */
export default function CalendarFeeds({ linkedToArtist, onClose }: { linkedToArtist: boolean; onClose: () => void }) {
  const { can, staff } = useAuth();
  const canStudio = can('bookings', 2);
  const [scope, setScope] = useState<'mine' | 'studio'>(linkedToArtist ? 'mine' : 'studio');
  const [feeds, setFeeds] = useState<Row[]>([]);
  const [created, setCreated] = useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!staff) return;
    const { data, error } = await supabase.from('calendar_feeds').select('id,scope,created_at,last_used_at')
      .eq('staff_id', staff.id).is('revoked_at', null).order('created_at', { ascending: false });
    if (error) setErr(errorText(error)); else setFeeds((data as Row[]) ?? []);
  }, [staff]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setErr(null); setBusy(true); setCopied(false);
    const { data, error } = await supabase.rpc('create_calendar_feed', { p_scope: scope });
    setBusy(false);
    if (error) { setErr(errorText(error)); return; }
    const d = data as { id: string; token: string };
    setCreated({ id: d.id, url: calendarFeedUrl(d.token) });
    void load();
  };

  const remove = async (id: string) => {
    if (!window.confirm('Remove this calendar link? Calendars using it stop updating and its bookings disappear from them at the next refresh.')) return;
    setErr(null);
    const { error } = await supabase.rpc('revoke_calendar_feed', { p_id: id });
    if (error) { setErr(errorText(error)); return; }
    if (created?.id === id) setCreated(null);
    void load();
  };

  const copy = async () => {
    if (!created) return;
    try { await navigator.clipboard.writeText(created.url); setCopied(true); } catch { setCopied(false); }
  };

  const nothingToOffer = !linkedToArtist && !canStudio;

  return (
    <Modal title="Add to your calendar" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Bookings appear in Google, Apple or Outlook calendar and update by themselves. Each event shows the booking
        reference, looks, area and artists, with a link back here. Client names, phone numbers and venues are left out,
        because calendar apps copy events to their own servers.
      </p>
      {err && <div className="error">{err}</div>}

      {nothingToOffer ? (
        <p className="small">Your login isn&rsquo;t linked to an artist profile yet. Ask the owner to link it under Artists, then come back here.</p>
      ) : created ? (
        <div className="a-feed-new">
          <label htmlFor="feed-url"><strong>Your calendar link</strong></label>
          <div className="row" style={{ gap: 8 }}>
            <input id="feed-url" className="input" readOnly value={created.url} onFocus={(e) => e.currentTarget.select()} />
            <button className="btn small" onClick={copy}><Icon name="copy" size={16} />{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <p className="small" style={{ margin: '8px 0 0' }}>
            This is the only time the link is shown. Anyone who has it can see these bookings, so keep it to yourself.
          </p>
          <ul className="small a-feed-steps">
            <li><strong>Google Calendar</strong>: on a computer, open Other calendars, choose <em>+</em> then <em>From URL</em>, and paste the link. Google refreshes it every few hours, sometimes up to a day.</li>
            <li><strong>iPhone, iPad or Mac</strong>: <a href={created.url.replace(/^https?:/, 'webcal:')}>open it in Calendar</a>, or Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar.</li>
            <li><strong>Outlook</strong>: Add calendar → Subscribe from web, and paste the link.</li>
          </ul>
          <button className="btn ghost small" onClick={() => setCreated(null)}>Done</button>
        </div>
      ) : (
        <div className="a-form">
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Show</legend>
            {linkedToArtist && (
              <label className="row" style={{ gap: 8 }}><input type="radio" name="feed-scope" checked={scope === 'mine'} onChange={() => setScope('mine')} />
                My bookings, and tasks due for me</label>
            )}
            {canStudio && (
              <label className="row" style={{ gap: 8 }}><input type="radio" name="feed-scope" checked={scope === 'studio'} onChange={() => setScope('studio')} />
                Every booking in the studio, and tasks due for me</label>
            )}
          </fieldset>
          <button className="btn small" onClick={create} disabled={busy}><Icon name="calendar" size={16} />{busy ? 'Creating…' : 'Create calendar link'}</button>
        </div>
      )}

      {feeds.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>Your calendar links</h3>
          <ul className="a-signins">
            {feeds.map((f) => (
              <li key={f.id}>
                <span><Icon name="calendar" size={18} /></span>
                <div>
                  <strong>{SCOPE_LABEL[f.scope] ?? f.scope}</strong>
                  <small>Created {formatDate(f.created_at)} · {f.last_used_at ? `last read ${formatDate(f.last_used_at)}` : 'not read by a calendar yet'}</small>
                </div>
                <button className="btn ghost small" onClick={() => remove(f.id)}>Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
