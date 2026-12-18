import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatDateTime, whatsappHref, telHref } from '../lib/format';
import { ENQUIRY_STATUSES, ENQUIRY_STATUS_LABEL } from '../lib/types';
import { ASkel, Badge, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';
import { CustomerEmailNote } from './Bookings';
import { Journey } from './Journey';
import { TaskPanel } from './Tasks';

const TYPE_LABEL: Record<string, string> = { booking: 'Booking', package: 'Package', masterclass: 'Masterclass', general: 'General' };

export function EnquiryList() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [status, setStatus] = useState('open');
  const [source, setSource] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    supabase.from('enquiries').select('*, customer:customers(name,phone)').order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);
  const filtered = useMemo(() => (rows ?? []).filter((r) => {
    if (status === 'open' && !['new', 'contacted', 'quoted', 'waiting'].includes(r.status)) return false;
    if (status !== 'open' && status && r.status !== status) return false;
    if (source && r.source !== source) return false;
    if (q) { const s = q.toLowerCase(); return [r.reference, r.customer?.name, r.customer?.phone, r.area, r.venue].join(' ').toLowerCase().includes(s); }
    return true;
  }), [rows, status, source, q]);
  return (
    <div>
      <div className="a-top">
        <h1>Enquiries</h1>{rows && <span className="a-count" key={filtered.length}>{filtered.length}</span>}<span className="spacer" />
        <input className="input" style={{ maxWidth: 220, minHeight: 38 }} placeholder="Search name, phone, ref" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="select" style={{ maxWidth: 180, minHeight: 38 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="open">Open</option><option value="">All</option>
          {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{ENQUIRY_STATUS_LABEL[s]}</option>)}
        </select>
        <select className="select" style={{ maxWidth: 150, minHeight: 38 }} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
          <option value="">All sources</option>{['form', 'builder', 'whatsapp', 'call', 'instagram', 'other'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <NewManualEnquiry />
      </div>
      {rows === null ? <ASkel /> : filtered.length === 0 ? <Empty icon="inbox">{rows.length ? 'No enquiries match these filters.' : 'No enquiries yet. They arrive here from the website.'}</Empty> : (
        <>
          <div className="table-wrap responsive">
            <table className="t">
              <thead><tr><th>Received</th><th>Reference</th><th>Client</th><th>Type</th><th>Event date</th><th>Source</th><th>Status</th></tr></thead>
              <tbody>{filtered.map((r) => (
                <tr key={r.id} className={`click st-${r.status}`} onClick={() => nav(`/admin/enquiries/${r.id}`)}>
                  <td>{formatDateTime(r.created_at)}</td><td><strong>{r.reference}</strong></td>
                  <td>{r.customer?.name ?? '—'}<br /><span className="muted small">{r.customer?.phone}</span></td>
                  <td>{TYPE_LABEL[r.type]}</td><td>{(r.event_dates ?? []).map((d: string) => formatDate(d)).join(', ') || '—'}{r.date_flexible ? ' (flexible)' : ''}</td>
                  <td>{r.source}</td><td><Badge kind={r.status}>{ENQUIRY_STATUS_LABEL[r.status]}</Badge></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="cards-mobile">{filtered.map((r) => (
            <Link key={r.id} to={`/admin/enquiries/${r.id}`} className="a-panel" style={{ textDecoration: 'none' }}>
              <div className="row"><strong>{r.customer?.name}</strong><span className="spacer" /><Badge kind={r.status}>{ENQUIRY_STATUS_LABEL[r.status]}</Badge></div>
              <div className="small muted">{r.reference} · {TYPE_LABEL[r.type]} · {(r.event_dates ?? []).map((d: string) => formatDate(d)).join(', ') || 'No date'}</div>
            </Link>
          ))}</div>
        </>
      )}
    </div>
  );
}

/** Log an enquiry that arrived by WhatsApp, phone or Instagram DM. */
function NewManualEnquiry() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', date: '', looks: '', message: '', source: 'whatsapp' });
  const [err, setErr] = useState<string | null>(null);
  if (!can('enquiries', 3)) return null;
  const save = async () => {
    setErr(null);
    const { data, error } = await supabase.rpc('submit_enquiry', { p: { name: f.name, phone: f.phone, consent: true, event_dates: f.date ? [f.date] : [], looks: f.looks ? f.looks.split(',').map((s) => s.trim()) : [], message: f.message, source: 'form' } });
    if (error) { setErr(errorText(error)); return; }
    const ref = (data as { reference: string }).reference;
    const { data: e } = await supabase.from('enquiries').update({ source: f.source }).eq('reference', ref).select('id').single();
    setOpen(false);
    if (e) nav(`/admin/enquiries/${(e as Row).id}`);
  };
  return (
    <>
      <button className="btn small" onClick={() => setOpen(true)}><Icon name="plus" size={16} />Log enquiry</button>
      {open && (
        <Modal title="Log an enquiry" onClose={() => setOpen(false)}>
          <div className="a-form">
            {err && <div className="error">{err}</div>}
            <div className="notice">For enquiries that came by WhatsApp, phone or DM. The client agreed to be contacted by reaching out.</div>
            <div className="field"><label>Source</label><select className="select" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{['whatsapp', 'call', 'instagram', 'other'].map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="field"><label>Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div className="field"><label>Phone</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
            <div className="field"><label>Event date</label><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
            <div className="field"><label>Looks (comma separated)</label><input className="input" value={f.looks} onChange={(e) => setF({ ...f, looks: e.target.value })} /></div>
            <div className="field"><label>Notes</label><textarea className="textarea" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
            <button className="btn small" onClick={save}>Save enquiry</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function EnquiryDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, staff } = useAuth();
  const { settings } = useSite();
  const [e, setE] = useState<Row | null>(null);
  const [staffList, setStaffList] = useState<Row[]>([]);
  const [booking, setBooking] = useState<Row | null>(null);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [convert, setConvert] = useState(false);
  const [quoted, setQuoted] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [closeReason, setCloseReason] = useState('');
  const [dupes, setDupes] = useState<Row[]>([]);
  const [history, setHistory] = useState<Row[] | null>(null);
  const canEdit = can('enquiries', 3);

  const load = useCallback(async () => {
    const { data } = await supabase.from('enquiries').select('*, customer:customers(*), saved_package:saved_packages(share_token)').eq('id', id).single();
    const row = data as Row;
    setE(row); setNotes(row?.internal_notes ?? ''); setEventDate(row?.event_dates?.[0] ?? '');
    const [{ data: b }, { data: h }] = await Promise.all([
      supabase.from('bookings').select('id,reference,status,created_at,quoted_amount,deposit_status,deposit_received_at,event_date,review_requested_at,closed_at').eq('enquiry_id', id).maybeSingle(),
      supabase.from('enquiry_status_history').select('*').eq('enquiry_id', id).order('changed_at'),
    ]);
    setBooking((b as Row) ?? null); setHistory((h as Row[]) ?? []);
    if (row?.customer_id) {
      const { data: d } = await supabase.from('enquiries').select('id,reference,created_at,status').eq('customer_id', row.customer_id).neq('id', id);
      setDupes((d as Row[]) ?? []);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (can('users', 3)) supabase.from('staff').select('id,name,email').then(({ data }) => setStaffList((data as Row[]) ?? [])); }, [can]);

  if (!e) return <ASkel rows={8} />;
  const c = e.customer as Row | null;
  const waNumber = c ? (c.whatsapp_same ? c.phone : c.whatsapp || c.phone) : null;
  const replyTemplate = `Hi ${c?.name?.split(' ')[0] ?? ''}! Thank you for your enquiry (${e.reference}) with ${settings?.business_name ?? 'us'}. `;

  const update = async (patch: Row, ok = 'Saved') => {
    setErr(null); setMsg(null);
    const { error } = await supabase.from('enquiries').update(patch).eq('id', e.id);
    if (error) setErr(errorText(error)); else { setMsg(ok); void load(); }
  };

  const doConvert = async () => {
    setErr(null);
    const { data, error } = await supabase.rpc('convert_enquiry', { p_enquiry: e.id, p_event_date: eventDate || null, p_quoted: quoted ? Number(quoted) : null, p_note: 'Converted from enquiry' });
    if (error) { setErr(errorText(error)); return; }
    nav(`/admin/bookings/${data}`);
  };

  const pkg = e.package_summary as { template?: string; lines?: { group: string; value: string }[]; estimate?: string } | null;

  return (
    <div>
      <div className="a-top">
        <Link to="/admin/enquiries" className="a-back" aria-label="Back to enquiries"><Icon name="chevL" size={18} /></Link>
        <h1>{e.reference}</h1>
        <Badge kind={e.status}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
        <span className="spacer" />
        {booking && <Link className="btn small" to={`/admin/bookings/${booking.id}`}>Open booking</Link>}
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success" key={msg}><Icon name="check" size={18} />{msg}</div>}
      <div className="a-grid side" style={{ marginTop: 12 }}>
        <div>
          <div className="a-panel">
            <h3>Request</h3>
            <dl className="kv">
              <dt>Received</dt><dd>{formatDateTime(e.created_at)} via {e.source}</dd>
              <dt>Type</dt><dd>{TYPE_LABEL[e.type]}</dd>
              <dt>Event date(s)</dt><dd>{(e.event_dates ?? []).map((d: string) => formatDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })).join(', ') || '—'}{e.date_flexible ? ' · flexible' : ''}</dd>
              <dt>Looks</dt><dd>{(e.looks ?? []).join(', ') || '—'}</dd>
              <dt>Location</dt><dd>{[e.venue, e.area].filter(Boolean).join(', ') || '—'}</dd>
              <dt>Visit</dt><dd>{e.visit_type || '—'}</dd>
              <dt>People</dt><dd>{e.people_count ?? '—'}</dd>
              <dt>Preferred time</dt><dd>{e.preferred_time || '—'}</dd>
              <dt>Message</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{e.message || '—'}</dd>
              {e.utm && <><dt>Campaign</dt><dd>{Object.entries(e.utm).map(([k, v]) => `${k}=${v}`).join(' · ')}</dd></>}
            </dl>
          </div>
          {pkg && (
            <div className="a-panel">
              <h3>Package configuration</h3>
              <dl className="kv">
                {pkg.template && <><dt>Template</dt><dd>{pkg.template}</dd></>}
                {(pkg.lines ?? []).map((l) => <Fragment key={l.group}><dt>{l.group}</dt><dd>{l.value}</dd></Fragment>)}
                {pkg.estimate && <><dt>Estimate</dt><dd>{pkg.estimate}</dd></>}
              </dl>
              {e.saved_package?.share_token && <p className="small" style={{ marginTop: 8 }}><a className="link" href={`/p/${e.saved_package.share_token}`} target="_blank" rel="noreferrer">Open in builder</a></p>}
            </div>
          )}
          <div className="a-panel">
            <h3 className="a-h3">Journey<Help>Where this enquiry is, from the first message to a closed booking. Once it becomes a booking, the booking page carries on from here.</Help></h3>
            <Journey enquiry={e} enquiryHistory={history} booking={booking} />
          </div>
          <TaskPanel enquiryId={e.id} />
          <div className="a-panel">
            <h3>Internal notes</h3>
            <textarea className="textarea" value={notes} disabled={!canEdit} onChange={(ev) => setNotes(ev.target.value)} />
            {canEdit && <button className="btn small" style={{ marginTop: 8 }} onClick={() => update({ internal_notes: notes }, 'Notes saved')}>Save notes</button>}
          </div>
        </div>
        <div>
          <div className="a-panel">
            <h3>Client</h3>
            {c ? (
              <>
                <p style={{ margin: 0 }}><strong>{c.name}</strong></p>
                <p className="small" style={{ margin: '4px 0' }}>{c.phone}{c.email ? ` · ${c.email}` : ''}</p>
                <p className="small muted">Prefers {c.preferred_contact || 'WhatsApp'} · consent {c.consent_contact ? 'given' : 'not recorded'}</p>
                <div className="row">
                  <a className="btn small" href={whatsappHref(waNumber, settings?.country_dial_code, replyTemplate)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />Reply on WhatsApp</a>
                  <a className="btn ghost small" href={telHref(c.phone, settings?.country_dial_code)}><Icon name="phone" size={16} />Call</a>
                  {can('customers', 2) && <Link className="btn ghost small" to={`/admin/customers/${c.id}`}>Profile</Link>}
                </div>
                {dupes.length > 0 && <div className="notice" style={{ marginTop: 12 }}>Same phone has {dupes.length} other enquir{dupes.length > 1 ? 'ies' : 'y'}: {dupes.map((d) => <Link key={d.id} className="link" to={`/admin/enquiries/${d.id}`} style={{ marginRight: 6 }}>{d.reference}</Link>)}</div>}
              </>
            ) : <p className="muted">Client record removed.</p>}
          </div>
          {canEdit && e.status !== 'converted' && e.status !== 'closed' && (
            <div className="a-panel">
              <h3>Actions</h3>
              <div className="field"><div className="label-row"><label>Status</label><Help>Track where the conversation is. Approving below turns it into a booking.</Help></div>
                <select className="select" value={e.status} onChange={(ev) => update({ status: ev.target.value }, 'Status updated')}>
                  {['new', 'contacted', 'quoted', 'waiting'].map((s) => <option key={s} value={s}>{ENQUIRY_STATUS_LABEL[s]}</option>)}
                </select>
              </div>
              {staffList.length > 0 && (
                <div className="field" style={{ marginTop: 10 }}><label>Assigned to</label>
                  <select className="select" value={e.assigned_to ?? ''} onChange={(ev) => update({ assigned_to: ev.target.value || null }, 'Assigned')}>
                    <option value="">—</option>{staffList.map((s) => <option key={s.id} value={s.id}>{s.name || s.email}</option>)}
                  </select>
                </div>
              )}
              {!staffList.length && staff && !e.assigned_to && <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => update({ assigned_to: staff.id }, 'Assigned to you')}>Assign to me</button>}
              <hr className="accent-line" />
              {can('bookings', 3) && <button className="btn small block" onClick={() => setConvert(true)}><Icon name="check" size={16} />Approve and create booking</button>}
              <div className="field" style={{ marginTop: 14 }}><div className="label-row"><label>Decline / close</label><Help>Closed enquiries leave the open list. You can reopen them later.</Help></div>
                <select className="select" value={closeReason} onChange={(ev) => setCloseReason(ev.target.value)}>
                  <option value="">Choose a reason…</option><option>Date unavailable</option><option>Out of service area</option><option>No response</option><option>Client chose not to proceed</option><option>Duplicate</option><option>Other</option>
                </select>
                <button className="btn ghost small" disabled={!closeReason} style={{ marginTop: 6 }} onClick={() => update({ status: 'closed', close_reason: closeReason }, 'Enquiry closed')}>Close enquiry</button>
              </div>
            </div>
          )}
          {e.status === 'closed' && <div className="a-panel"><p>Closed: {e.close_reason}</p>{canEdit && <button className="btn ghost small" onClick={() => update({ status: 'new', close_reason: null }, 'Reopened')}>Reopen</button>}</div>}
        </div>
      </div>

      {convert && (
        <Modal title="Approve & create booking" onClose={() => setConvert(false)}>
          <div className="a-form">
            <div className="notice">The booking starts as <strong>Approved</strong>: the date shows as held and you can share the quote. Confirm it once the client accepts.</div>
            <div className="field"><label>Event date</label><input className="input" type="date" value={eventDate} onChange={(ev) => setEventDate(ev.target.value)} /></div>
            <div className="field"><label>Quoted amount (₹, optional)</label><input className="input" type="number" value={quoted} onChange={(ev) => setQuoted(ev.target.value)} /></div>
            <CustomerEmailNote email={c?.email as string | undefined} what="the approval (“Your date is available — a quote is on its way”)" />
            <button className="btn small" onClick={doConvert}>Create booking</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
