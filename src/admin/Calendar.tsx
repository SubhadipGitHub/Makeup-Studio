import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, todayISO } from '../lib/format';
import { BOOKING_STATUS_LABEL } from '../lib/types';
import { Badge, Modal, type Row } from './Crud';
import { Dot, Help, Icon } from '../components/ui';
import CalendarFeeds from './CalendarFeeds';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar() {
  const { can, staff } = useAuth();
  const { settings } = useSite();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [bookings, setBookings] = useState<Row[]>([]);
  const [blocks, setBlocks] = useState<Row[]>([]);
  const [artists, setArtists] = useState<Row[]>([]);
  const [artistFilter, setArtistFilter] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [form, setForm] = useState({ state: 'blocked', artist_id: '', note: '' });
  const [err, setErr] = useState<string | null>(null);
  const [subscribe, setSubscribe] = useState(false);
  const manage = can('availability', 3);

  const days = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7; // Monday first
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);
  const from = iso(days[0]); const to = iso(days[41]);

  const load = useCallback(async () => {
    const [b, a] = await Promise.all([
      supabase.from('bookings').select('id,reference,status,event_date,location,customer:customers(name),booking_artists(artist_id,artist:artists(name))')
        .gte('event_date', from).lte('event_date', to).neq('status', 'cancelled'),
      supabase.from('availability').select('*, artist:artists(name)').gte('date', from).lte('date', to).order('date'),
    ]);
    setBookings((b.data as Row[]) ?? []); setBlocks((a.data as Row[]) ?? []);
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { supabase.from('artists').select('id,name,user_id').eq('active', true).order('name').then(({ data }) => setArtists((data as Row[]) ?? [])); }, []);

  const myArtistIds = artists.filter((a) => a.user_id === staff?.id).map((a) => a.id);
  const visibleBookings = bookings.filter((b) => !artistFilter || (b.booking_artists ?? []).some((x: Row) => x.artist_id === artistFilter));
  const visibleBlocks = blocks.filter((b) => !artistFilter || b.artist_id === artistFilter || b.artist_id === null);
  const byDay = (d: string) => ({
    bookings: visibleBookings.filter((b) => b.event_date === d),
    blocks: visibleBlocks.filter((b) => b.date === d),
  });
  const cap = settings?.daily_booking_capacity ?? 1;

  const addBlock = async () => {
    setErr(null);
    const artist_id = form.artist_id || (manage ? null : myArtistIds[0] ?? null);
    if (!manage && !artist_id) { setErr('Your login is not linked to an artist profile.'); return; }
    const { error } = await supabase.from('availability').insert({ date: day, state: form.state, artist_id, note: form.note || null });
    if (error) { setErr(errorText(error)); return; }
    setForm({ state: 'blocked', artist_id: '', note: '' }); void load();
  };
  const removeBlock = async (id: string) => {
    const { error } = await supabase.from('availability').delete().eq('id', id);
    if (error) setErr(errorText(error)); else void load();
  };

  const today = todayISO();
  const sel = day ? byDay(day) : null;

  return (
    <div>
      <div className="a-top">
        <h1>Calendar</h1><Help>Click a day to see bookings{manage ? ' or block it' : ''}. A green ring means the day has reached its capacity of {cap}.</Help><span className="spacer" />
        <select className="select" style={{ maxWidth: 200, minHeight: 38 }} value={artistFilter} onChange={(e) => setArtistFilter(e.target.value)} aria-label="Artist">
          <option value="">All artists</option>
          {artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="a-month">
          <button className="a-icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><Icon name="chevL" size={18} /></button>
          <strong key={month.toISOString()}>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</strong>
          <button className="a-icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><Icon name="chevR" size={18} /></button>
        </div>
        <button className="btn ghost small" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
        <button className="btn ghost small" onClick={() => setSubscribe(true)}><Icon name="calendar" size={16} />Add to your calendar</button>
      </div>
      <div className="cal-legend">
        <span><Dot tone="warn" />Held: approved, awaiting confirmation</span>
        <span><Dot tone="ok" />Booked: confirmed or later</span>
        <span><Dot tone="bad" />Blocked, leave or travel</span>
      </div>
      <div className="cal" role="grid" key={month.toISOString()}>
        {WEEKDAYS.map((w) => <div key={w} className="h">{w}</div>)}
        {days.map((d) => {
          const key = iso(d); const x = byDay(key);
          const full = x.bookings.filter((b) => b.status !== 'approved').length >= cap;
          return (
            <div key={key} role="gridcell" tabIndex={0} className={`d ${d.getMonth() !== month.getMonth() ? 'other' : ''} ${key === today ? 'today' : ''} ${key < today ? 'past' : ''} ${full ? 'full' : ''}`}
              onClick={() => setDay(key)} onKeyDown={(e) => { if (e.key === 'Enter') setDay(key); }}>
              <span className="num">{d.getDate()}</span>
              {x.bookings.map((b) => <span key={b.id} className={`ev ${b.status === 'approved' || b.status === 'rescheduled' ? 'held' : 'booked'}`}>{b.customer?.name ?? b.reference}</span>)}
              {x.blocks.map((b) => <span key={b.id} className={`ev ${b.state === 'available' ? '' : 'blocked'}`}>{b.state}{b.artist?.name ? ` · ${b.artist.name}` : ' · studio'}</span>)}
            </div>
          );
        })}
      </div>

      {subscribe && <CalendarFeeds linkedToArtist={myArtistIds.length > 0} onClose={() => setSubscribe(false)} />}

      {day && sel && (
        <Modal title={formatDate(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} onClose={() => { setDay(null); setErr(null); }}>
          {err && <div className="error">{err}</div>}
          <h3>Bookings</h3>
          {sel.bookings.length === 0 ? <p className="muted small">None.</p> : sel.bookings.map((b) => (
            <div key={b.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)' }}>
              <span><strong>{b.customer?.name ?? '—'}</strong> · {b.reference}<br /><span className="small muted">{b.location ?? ''} {(b.booking_artists ?? []).map((x: Row) => x.artist?.name).join(', ')}</span></span>
              <span className="spacer" /><Badge kind={b.status}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
              {can('bookings', 1) && <Link className="btn ghost small" to={`/admin/bookings/${b.id}`}>Open</Link>}
            </div>
          ))}
          <h3 style={{ marginTop: 12 }}>Availability</h3>
          {sel.blocks.length === 0 ? <p className="muted small">No blocks — the date shows as open to clients unless fully booked.</p> : sel.blocks.map((b) => (
            <div key={b.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)' }}>
              <span><Badge kind={b.state === 'available' ? 'on' : 'off'}>{b.state}</Badge> {b.artist?.name ?? 'Whole studio'}{b.note ? ` — ${b.note}` : ''}</span>
              <span className="spacer" />
              {(manage || myArtistIds.includes(b.artist_id)) && <button className="btn ghost small" onClick={() => removeBlock(b.id)}>Remove</button>}
            </div>
          ))}
          {(manage || myArtistIds.length > 0) && (
            <div className="a-form" style={{ marginTop: 8 }}>
              <div className="field"><label>Type</label>
                <select className="select" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
                  <option value="blocked">Blocked</option><option value="leave">Leave</option><option value="travel">Travel</option><option value="available">Available (note only)</option>
                </select>
              </div>
              {manage && (
                <div className="field"><div className="label-row"><label>Who</label><Help>A whole-studio block makes the public date check say “please ask”.</Help></div>
                  <select className="select" value={form.artist_id} onChange={(e) => setForm({ ...form, artist_id: e.target.value })}>
                    <option value="">Whole studio</option>
                    {artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>

                </div>
              )}
              <div className="field"><label>Note</label><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
              <button className="btn small" onClick={addBlock}><Icon name="plus" size={16} />Add</button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
