import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatDateTime, telHref, whatsappHref } from '../lib/format';
import { BOOKING_STATUS_LABEL, ENQUIRY_STATUS_LABEL } from '../lib/types';
import { ASkel, Badge, type Row } from './Crud';
import { Empty, Icon } from '../components/ui';

function csvEscape(v: unknown): string {
  const s = v == null ? '' : String(v);
  // Neutralise spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function CustomerList() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    supabase.from('customers').select('*, enquiries(count), bookings(count)').order('created_at', { ascending: false }).limit(2000)
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => !s || `${r.name} ${r.phone} ${r.email ?? ''}`.toLowerCase().includes(s));
  }, [rows, q]);

  const exportCsv = async () => {
    const head = ['name', 'phone', 'whatsapp', 'email', 'preferred_language', 'consent_contact', 'created_at'];
    const lines = [head.join(','), ...filtered.map((r) => head.map((h) => csvEscape(h === 'whatsapp' ? (r.whatsapp_same ? r.phone : r.whatsapp) : r[h])).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(a.href);
    await supabase.rpc('log_action', { p_action: 'export', p_entity: 'customers', p_entity_id: null, p_after: { rows: filtered.length } });
  };

  return (
    <div>
      <div className="a-top">
        <h1>Clients</h1><span className="spacer" />
        <input className="input" style={{ maxWidth: 260, minHeight: 38 }} placeholder="Search name, phone, email" value={q} onChange={(e) => setQ(e.target.value)} />
        {can('customers', 4) && <button className="btn ghost small" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button>}
      </div>
      {rows === null ? <ASkel /> : filtered.length === 0 ? <Empty icon="sparkle">No clients yet. Clients are created from enquiries.</Empty> : (
        <>
          <div className="table-wrap responsive">
            <table className="t">
              <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Enquiries</th><th>Bookings</th><th>Since</th></tr></thead>
              <tbody>{filtered.map((r) => (
                <tr key={r.id} className="click" onClick={() => nav(`/admin/customers/${r.id}`)}>
                  <td><strong>{r.name}</strong></td><td>{r.phone}</td><td>{r.email ?? '—'}</td>
                  <td>{r.enquiries?.[0]?.count ?? 0}</td><td>{r.bookings?.[0]?.count ?? 0}</td><td>{formatDate(r.created_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="cards-mobile">{filtered.map((r) => (
            <Link key={r.id} to={`/admin/customers/${r.id}`} className="a-panel" style={{ textDecoration: 'none' }}>
              <strong>{r.name}</strong><div className="small">{r.phone}</div>
            </Link>
          ))}</div>
        </>
      )}
    </div>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { settings } = useSite();
  const [c, setC] = useState<Row | null>(null);
  const [enq, setEnq] = useState<Row[]>([]);
  const [bk, setBk] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('customers').select('*').eq('id', id).single();
      setC(data as Row); setEdit(data as Row);
      const [e, b] = await Promise.all([
        supabase.from('enquiries').select('id,reference,status,event_dates,looks,created_at').eq('customer_id', id).order('created_at', { ascending: false }),
        supabase.from('bookings').select('id,reference,status,event_date').eq('customer_id', id).order('event_date', { ascending: false }),
      ]);
      setEnq((e.data as Row[]) ?? []); setBk((b.data as Row[]) ?? []);
    })();
  }, [id]);

  if (!c || !edit) return <ASkel />;
  const save = async () => {
    setErr(null); setMsg(null);
    const { name, phone, whatsapp_same, whatsapp, email, preferred_language, preferred_contact, consent_contact, notes } = edit;
    const { error } = await supabase.from('customers').update({ name, phone, whatsapp_same, whatsapp: whatsapp_same ? null : whatsapp, email: email || null, preferred_language, preferred_contact, consent_contact, notes }).eq('id', c.id);
    if (error) setErr(errorText(error)); else { setMsg('Saved'); setC({ ...c, ...edit }); }
  };
  const forget = async () => {
    if (!window.confirm(`Permanently delete ${c.name}'s personal data?\n\nTheir client record, messages, notes, addresses, reviews and draft invoices are deleted. Issued invoices are kept, because GST law requires it. The activity log keeps a copy for one year, then that is cleared too.\n\nThis cannot be undone.`)) return;
    const { error } = await supabase.rpc('forget_customer', { p_customer: c.id });
    if (error) setErr(errorText(error)); else nav('/admin/customers');
  };
  const downloadData = async () => {
    setErr(null);
    const { data, error } = await supabase.rpc('customer_data_export', { p_customer: c.id });
    if (error) { setErr(errorText(error)); return; }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${c.name.replace(/[^\w-]+/g, '-').toLowerCase()}-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const wa = c.whatsapp_same ? c.phone : c.whatsapp || c.phone;
  const editable = can('customers', 3);

  return (
    <div>
      <div className="a-top">
        <Link to="/admin/customers" className="a-back" aria-label="Back to clients"><Icon name="chevL" size={18} /></Link>
        <h1>{c.name}</h1><span className="spacer" />
        <a className="btn small" href={whatsappHref(wa, settings?.country_dial_code)} target="_blank" rel="noreferrer">WhatsApp</a>
        <a className="btn ghost small" href={telHref(c.phone, settings?.country_dial_code)}>Call</a>
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success" key={msg}><Icon name="check" size={18} />{msg}</div>}
      <div className="a-grid side">
        <div>
          <div className="a-panel">
            <h3>Enquiries</h3>
            {enq.length === 0 ? <p className="muted small">None.</p> : enq.map((e) => (
              <Link key={e.id} to={`/admin/enquiries/${e.id}`} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)', textDecoration: 'none' }}>
                <span>{e.reference} · {(e.event_dates ?? []).map((d: string) => formatDate(d)).join(', ') || 'No date'} · {(e.looks ?? []).join(', ')}</span>
                <span className="spacer" /><Badge kind={e.status}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
              </Link>
            ))}
          </div>
          <div className="a-panel">
            <h3>Bookings</h3>
            {bk.length === 0 ? <p className="muted small">None.</p> : bk.map((b) => (
              <Link key={b.id} to={`/admin/bookings/${b.id}`} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)', textDecoration: 'none' }}>
                <span>{b.reference} · {formatDate(b.event_date) || 'No date'}</span>
                <span className="spacer" /><Badge kind={b.status}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
              </Link>
            ))}
          </div>
        </div>
        <div>
          <div className="a-panel">
            <h3>Profile</h3>
            <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }} className="a-form">
              <div className="field"><label>Name</label><input className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
              <div className="field"><label>Phone</label><input className="input" value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></div>
              <label className="check"><input type="checkbox" checked={!!edit.whatsapp_same} onChange={(e) => setEdit({ ...edit, whatsapp_same: e.target.checked })} /> WhatsApp on the same number</label>
              {!edit.whatsapp_same && <div className="field"><label>WhatsApp</label><input className="input" value={edit.whatsapp ?? ''} onChange={(e) => setEdit({ ...edit, whatsapp: e.target.value })} /></div>}
              <div className="field"><label>Email</label><input className="input" type="email" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></div>
              <div className="field"><label>Preferred language</label><input className="input" value={edit.preferred_language ?? ''} onChange={(e) => setEdit({ ...edit, preferred_language: e.target.value })} /></div>
              <div className="field"><label>Preferred contact</label>
                <select className="select" value={edit.preferred_contact ?? ''} onChange={(e) => setEdit({ ...edit, preferred_contact: e.target.value || null })}>
                  <option value="">—</option><option value="whatsapp">WhatsApp</option><option value="call">Call</option><option value="email">Email</option>
                </select>
              </div>
              <label className="check"><input type="checkbox" checked={!!edit.consent_contact} onChange={(e) => setEdit({ ...edit, consent_contact: e.target.checked })} /> Consented to be contacted</label>
              <div className="field"><label>Private notes</label><textarea className="textarea" value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></div>
              {editable && <button className="btn small" onClick={save}>Save</button>}
            </fieldset>
            <p className="small muted" style={{ marginTop: 12 }}>Created {formatDateTime(c.created_at)}{c.consent_at ? ` · consent ${formatDateTime(c.consent_at)}` : ''}</p>
          </div>
          {can('customers', 4) && (
            <div className="a-panel">
              <h3>Privacy</h3>
              <p className="small muted">For a client's request to see or delete their data. Answer within 90 days; both actions are recorded in the activity log.</p>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn ghost small" onClick={downloadData}>Download their data</button>
                <button className="btn ghost small" onClick={forget}>Delete personal data</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
