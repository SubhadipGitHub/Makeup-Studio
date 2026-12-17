import { Fragment, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { formatDateTime } from '../lib/format';
import { ASkel, Badge, type Row } from './Crud';
import { Empty } from '../components/ui';

const ACTIONS = ['insert', 'update', 'delete', 'status_change', 'switch_change', 'permission_change', 'price_change', 'publish', 'artist_assigned', 'login', 'export', 'delete_request', 'view_sensitive'];
const PAGE = 100;

function diff(before: Row | null, after: Row | null): string {
  if (!before && after) return JSON.stringify(after, null, 2);
  if (before && !after) return JSON.stringify(before, null, 2);
  if (!before || !after) return '';
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter((k) => k !== 'updated_at');
  return keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => `${k}:\n  − ${JSON.stringify(before[k])}\n  + ${JSON.stringify(after[k])}`).join('\n');
}

export default function Audit() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [user, setUser] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [entities, setEntities] = useState<string[]>([]);

  useEffect(() => {
    let q = supabase.from('audit_log').select('*').order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (entity) q = q.eq('entity', entity);
    if (action) q = q.eq('action', action);
    if (user) q = q.ilike('user_email', `%${user}%`);
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', `${to}T23:59:59`);
    q.then(({ data }) => {
      setRows((data as Row[]) ?? []);
      setEntities((prev) => Array.from(new Set([...prev, ...((data as Row[]) ?? []).map((r) => r.entity)])).sort());
    });
  }, [entity, action, user, from, to, page]);

  return (
    <div>
      <div className="a-top"><h1>Audit history</h1></div>
      <p className="small muted" style={{ marginTop: -8 }}>Every change to settings, switches, prices, bookings, content and access is recorded here. Entries cannot be edited or deleted.</p>
      <div className="row" style={{ marginBottom: 12 }}>
        <select className="select" style={{ maxWidth: 170, minHeight: 38 }} value={entity} onChange={(e) => { setEntity(e.target.value); setPage(0); }} aria-label="Area">
          <option value="">All areas</option>{entities.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select className="select" style={{ maxWidth: 170, minHeight: 38 }} value={action} onChange={(e) => { setAction(e.target.value); setPage(0); }} aria-label="Action">
          <option value="">All actions</option>{ACTIONS.map((x) => <option key={x} value={x}>{x.replace(/_/g, ' ')}</option>)}
        </select>
        <input className="input" style={{ maxWidth: 200, minHeight: 38 }} placeholder="User email" value={user} onChange={(e) => { setUser(e.target.value); setPage(0); }} />
        <input className="input" type="date" style={{ maxWidth: 160, minHeight: 38 }} value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} aria-label="From" />
        <input className="input" type="date" style={{ maxWidth: 160, minHeight: 38 }} value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} aria-label="To" />
      </div>
      {rows === null ? <ASkel /> : rows.length === 0 ? <Empty icon="sparkle">No entries.</Empty> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Area</th><th>Record</th></tr></thead>
            <tbody>{rows.map((r) => (
              <Fragment key={r.id}>
                <tr className="click" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.created_at)}</td>
                  <td>{r.user_email ?? <span className="muted">system / public</span>}</td>
                  <td><Badge kind={r.action === 'delete' || r.action === 'delete_request' ? 'off' : r.action === 'insert' ? 'on' : 'pending'}>{r.action.replace(/_/g, ' ')}</Badge></td>
                  <td>{r.entity}</td>
                  <td className="small">{r.after?.reference ?? r.after?.name ?? r.after?.title ?? r.after?.label ?? r.before?.name ?? r.entity_id ?? '—'}</td>
                </tr>
                {open === r.id && <tr><td colSpan={5}><pre className="diff">{diff(r.before, r.after) || 'No field changes.'}</pre></td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn ghost small" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
        <button className="btn ghost small" disabled={(rows?.length ?? 0) < PAGE} onClick={() => setPage(page + 1)}>Older</button>
      </div>
    </div>
  );
}
