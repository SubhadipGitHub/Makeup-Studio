import { useEffect, useState } from 'react';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { ROLES, ROLE_LABEL, type Role } from '../lib/types';
import { Badge, Modal, Toggle, type Row } from './Crud';

const LEVEL_TEXT: Record<string, string> = { F: 'Full', E: 'Edit', V: 'View', O: 'Own', '-': '—' };

export default function Users() {
  const { can, staff: me, refresh } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [perms, setPerms] = useState<Row[]>([]);
  const [artists, setArtists] = useState<Row[]>([]);
  const [editing, setEditing] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const editable = can('users', 3);
  const isSuper = can('users', 4);

  const load = async () => {
    const [s, p, a] = await Promise.all([
      supabase.from('staff').select('*').order('created_at'),
      supabase.from('role_permissions').select('*').order('area'),
      supabase.from('artists').select('id,name,user_id').order('name'),
    ]);
    setRows((s.data as Row[]) ?? []); setPerms((p.data as Row[]) ?? []); setArtists((a.data as Row[]) ?? []);
  };
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!editing) return;
    setErr(null);
    const { error } = await supabase.from('staff').update({ name: editing.name, roles: editing.roles, active: editing.active, notify_new_enquiries: editing.notify_new_enquiries, notify_daily_digest: editing.notify_daily_digest }).eq('id', editing.id);
    if (error) { setErr(errorText(error)); return; }
    if (can('artists', 3)) {
      // link / unlink artist profile
      const current = artists.find((a) => a.user_id === editing.id);
      if ((current?.id ?? '') !== (editing.artist_id ?? '')) {
        if (current) await supabase.from('artists').update({ user_id: null }).eq('id', current.id);
        if (editing.artist_id) await supabase.from('artists').update({ user_id: editing.id }).eq('id', editing.artist_id);
      }
    }
    setEditing(null); await load();
    if (editing.id === me?.id) await refresh();
  };

  const areas = Array.from(new Set(perms.map((p) => p.area)));
  const levelOf = (role: string, area: string) => perms.find((p) => p.role === role && p.area === area)?.level ?? '-';

  return (
    <div>
      <div className="a-top"><h1>Team & access</h1></div>
      <div className="notice" style={{ maxWidth: 760 }}>
        To add someone, ask them to open <strong>{window.location.origin}/admin</strong> and create an account with their email. They appear here with no access until you give them a role.
      </div>
      {err && <div className="error">{err}</div>}
      <div className="table-wrap" style={{ marginTop: 16 }}>
        <table className="t">
          <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th><th>Last login</th>{editable && <th />}</tr></thead>
          <tbody>{(rows ?? []).map((r) => (
            <tr key={r.id}>
              <td><strong>{r.name || '—'}</strong>{r.id === me?.id && <span className="small muted"> (you)</span>}</td>
              <td>{r.email}</td>
              <td>{r.roles.length ? r.roles.map((x: Role) => <Badge key={x}>{ROLE_LABEL[x] ?? x}</Badge>) : <span className="muted">No access yet</span>}</td>
              <td><Badge kind={r.active ? 'on' : 'off'}>{r.active ? 'Active' : 'Disabled'}</Badge>{r.active && r.notify_new_enquiries !== false && <span className="small muted" style={{ display: 'block', marginTop: 4 }}>Gets enquiry emails</span>}{r.active && r.notify_daily_digest !== false && <span className="small muted" style={{ display: 'block' }}>Gets the morning summary</span>}</td>
              <td>{r.last_login ? formatDateTime(r.last_login) : '—'}</td>
              {editable && <td><button className="btn ghost small" onClick={() => setEditing({ ...r, artist_id: artists.find((a) => a.user_id === r.id)?.id ?? '' })}>Edit</button></td>}
            </tr>
          ))}</tbody>
        </table>
      </div>

      <h2 style={{ marginTop: 32 }}>What each role can do</h2>
      <p className="small muted">Full = create, edit, delete and approve · Edit = create and edit · View = read only · Own = only their own bookings and calendar.</p>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Area</th>{ROLES.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
          <tbody>{areas.map((a) => (
            <tr key={a}><td style={{ textTransform: 'capitalize' }}>{a}</td>{ROLES.map((r) => <td key={r}>{LEVEL_TEXT[levelOf(r, a)]}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>

      {editing && (
        <Modal title={editing.email} onClose={() => setEditing(null)} footer={<button className="btn small" onClick={save}>Save</button>}>
          <div className="a-form">
            <div className="field"><label>Name</label><input className="input" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="field">
              <label>Roles</label>
              {ROLES.map((r) => {
                const locked = (r === 'super_admin' && !isSuper) || (editing.id === me?.id && !isSuper);
                return (
                  <label key={r} className="check">
                    <input type="checkbox" disabled={locked} checked={editing.roles.includes(r)}
                      onChange={(e) => setEditing({ ...editing, roles: e.target.checked ? [...editing.roles, r] : editing.roles.filter((x: string) => x !== r) })} />
                    {ROLE_LABEL[r]}
                  </label>
                );
              })}
            </div>
            {editing.roles.includes('makeup_artist') && can('artists', 3) && (
              <div className="field"><label>Linked artist profile</label>
                <select className="select" value={editing.artist_id} onChange={(e) => setEditing({ ...editing, artist_id: e.target.value })}>
                  <option value="">Not linked</option>
                  {artists.filter((a) => !a.user_id || a.user_id === editing.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <span className="hint">An artist only sees bookings they are assigned to through this link.</span>
              </div>
            )}
            <div className="row"><Toggle checked={!!editing.active} disabled={editing.id === me?.id} onChange={(v) => setEditing({ ...editing, active: v })} label="Active" /> <span>Active</span></div>
            <div className="row"><Toggle checked={editing.notify_new_enquiries !== false} onChange={(v) => setEditing({ ...editing, notify_new_enquiries: v })} label="Email me new enquiries" /> <span>Email new website enquiries</span></div>
            <div className="row"><Toggle checked={editing.notify_daily_digest !== false} onChange={(v) => setEditing({ ...editing, notify_daily_digest: v })} label="Morning summary" /> <span>Morning summary of tasks, payments and supplies due <span className="muted small">(only on days with something due)</span></span></div>
            <span className="hint">Sent only to active people whose role can see enquiries.</span>
          </div>
        </Modal>
      )}
    </div>
  );
}
