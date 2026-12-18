import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatDateTime, formatMoney, todayISO, whatsappHref } from '../lib/format';
import { BOOKING_STATUS_LABEL, BOOKING_STATUSES } from '../lib/types';
import { ASkel, Badge, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';
import { BookingInvoices } from './Invoices';
import { Journey } from './Journey';
import { TaskPanel } from './Tasks';
import { PaymentPanel } from './Payments';
import { CostPanel } from './Procurement';
import { addDays } from './ops';

/** Mirrors public.allowed_booking_transitions() in the database. */
export const TRANSITIONS: Record<string, string[]> = {
  approved: ['confirmed', 'cancelled'],
  confirmed: ['artist_assigned', 'deposit_received', 'rescheduled', 'cancelled'],
  artist_assigned: ['deposit_received', 'completed', 'rescheduled', 'cancelled'],
  deposit_received: ['artist_assigned', 'completed', 'rescheduled', 'cancelled'],
  rescheduled: ['confirmed', 'cancelled'],
  completed: [], cancelled: [],
};

export function BookingList() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [status, setStatus] = useState('active');
  const [when, setWhen] = useState('upcoming');
  useEffect(() => {
    supabase.from('bookings').select('*, customer:customers(name,phone), booking_artists(artist:artists(name))').order('event_date', { ascending: true, nullsFirst: false }).limit(1000)
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);
  const filtered = useMemo(() => (rows ?? []).filter((r) => {
    if (status === 'active' && (['cancelled', 'completed'].includes(r.status) || r.closed_at)) return false;
    if (status === 'to_close' && (!['cancelled', 'completed'].includes(r.status) || r.closed_at)) return false;
    if (status === 'closed' && !r.closed_at) return false;
    if (!['active', 'to_close', 'closed', ''].includes(status) && r.status !== status) return false;
    if (when === 'upcoming' && r.event_date && r.event_date < todayISO()) return false;
    if (when === 'past' && (!r.event_date || r.event_date >= todayISO())) return false;
    return true;
  }), [rows, status, when]);
  const artistsOf = (r: Row) => (r.booking_artists ?? []).map((x: Row) => x.artist?.name).filter(Boolean).join(', ');
  return (
    <div>
      <div className="a-top">
        <h1>Bookings</h1>{rows && <span className="a-count" key={filtered.length}>{filtered.length}</span>}<span className="spacer" />
        <select className="select" style={{ maxWidth: 170, minHeight: 38 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="active">Active</option><option value="to_close">Needs closing</option><option value="closed">Closed</option><option value="">All</option>
          {BOOKING_STATUSES.map((s) => <option key={s} value={s}>{BOOKING_STATUS_LABEL[s]}</option>)}
        </select>
        <select className="select" style={{ maxWidth: 140, minHeight: 38 }} value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When">
          <option value="upcoming">Upcoming</option><option value="past">Past</option><option value="">Any date</option>
        </select>
      </div>
      {rows === null ? <ASkel /> : filtered.length === 0 ? <Empty icon="bookmark">No bookings here. Bookings are created by approving an enquiry.</Empty> : (
        <>
          <div className="table-wrap responsive">
            <table className="t">
              <thead><tr><th>Date</th><th>Reference</th><th>Client</th><th>Location</th><th>Artists</th><th>Advance</th><th>Status</th></tr></thead>
              <tbody>{filtered.map((r) => (
                <tr key={r.id} className={`click st-${r.status}`} onClick={() => nav(`/admin/bookings/${r.id}`)}>
                  <td><strong>{formatDate(r.event_date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) || '—'}</strong></td>
                  <td>{r.reference}</td><td>{r.customer?.name ?? '—'}</td><td>{r.location ?? '—'}</td>
                  <td>{artistsOf(r) || <span className="a-flag">Unassigned</span>}</td>
                  <td>{r.deposit_status === 'received' ? (r.deposit_amount != null ? formatMoney(r.deposit_amount) : 'Received') : r.deposit_status === 'refunded' ? 'Refunded' : <span className="muted">—</span>}</td>
                  <td><Badge kind={r.status}>{BOOKING_STATUS_LABEL[r.status]}</Badge>{r.closed_at && <span className="small muted" style={{ display: 'block', marginTop: 4 }}>Closed</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="cards-mobile">{filtered.map((r) => (
            <Link key={r.id} to={`/admin/bookings/${r.id}`} className="a-panel" style={{ textDecoration: 'none' }}>
              <div className="row"><strong>{formatDate(r.event_date) || 'No date'}</strong><span className="spacer" /><Badge kind={r.status}>{BOOKING_STATUS_LABEL[r.status]}</Badge></div>
              <div className="small">{r.customer?.name} · {r.reference}</div>
              <div className="small muted">{artistsOf(r) || 'Unassigned'}</div>
            </Link>
          ))}</div>
        </>
      )}
    </div>
  );
}

/** Tells staff whether a status change will email the client, so nothing goes out by surprise. */
export function CustomerEmailNote({ email, what = 'this change' }: { email?: string | null; what?: string }) {
  const { settings } = useSite();
  if (settings?.send_booking_status_emails === false) return null;
  return (
    <span className="hint">
      {email ? <>The client ({email}) gets an email about {what}. Notes stay internal.</> : <>The client has no email address, so they won't be emailed about {what}.</>}
    </span>
  );
}

export function BookingDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { settings } = useSite();
  const [b, setB] = useState<Row | null>(null);
  const [history, setHistory] = useState<Row[]>([]);
  const [assigned, setAssigned] = useState<Row[]>([]);
  const [artists, setArtists] = useState<Row[]>([]);
  const [refunds, setRefunds] = useState<Row[]>([]);
  const [payments, setPayments] = useState<Row[] | null>(null);
  const [costs, setCosts] = useState<Row[] | null>(null);
  const [reviews, setReviews] = useState<Row[] | null>(null);
  const [enquiry, setEnquiry] = useState<Row | null>(null);
  const [enqHistory, setEnqHistory] = useState<Row[] | null>(null);
  const [closing, setClosing] = useState<{ issues: Row[] } | null>(null);
  const [closeNote, setCloseNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [action, setAction] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [newDate, setNewDate] = useState('');
  const [dep, setDep] = useState({ amount: '', method: 'offline' });
  const [ref, setRef] = useState({ amount: '', status: 'pending', reason: '' });
  const [pickArtist, setPickArtist] = useState('');
  const [conflicts, setConflicts] = useState<Row[] | null>(null);
  const [quoted, setQuoted] = useState('');
  const [notes, setNotes] = useState('');
  const manage = can('bookings', 3);

  const load = useCallback(async () => {
    const { data } = await supabase.from('bookings').select('*, customer:customers(*)').eq('id', id).single();
    setB(data as Row); setQuoted((data as Row)?.quoted_amount ?? ''); setNotes((data as Row)?.notes ?? '');
    const [h, a, r] = await Promise.all([
      supabase.from('booking_status_history').select('*').eq('booking_id', id).order('changed_at'),
      supabase.from('booking_artists').select('*, artist:artists(id,name,speciality)').eq('booking_id', id),
      can('deposits', 3) ? supabase.from('refunds').select('*').eq('booking_id', id).order('recorded_at') : Promise.resolve({ data: [] }),
    ]);
    setHistory((h.data as Row[]) ?? []); setAssigned((a.data as Row[]) ?? []); setRefunds((r.data as Row[]) ?? []);
    const enqId = (data as Row)?.enquiry_id as string | null;
    const [p, c, rv, e, eh] = await Promise.all([
      can('payments', 2) ? supabase.from('booking_payments').select('*').eq('booking_id', id) : Promise.resolve({ data: null }),
      can('procurement', 1) ? supabase.from('booking_costs').select('*').eq('booking_id', id).order('created_at') : Promise.resolve({ data: null }),
      supabase.from('reviews').select('id,created_at,state').eq('booking_id', id),
      enqId && can('enquiries', 2) ? supabase.from('enquiries').select('id,created_at,status,close_reason').eq('id', enqId).maybeSingle() : Promise.resolve({ data: null }),
      enqId && can('enquiries', 2) ? supabase.from('enquiry_status_history').select('*').eq('enquiry_id', enqId).order('changed_at') : Promise.resolve({ data: null }),
    ]);
    setPayments(p.data as Row[] | null); setCosts(c.data as Row[] | null); setReviews((rv.data as Row[] | null) ?? null);
    setEnquiry(e.data as Row | null); setEnqHistory(eh.data as Row[] | null);
  }, [id, can]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { supabase.from('artists').select('id,name,active').eq('active', true).order('name').then(({ data }) => setArtists((data as Row[]) ?? [])); }, []);

  if (!b) return <ASkel rows={8} />;
  const c = b.customer as Row | null;
  const next = TRANSITIONS[b.status] ?? [];
  const isArtistOnly = !manage && can('bookings', 1);

  const run = async (fn: () => Promise<{ error: unknown }>, ok: string) => {
    setErr(null); setMsg(null);
    const { error } = await fn();
    if (error) { setErr(errorText(error)); return false; }
    setMsg(ok); setAction(null); setNote(''); setNewDate(''); void load();
    return true;
  };

  const changeStatus = (to: string) => run(() => supabase.rpc('change_booking_status', { p_booking: b.id, p_to: to, p_note: note || null, p_new_date: newDate || null }) as never, `Status changed to ${BOOKING_STATUS_LABEL[to]}`);

  const assign = async (force = false) => {
    setErr(null);
    const { data, error } = await supabase.rpc('assign_artist', { p_booking: b.id, p_artist: pickArtist, p_force: force });
    if (error) { setErr(errorText(error)); return; }
    const res = data as { assigned: boolean; conflicts: Row[] };
    if (!res.assigned) { setConflicts(res.conflicts); return; }
    setConflicts(null); setPickArtist(''); setMsg('Artist assigned'); void load();
  };
  const tryClose = async (force: boolean) => {
    setErr(null); setMsg(null);
    const { data, error } = await supabase.rpc('close_booking', { p_booking: b.id, p_note: closeNote || null, p_force: force });
    if (error) { setErr(errorText(error)); return; }
    const res = data as { closed: boolean; issues: Row[] };
    if (!res.closed) { setClosing({ issues: res.issues }); return; }
    setClosing(null); setCloseNote(''); setMsg('Booking closed'); void load();
  };
  const reopen = () => run(() => supabase.rpc('reopen_booking', { p_booking: b.id }) as never, 'Booking reopened');
  const reviewUrl = `${window.location.origin}/review?ref=${encodeURIComponent(b.reference)}`;
  const askReview = () => {
    if (!b.review_requested_at) void run(() => supabase.rpc('mark_review_requested', { p_booking: b.id }) as never, 'Marked as review requested');
  };
  const clientWa = c ? (c.whatsapp_same === false && c.whatsapp ? c.whatsapp : c.phone) : null;
  const unassign = (artistId: string) => run(() => supabase.from('booking_artists').delete().eq('booking_id', b.id).eq('artist_id', artistId) as never, 'Artist removed');

  return (
    <div>
      <div className="a-top">
        <Link to="/admin/bookings" className="a-back" aria-label="Back to bookings"><Icon name="chevL" size={18} /></Link>
        <h1>{b.reference}</h1>
        <Badge kind={b.status}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
        <span className="spacer" />
        {b.enquiry_id && can('enquiries', 2) && <Link className="btn ghost small" to={`/admin/enquiries/${b.enquiry_id}`}>Enquiry</Link>}
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success" key={msg}><Icon name="check" size={18} />{msg}</div>}

      <div className="a-grid side" style={{ marginTop: 12 }}>
        <div>
          <div className="a-panel">
            <h3>Booking</h3>
            <dl className="kv">
              <dt>Event date</dt><dd><strong>{formatDate(b.event_date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) || '—'}</strong></dd>
              {b.event_dates?.length > 1 && <><dt>All dates</dt><dd>{b.event_dates.map((d: string) => formatDate(d)).join(', ')}</dd></>}
              <dt>Location</dt><dd>{b.location || '—'}</dd>
              <dt>Looks</dt><dd>{(b.snapshot?.looks ?? []).join(', ') || '—'}</dd>
              <dt>People</dt><dd>{b.snapshot?.people_count ?? '—'}</dd>
              {b.snapshot?.package && <><dt>Package</dt><dd>{b.snapshot.package.template ?? 'Custom'} — {(b.snapshot.package.lines ?? []).map((l: Row) => `${l.group}: ${l.value}`).join('; ')}</dd></>}
              {!isArtistOnly && <><dt>Quoted</dt><dd>{b.quoted_amount != null ? formatMoney(b.quoted_amount) : '—'}</dd></>}
              {!isArtistOnly && <><dt>Advance</dt><dd>{b.deposit_status === 'none' ? 'Not recorded' : `${b.deposit_status === 'refunded' ? 'Refunded' : 'Received'}${b.deposit_amount != null ? ` · ${formatMoney(b.deposit_amount)}` : ''}${b.deposit_method ? ` · ${b.deposit_method}` : ''}${b.deposit_received_at ? ` · ${formatDate(b.deposit_received_at)}` : ''}`}</dd></>}
              {b.cancellation_reason && <><dt>Cancellation</dt><dd>{b.cancellation_reason}</dd></>}
            </dl>
          </div>

          <div className="a-panel">
            <h3 className="a-h3">Journey<Help>From the first enquiry to a closed, reviewed booking. Approved holds the date; confirm once the client accepts, then record the advance and assign an artist in either order. After the event, collect the balance, ask for a review and close the booking.</Help></h3>
            <Journey enquiry={enquiry} enquiryHistory={enqHistory} booking={b} history={history} artistAssigned={assigned.length > 0} payments={payments} costs={costs} reviews={reviews} />
            {(manage || (isArtistOnly && next.includes('completed'))) && next.length > 0 && (
              <div className="row">
                {next.filter((s) => manage || s === 'completed').filter((s) => s !== 'deposit_received').map((s) => (
                  <button key={s} className={`btn small ${s === 'cancelled' ? 'danger' : s === 'rescheduled' ? 'ghost' : ''}`} onClick={() => setAction(s)}>{s === 'cancelled' ? 'Cancel booking' : s === 'rescheduled' ? 'Reschedule' : s === 'artist_assigned' ? 'Mark artist assigned' : `Mark ${BOOKING_STATUS_LABEL[s].toLowerCase()}`}</button>
                ))}
                {next.includes('deposit_received') && can('deposits', 3) && <button className="btn small" onClick={() => setAction('deposit')}><Icon name="wallet" size={16} />Record advance</button>}
              </div>
            )}
            {b.status === 'cancelled' && can('deposits', 3) && <button className="btn small" style={{ marginTop: 8 }} onClick={() => setAction('refund')}>Record refund</button>}
            {manage && ['completed', 'cancelled'].includes(b.status) && (
              <div className="close-box">
                {b.closed_at ? (
                  <>
                    <span><Icon name="check" size={16} /> Closed {formatDate(b.closed_at)}{b.close_note ? ` · ${b.close_note}` : ''}</span>
                    <button className="btn ghost small" onClick={reopen}>Reopen</button>
                  </>
                ) : (
                  <>
                    {b.status === 'completed' && clientWa && (
                      <a className={`btn small ${b.review_requested_at ? 'ghost' : ''}`} href={whatsappHref(clientWa, settings?.country_dial_code, `Hi ${String(c?.name ?? '').split(' ')[0]}! Thank you for choosing ${settings?.business_name ?? 'us'}. If you have a minute, we'd love a review of your experience: ${reviewUrl}`)}
                        target="_blank" rel="noreferrer" onClick={askReview}><Icon name="star" size={16} />{b.review_requested_at ? 'Ask again' : 'Ask for a review'}</a>
                    )}
                    {b.status === 'completed' && b.review_requested_at && <span className="small muted">Review requested {formatDate(b.review_requested_at)}</span>}
                    <span className="spacer" />
                    <button className="btn small" onClick={() => void tryClose(false)}><Icon name="check" size={16} />Close booking</button>
                  </>
                )}
              </div>
            )}
            <h4 style={{ marginTop: 20, fontFamily: 'var(--font-body)', fontSize: '.72rem', textTransform: 'uppercase', letterSpacing: '.14em' }} className="muted">History</h4>
            <ul className="timeline">
              {history.map((h, i) => (
                <li key={h.id} className={i === history.length - 1 ? 'current' : ''}>
                  <strong>{BOOKING_STATUS_LABEL[h.from_status] ?? h.from_status ?? '—'} → {BOOKING_STATUS_LABEL[h.to_status]}</strong>
                  {h.old_date && <> · {formatDate(h.old_date)} → {formatDate(h.new_date)}</>}
                  <br /><span className="small muted">{formatDateTime(h.changed_at)}{h.note ? ` · ${h.note}` : ''}</span>
                </li>
              ))}
            </ul>
          </div>

          {refunds.length > 0 && (
            <div className="a-panel"><h3>Refunds</h3>
              {refunds.map((r) => <p key={r.id} className="small">{formatDateTime(r.recorded_at)} · {r.amount != null ? formatMoney(r.amount) : 'Amount not set'} · <Badge kind={r.status === 'paid' ? 'on' : r.status}>{r.status}</Badge> {r.reason}</p>)}
            </div>
          )}

          <TaskPanel bookingId={b.id} defaultDue={b.event_date && b.event_date > todayISO() ? addDays(b.event_date, -1) : todayISO()} />
          {!isArtistOnly && <PaymentPanel booking={b} customer={c} rows={payments} onChange={load} />}
          <CostPanel booking={b} rows={costs} onChange={load} showMargin={can('payments', 2)} />

          {manage && (
            <div className="a-panel">
              <h3>Quote & notes</h3>
              <div className="a-form">
                <div className="field"><label>Quoted amount (₹)</label><input className="input" type="number" value={quoted} onChange={(e) => setQuoted(e.target.value)} /></div>
                <div className="field"><label>Notes</label><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
                <button className="btn small" onClick={() => run(() => supabase.from('bookings').update({ quoted_amount: quoted === '' ? null : Number(quoted), notes }).eq('id', b.id) as never, 'Saved')}>Save</button>
              </div>
            </div>
          )}
        </div>

        <div>
          {c && (
            <div className="a-panel">
              <h3>Client</h3>
              <p style={{ margin: 0 }}><strong>{c.name}</strong></p>
              <p className="small">{c.phone}</p>
              <a className="btn small" href={whatsappHref(c.whatsapp_same ? c.phone : c.whatsapp || c.phone, settings?.country_dial_code, `Hi ${c.name.split(' ')[0]}! About your booking ${b.reference}: `)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp</a>
              {b.status === 'completed' && <p className="small muted" style={{ marginTop: 10, overflowWrap: 'anywhere' }}>Review link: {reviewUrl}</p>}
            </div>
          )}
          {!isArtistOnly && <BookingInvoices bookingId={b.id} />}
          <div className="a-panel">
            <h3 className="a-h3">Artists<Help>Assigning checks the artist's bookings and blocked dates first and lists any clash.</Help></h3>
            {assigned.length === 0 ? <p className="muted small">No artist assigned yet.</p> : assigned.map((a) => (
              <div key={a.artist_id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)' }}>
                <span>{a.artist?.name}<br /><span className="small muted">{a.artist?.speciality}</span></span><span className="spacer" />
                {can('artists', 3) && manage && <button className="btn ghost small" onClick={() => unassign(a.artist_id)}>Remove</button>}
              </div>
            ))}
            {can('artists', 3) && manage && !['cancelled', 'completed'].includes(b.status) && (
              <div className="a-form" style={{ marginTop: 12 }}>
                <select className="select" value={pickArtist} onChange={(e) => { setPickArtist(e.target.value); setConflicts(null); }} aria-label="Artist">
                  <option value="">Choose an artist…</option>
                  {artists.filter((a) => !assigned.some((x) => x.artist_id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button className="btn small" disabled={!pickArtist} onClick={() => assign(false)}>Assign</button>
                {artists.length === 0 && <p className="small muted">Add artists under Artists first.</p>}
                {conflicts && (
                  <div className="error">
                    <strong>Conflict:</strong>
                    <ul style={{ margin: '6px 0' }}>{conflicts.map((c2, i) => <li key={i}>{c2.type === 'booking' ? `Already booked (${c2.reference}) on ${formatDate(c2.date)}` : `${c2.type} on ${formatDate(c2.date)}${c2.note ? ` — ${c2.note}` : ''}`}</li>)}</ul>
                    <button className="btn small" onClick={() => assign(true)}>Assign anyway</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {action && ['confirmed', 'artist_assigned', 'completed', 'cancelled', 'rescheduled'].includes(action) && (
        <Modal title={action === 'cancelled' ? 'Cancel booking' : action === 'rescheduled' ? 'Reschedule' : BOOKING_STATUS_LABEL[action]} onClose={() => setAction(null)}>
          <div className="a-form">
            {action === 'cancelled' && <div className="notice">Cancellation is handled as a refund of the advance, per the refund terms shared at booking. Record the refund after cancelling.</div>}
            {action === 'rescheduled' && <div className="field"><label>New date *</label><input className="input" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} /><span className="hint">The old date is kept in history. Confirm again once the client agrees.</span></div>}
            <div className="field"><label>{action === 'cancelled' ? 'Reason *' : 'Note (optional)'}</label><textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <CustomerEmailNote email={c?.email as string | undefined} />
            <button className="btn small" onClick={() => changeStatus(action)}>Confirm</button>
          </div>
        </Modal>
      )}
      {closing && (
        <Modal title="Close this booking?" onClose={() => setClosing(null)}>
          <div className="a-form">
            <p style={{ margin: 0 }}>A few things are still open:</p>
            <ul className="close-issues">
              {closing.issues.map((i) => <li key={i.code}>{
                i.code === 'balance' ? `${formatMoney(Number(i.amount))} of the quote has not been received.`
                : i.code === 'review' ? 'The client has not been asked for a review.'
                : i.code === 'supplies' ? `${i.count} planned item${i.count > 1 ? 's are' : ' is'} not bought yet.`
                : i.code === 'actuals' ? `${i.count} bought item${i.count > 1 ? 's have' : ' has'} no actual cost.`
                : i.code === 'refund' ? `${i.count} refund${i.count > 1 ? 's are' : ' is'} still pending.`
                : i.code === 'tasks' ? `${i.count} task${i.count > 1 ? 's are' : ' is'} still open. Closing skips ${i.count > 1 ? 'them' : 'it'}.` : i.code}</li>)}
            </ul>
            <div className="field"><label htmlFor="close-note">Note (optional)</label><input id="close-note" className="input" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder="e.g. Balance written off as a goodwill discount" /></div>
            <div className="row"><button className="btn small" onClick={() => void tryClose(true)}>Close anyway</button><button className="btn ghost small" onClick={() => setClosing(null)}>Not yet</button></div>
          </div>
        </Modal>
      )}
      {action === 'deposit' && (
        <Modal title="Record advance" onClose={() => setAction(null)}>
          <div className="a-form">
            <div className="notice">Amount and method are recorded by hand until payments are connected.</div>
            <div className="field"><label>Amount (₹)</label><input className="input" type="number" value={dep.amount} onChange={(e) => setDep({ ...dep, amount: e.target.value })} /></div>
            <div className="field"><label>Method</label><select className="select" value={dep.method} onChange={(e) => setDep({ ...dep, method: e.target.value })}><option value="offline">Offline (cash / UPI / bank)</option><option value="online">Online</option></select></div>
            <div className="field"><label>Note</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            {['confirmed', 'artist_assigned'].includes(b.status) && <CustomerEmailNote email={c?.email as string | undefined} what="the advance, including the amount" />}
            <button className="btn small" onClick={() => run(() => supabase.rpc('record_deposit', { p_booking: b.id, p_amount: dep.amount === '' ? null : Number(dep.amount), p_method: dep.method, p_note: note || null }) as never, 'Advance recorded')}>Save</button>
          </div>
        </Modal>
      )}
      {action === 'refund' && (
        <Modal title="Record refund" onClose={() => setAction(null)}>
          <div className="a-form">
            <div className="field"><label>Amount (₹)</label><input className="input" type="number" value={ref.amount} onChange={(e) => setRef({ ...ref, amount: e.target.value })} /></div>
            <div className="field"><label>Status</label><select className="select" value={ref.status} onChange={(e) => setRef({ ...ref, status: e.target.value })}><option value="pending">Pending</option><option value="paid">Paid</option><option value="declined">Declined</option></select></div>
            <div className="field"><label>Reason / reference</label><input className="input" value={ref.reason} onChange={(e) => setRef({ ...ref, reason: e.target.value })} /></div>
            <button className="btn small" onClick={() => run(() => supabase.rpc('record_refund', { p_booking: b.id, p_amount: ref.amount === '' ? null : Number(ref.amount), p_status: ref.status, p_reason: ref.reason || null }) as never, 'Refund recorded')}>Save</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
