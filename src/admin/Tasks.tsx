import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatDate, todayISO } from '../lib/format';
import { ASkel, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';
import { addDays, DONE_WHEN_LABEL, DueChip, TASK_KIND_LABEL, useTeam } from './ops';

const SELECT = '*, booking:bookings(id,reference,event_date,status,closed_at), enquiry:enquiries(id,reference,status)';

const byDue = (a: Row, b: Row) => (a.due_date ?? '9999') .localeCompare(b.due_date ?? '9999') || String(a.title).localeCompare(String(b.title));

/** Tick box, title and details for one task. */
function TaskRow({ t, team, showContext, onToggle, onEdit }: { t: Row; team: Row[]; showContext?: boolean; onToggle: (t: Row) => void; onEdit?: (t: Row) => void }) {
  const { staff } = useAuth();
  const who = team.find((s) => s.id === t.assignee)?.name;
  const done = t.status !== 'open';
  const ctx = t.booking ?? t.enquiry;
  return (
    <li className={`task ${done ? 'is-done' : ''} ${t.status === 'skipped' ? 'is-skipped' : ''}`}>
      <button type="button" className="task-tick" onClick={() => onToggle(t)} aria-pressed={done}
        aria-label={done ? `Reopen “${t.title}”` : `Mark “${t.title}” done`}>
        {done && <Icon name={t.status === 'skipped' ? 'minus' : 'check'} size={14} />}
      </button>
      <div className="task-main">
        <span className="task-title">{onEdit ? <button type="button" className="link-btn" onClick={() => onEdit(t)}>{t.title}</button> : t.title}</span>
        <span className="task-meta">
          {showContext && ctx && <Link className="link" to={t.booking ? `/admin/bookings/${ctx.id}` : `/admin/enquiries/${ctx.id}`}>{ctx.reference}</Link>}
          <span>{t.assignee ? (t.assignee === staff?.id ? 'You' : who ?? 'Assigned') : <span className="a-flag">Not assigned</span>}</span>
          {t.kind !== 'general' && <span>{TASK_KIND_LABEL[t.kind]}</span>}
          {t.done_when && !done && <span title={DONE_WHEN_LABEL[t.done_when]}>Automatic</span>}
          {done && t.done_at && <span>{t.status === 'skipped' ? 'Skipped' : 'Done'} {formatDate(t.done_at, { day: 'numeric', month: 'short' })}</span>}
        </span>
        {t.notes && !done && <span className="task-notes">{t.notes}</span>}
      </div>
      <DueChip date={t.due_date} done={done} />
    </li>
  );
}

/** Add or edit a task. */
export function TaskEditor({ task, bookingId, enquiryId, defaultDue, onClose, onSaved }: {
  task?: Row | null; bookingId?: string; enquiryId?: string; defaultDue?: string; onClose: () => void; onSaved: () => void;
}) {
  const { staff, can } = useAuth();
  const team = useTeam();
  const [f, setF] = useState<Row>(() => task ?? { title: '', notes: '', kind: 'general', assignee: staff?.id ?? null, due_date: defaultDue ?? todayISO() });
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const row = { title: String(f.title ?? '').trim(), notes: f.notes || null, kind: f.kind, assignee: f.assignee || null, due_date: f.due_date || null };
    const { error } = task
      ? await supabase.from('tasks').update(row).eq('id', task.id)
      : await supabase.from('tasks').insert({ ...row, booking_id: bookingId ?? null, enquiry_id: enquiryId ?? null });
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  const remove = async () => {
    if (!task || !window.confirm(`Delete the task “${task.title}”?`)) return;
    const { error } = await supabase.from('tasks').delete().eq('id', task.id);
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  return (
    <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <form className="a-form" onSubmit={save}>
        {err && <div className="error">{err}</div>}
        <div className="field"><label htmlFor="t-title">Task *</label><input id="t-title" className="input" required autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="a-form-2">
          <div className="field"><label htmlFor="t-who">Assigned to</label>
            <select id="t-who" className="select" value={f.assignee ?? ''} onChange={(e) => setF({ ...f, assignee: e.target.value || null })}>
              <option value="">Not assigned</option>{team.map((s) => <option key={s.id} value={s.id}>{s.id === staff?.id ? `${s.name} (you)` : s.name}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="t-due">Due</label><input id="t-due" className="input" type="date" value={f.due_date ?? ''} onChange={(e) => setF({ ...f, due_date: e.target.value || null })} /></div>
        </div>
        <div className="field"><label htmlFor="t-kind">Type</label>
          <select id="t-kind" className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            {Object.entries(TASK_KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="t-notes">Notes</label><textarea id="t-notes" className="textarea" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        {task?.done_when && <p className="hint">{DONE_WHEN_LABEL[task.done_when]}.</p>}
        <div className="row">
          <button className="btn small" type="submit">{task ? 'Save task' : 'Add task'}</button>
          {task && can('tasks', 3) && <button className="btn danger small" type="button" onClick={remove}><Icon name="trash" size={16} />Delete</button>}
        </div>
      </form>
    </Modal>
  );
}

function useToggle(reload: () => void, setErr: (s: string | null) => void) {
  return useCallback(async (t: Row) => {
    setErr(null);
    const { error } = await supabase.rpc('set_task_status', { p_task: t.id, p_status: t.status === 'open' ? 'done' : 'open' });
    if (error) setErr(errorText(error)); else reload();
  }, [reload, setErr]);
}

/** Tasks for one booking or enquiry, with quick add. */
export function TaskPanel({ bookingId, enquiryId, defaultDue }: { bookingId?: string; enquiryId?: string; defaultDue?: string }) {
  const { can } = useAuth();
  const team = useTeam();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const [showDone, setShowDone] = useState(false);
  const manage = can('tasks', 3);
  const load = useCallback(async () => {
    let q = supabase.from('tasks').select('*');
    q = bookingId ? q.eq('booking_id', bookingId) : q.eq('enquiry_id', enquiryId);
    const { data, error } = await q;
    if (error) setErr(errorText(error));
    setRows(((data as Row[]) ?? []).sort(byDue));
  }, [bookingId, enquiryId]);
  useEffect(() => { void load(); }, [load]);
  const toggle = useToggle(load, setErr);
  if (!can('tasks', 1)) return null;

  const open = (rows ?? []).filter((t) => t.status === 'open');
  const closed = (rows ?? []).filter((t) => t.status !== 'open');
  const hasStandard = (rows ?? []).some((t) => t.template_id);
  const addStandard = async () => {
    setErr(null);
    const { error } = await supabase.rpc('add_standard_tasks', { p_booking: bookingId });
    if (error) setErr(errorText(error)); else void load();
  };

  return (
    <div className="a-panel">
      <h3 className="a-h3"><Icon name="tasks" size={18} />Tasks
        {rows && rows.length > 0 && <span className="a-count-sm">{closed.length}/{rows.length}</span>}
        <Help>Each task has a person and a due date. Overdue and due-today tasks appear on the dashboard and in the morning email.{bookingId ? ' Standard tasks are added when the booking is created and follow the event date if it moves.' : ''}</Help>
        {manage && <button className="btn ghost small a-h3-act" onClick={() => setEdit(null)}><Icon name="plus" size={15} />Add</button>}
      </h3>
      {err && <div className="error">{err}</div>}
      {rows === null ? <ASkel rows={3} /> : rows.length === 0 ? (
        <p className="a-quiet">No tasks yet.{bookingId && manage ? ' Add the standard ones, or your own.' : ''}</p>
      ) : (
        <ul className="task-list">
          {open.map((t) => <TaskRow key={t.id} t={t} team={team} onToggle={toggle} onEdit={manage ? setEdit : undefined} />)}
          {open.length === 0 && <li className="a-quiet">Everything here is done.</li>}
          {showDone && closed.map((t) => <TaskRow key={t.id} t={t} team={team} onToggle={toggle} onEdit={manage ? setEdit : undefined} />)}
        </ul>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        {closed.length > 0 && <button className="btn ghost small" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide finished' : `Show ${closed.length} finished`}</button>}
        {bookingId && manage && !hasStandard && rows !== null && <button className="btn ghost small" onClick={addStandard}><Icon name="layers" size={15} />Add standard tasks</button>}
      </div>
      {edit !== undefined && <TaskEditor task={edit} bookingId={bookingId} enquiryId={enquiryId} defaultDue={defaultDue} onClose={() => setEdit(undefined)} onSaved={load} />}
    </div>
  );
}

const BUCKETS = [
  { key: 'late', label: 'Overdue' }, { key: 'today', label: 'Today' }, { key: 'week', label: 'Next 7 days' },
  { key: 'later', label: 'Later' }, { key: 'none', label: 'No due date' },
];
function bucketOf(d: string | null, today: string) {
  if (!d) return 'none';
  if (d < today) return 'late';
  if (d === today) return 'today';
  return d <= addDays(today, 7) ? 'week' : 'later';
}

/** All tasks: mine by default, grouped by when they are due. */
export function TaskList() {
  const { can, staff } = useAuth();
  const team = useTeam();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useState('me');
  const [status, setStatus] = useState('open');
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const seeAll = can('tasks', 2);
  const manage = can('tasks', 3);
  const today = todayISO();

  const load = useCallback(async () => {
    let q = supabase.from('tasks').select(SELECT).order('due_date', { ascending: true, nullsFirst: false }).limit(1000);
    if (status === 'open') q = q.eq('status', 'open');
    else q = q.neq('status', 'open').gte('updated_at', new Date(Date.now() - 60 * 86400000).toISOString());
    const { data, error } = await q;
    if (error) setErr(errorText(error));
    // Tasks on cancelled or closed bookings are no longer actionable.
    setRows(((data as Row[]) ?? []).filter((t) => status !== 'open' || !t.booking || (t.booking.status !== 'cancelled' && !t.booking.closed_at)));
  }, [status]);
  useEffect(() => { void load(); }, [load]);
  const toggle = useToggle(load, setErr);

  const filtered = useMemo(() => (rows ?? []).filter((t) => {
    if (who === 'me') return t.assignee === staff?.id;
    if (who === 'none') return !t.assignee;
    if (who !== 'all') return t.assignee === who;
    return true;
  }), [rows, who, staff]);
  const groups = useMemo(() => {
    if (status !== 'open') return [{ key: 'done', label: 'Finished in the last 60 days', items: [...filtered].sort((a, b) => String(b.done_at).localeCompare(String(a.done_at))) }];
    return BUCKETS.map((b) => ({ ...b, items: filtered.filter((t) => bucketOf(t.due_date, today) === b.key) })).filter((g) => g.items.length);
  }, [filtered, status, today]);

  return (
    <div>
      <div className="a-top">
        <h1>Tasks</h1>{rows && <span className="a-count" key={filtered.length}>{filtered.length}</span>}<span className="spacer" />
        {seeAll && (
          <select className="select" style={{ maxWidth: 190, minHeight: 38 }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Whose tasks">
            <option value="me">My tasks</option><option value="all">Everyone</option><option value="none">Not assigned</option>
            {team.filter((s) => s.id !== staff?.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <select className="select" style={{ maxWidth: 140, minHeight: 38 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="open">To do</option><option value="done">Finished</option>
        </select>
        {manage && <button className="btn small" onClick={() => setEdit(null)}><Icon name="plus" size={16} />New task</button>}
      </div>
      <p className="a-lead">Tasks from every booking and enquiry, and ones of your own. Tick one off when it's done; the automatic ones tick themselves.</p>
      {err && <div className="error">{err}</div>}
      {rows === null ? <ASkel /> : groups.length === 0 ? (
        <Empty icon="tasks">{status === 'open' ? (who === 'me' ? 'Nothing on your list. Tasks assigned to you appear here.' : 'No open tasks here.') : 'Nothing finished in the last 60 days.'}</Empty>
      ) : groups.map((g) => (
        <section key={g.key} className={`a-panel task-group is-${g.key}`}>
          <h3 className="a-h3">{g.label}<span className="a-count-sm">{g.items.length}</span></h3>
          <ul className="task-list">{g.items.map((t) => <TaskRow key={t.id} t={t} team={team} showContext onToggle={toggle} onEdit={manage ? setEdit : undefined} />)}</ul>
        </section>
      ))}
      {edit !== undefined && <TaskEditor task={edit} onClose={() => setEdit(undefined)} onSaved={load} />}
    </div>
  );
}

/** The signed-in person's open tasks due by tomorrow (dashboard). */
export function MyTasksPanel() {
  const { staff } = useAuth();
  const team = useTeam();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!staff) return;
    const { data } = await supabase.from('tasks').select(SELECT).eq('status', 'open').eq('assignee', staff.id)
      .lte('due_date', addDays(todayISO(), 1)).order('due_date').limit(30);
    setRows(((data as Row[]) ?? []).filter((t) => !t.booking || (t.booking.status !== 'cancelled' && !t.booking.closed_at)).slice(0, 8));
  }, [staff]);
  useEffect(() => { void load(); }, [load]);
  const toggle = useToggle(load, setErr);
  return (
    <section className="a-panel">
      <h3 className="a-h3"><Icon name="tasks" size={18} />Your tasks<Link to="/admin/tasks" className="a-more-link">All tasks <Icon name="chevR" size={14} /></Link></h3>
      {err && <div className="error">{err}</div>}
      {rows === null ? <ASkel rows={3} /> : rows.length === 0 ? <p className="a-quiet">Nothing due today or tomorrow.</p> : (
        <ul className="task-list">{rows.map((t) => <TaskRow key={t.id} t={t} team={team} showContext onToggle={toggle} />)}</ul>
      )}
    </section>
  );
}
