import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatDateTime, formatMoney, slugify } from '../lib/format';
import { Empty, Help, Icon } from '../components/ui';

export type FieldType = 'text' | 'textarea' | 'markdown' | 'number' | 'money' | 'bool' | 'select' | 'image' | 'images' | 'list' | 'json' | 'faq' | 'date' | 'datetime' | 'ref' | 'slug';

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  ref?: { table: string; label: string; filter?: (q: any) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  help?: string;
  required?: boolean;
  /** Only editable with this permission (e.g. prices) */
  perm?: { area: string; min: number };
  from?: string; // slug source field
  full?: boolean;
}

export interface Column {
  key: string;
  label: string;
  render?: (row: Row, refs: RefMaps) => ReactNode;
}

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type RefMaps = Record<string, Record<string, string>>;

export interface CrudConfig {
  table: string;
  title: string;
  singular: string;
  area: string;
  description?: ReactNode;
  orderBy?: { column: string; ascending?: boolean }[];
  columns: Column[];
  fields: Field[];
  defaults?: Row;
  keyField?: string;
  canCreate?: boolean;
  canDelete?: boolean;
  filter?: { field: string; options: { value: string; label: string }[] };
  banner?: ReactNode;
}

export async function uploadMedia(file: File, folder: string): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(path, file, { cacheControl: '31536000', upsert: false, contentType: file.type });
  if (error) throw error;
  return supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
}

function useRefMaps(fields: Field[]): [RefMaps, Record<string, { value: string; label: string }[]>] {
  const [maps, setMaps] = useState<RefMaps>({});
  const [opts, setOpts] = useState<Record<string, { value: string; label: string }[]>>({});
  useEffect(() => {
    fields.filter((f) => f.type === 'ref' && f.ref).forEach(async (f) => {
      let q = supabase.from(f.ref!.table).select(`id,${f.ref!.label}`);
      if (f.ref!.filter) q = f.ref!.filter(q);
      const { data } = await q;
      const list = ((data as Row[]) ?? []).map((r) => ({ value: r.id as string, label: String(r[f.ref!.label] ?? r.id) }));
      setOpts((o) => ({ ...o, [f.name]: list }));
      setMaps((m) => ({ ...m, [f.name]: Object.fromEntries(list.map((l) => [l.value, l.label])) }));
    });
  }, [fields]);
  return [maps, opts];
}

export function Badge({ children, kind }: { children: ReactNode; kind?: string }) {
  return <span className={`badge ${kind ?? ''}`}>{children}</span>;
}

/** Skeleton rows while an admin list loads. */
export function ASkel({ rows = 5 }: { rows?: number }) {
  return (
    <div className="a-skel" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <span key={i} className="sk" style={{ '--i': i } as CSSProperties} />)}
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <label className="toggle" aria-label={label}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function FieldInput({ field, value, onChange, refOptions, folder, disabled }: { field: Field; value: any; onChange: (v: any) => void; refOptions?: { value: string; label: string }[]; folder: string; disabled?: boolean }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = `f-${field.name}`;
  const upload = async (files: FileList | null, multi: boolean) => {
    if (!files?.length) return;
    setUploading(true); setErr(null);
    try {
      const urls: string[] = [];
      for (const f of Array.from(files)) urls.push(await uploadMedia(f, folder));
      onChange(multi ? [...((value as string[]) ?? []), ...urls] : urls[0]);
    } catch (e) { setErr(errorText(e)); }
    setUploading(false);
  };
  let input: ReactNode;
  switch (field.type) {
    case 'textarea': case 'markdown':
      input = <textarea id={id} className="textarea" style={{ minHeight: field.type === 'markdown' ? 220 : 90 }} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />; break;
    case 'number': case 'money':
      input = <input id={id} className="input" type="number" step={field.type === 'money' ? '1' : 'any'} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} placeholder={field.type === 'money' ? 'Blank = Price on enquiry' : ''} />; break;
    case 'bool':
      input = <div><Toggle checked={Boolean(value)} disabled={disabled} onChange={onChange} label={field.label} /></div>; break;
    case 'select':
      input = <select id={id} className="select" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>{!field.required && <option value="">—</option>}{field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>; break;
    case 'ref':
      input = <select id={id} className="select" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}><option value="">—</option>{refOptions?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>; break;
    case 'date':
      input = <input id={id} className="input" type="date" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />; break;
    case 'datetime':
      input = <input id={id} className="input" type="datetime-local" value={value ? String(value).slice(0, 16) : ''} disabled={disabled} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />; break;
    case 'list':
      input = <textarea id={id} className="textarea" value={((value as string[]) ?? []).join('\n')} disabled={disabled} onChange={(e) => onChange(e.target.value.split('\n').map((s) => s.trimStart()).filter((s, i, a) => s || i === a.length - 1))} placeholder="One per line" />; break;
    case 'json':
      input = <JsonInput id={id} value={value} onChange={onChange} disabled={disabled} />; break;
    case 'faq':
      input = <FaqInput value={(value as { q: string; a: string }[]) ?? []} onChange={onChange} disabled={disabled} />; break;
    case 'image':
      input = (
        <div className="row">
          {value ? <img className="thumb" src={value} alt="" /> : <span className="thumb" />}
          <input type="file" accept="image/*" disabled={disabled || uploading} onChange={(e) => upload(e.target.files, false)} />
          {value && <button type="button" className="btn ghost small" onClick={() => onChange(null)}>Remove</button>}
          <input className="input" style={{ flexBasis: '100%' }} placeholder="…or paste an image URL" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />
        </div>
      ); break;
    case 'images':
      input = (
        <div>
          <div className="row">{((value as string[]) ?? []).map((u, i) => (
            <span key={u} style={{ position: 'relative' }}><img className="thumb" src={u} alt="" /><button type="button" className="x" style={{ position: 'absolute', top: -8, right: -6, fontSize: '1rem', background: '#fff' }} onClick={() => onChange((value as string[]).filter((_, j) => j !== i))} aria-label="Remove">×</button></span>
          ))}</div>
          <input type="file" accept="image/*" multiple disabled={disabled || uploading} onChange={(e) => upload(e.target.files, true)} style={{ marginTop: 8 }} />
        </div>
      ); break;
    case 'slug':
      input = <input id={id} className="input" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(slugify(e.target.value))} />; break;
    default:
      input = <input id={id} className="input" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className="field">
      <div className="label-row">
        <label htmlFor={id}>{field.label}{field.required && <span className="req" aria-hidden="true"> *</span>}</label>
        {field.help && <Help>{field.help}</Help>}
      </div>
      {input}
      {uploading && <span className="hint"><span className="spin" aria-hidden="true" /> Uploading</span>}
      {err && <span className="hint red">{err}</span>}
    </div>
  );
}

function JsonInput({ id, value, onChange, disabled }: { id: string; value: unknown; onChange: (v: unknown) => void; disabled?: boolean }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? {}, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <>
      <textarea id={id} className="textarea" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} value={text} disabled={disabled}
        onChange={(e) => { setText(e.target.value); try { onChange(JSON.parse(e.target.value || '{}')); setBad(false); } catch { setBad(true); } }} />
      {bad && <span className="hint red">Not valid JSON yet</span>}
    </>
  );
}

function FaqInput({ value, onChange, disabled }: { value: { q: string; a: string }[]; onChange: (v: { q: string; a: string }[]) => void; disabled?: boolean }) {
  return (
    <div className="stack">
      {value.map((f, i) => (
        <div key={i} className="a-panel" style={{ padding: 10 }}>
          <input className="input" placeholder="Question" value={f.q} disabled={disabled} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
          <textarea className="textarea" placeholder="Answer" style={{ marginTop: 6, minHeight: 60 }} value={f.a} disabled={disabled} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
          <button type="button" className="btn ghost small" style={{ marginTop: 6 }} onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn ghost small" disabled={disabled} onClick={() => onChange([...value, { q: '', a: '' }])}>Add question</button>
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head"><h2 style={{ margin: 0 }}>{title}</h2><button className="a-icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button></div>
        {children}
        {footer}
      </div>
    </div>
  );
}

export function cell(v: unknown): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
  if (typeof v === 'boolean') return v ? <Badge kind="on">Yes</Badge> : <Badge>No</Badge>;
  if (Array.isArray(v)) return v.length ? v.join(', ') : <span className="muted">—</span>;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v);
  return String(v);
}

export const moneyCell = (field: string) => (r: Row) => (r[field] == null ? <span className="muted">On enquiry</span> : formatMoney(r[field]));

export default function Crud({ config }: { config: CrudConfig }) {
  const { can } = useAuth();
  const canEdit = can(config.area, 3);
  const canDelete = (config.canDelete ?? true) && can(config.area, 4);
  const keyField = config.keyField ?? 'id';
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [filterVal, setFilterVal] = useState('');
  const [search, setSearch] = useState('');
  const [refMaps, refOptions] = useRefMaps(config.fields);

  const load = useCallback(async () => {
    let q = supabase.from(config.table).select('*');
    (config.orderBy ?? [{ column: 'sort_order', ascending: true }]).forEach((o) => { q = q.order(o.column, { ascending: o.ascending ?? true }); });
    const { data, error } = await q.limit(1000);
    if (error) setErr(error.message);
    setRows((data as Row[]) ?? []);
  }, [config]);
  useEffect(() => { setRows(null); setEditing(null); void load(); }, [load]);

  const visibleRows = useMemo(() => {
    let r = rows ?? [];
    if (config.filter && filterVal) r = r.filter((x) => String(x[config.filter!.field]) === filterVal);
    if (search) { const s = search.toLowerCase(); r = r.filter((x) => JSON.stringify(x).toLowerCase().includes(s)); }
    return r;
  }, [rows, filterVal, search, config.filter]);

  const startNew = () => { setIsNew(true); setEditing({ ...(config.defaults ?? {}) }); setErr(null); };
  const startEdit = (r: Row) => { setIsNew(false); setEditing({ ...r }); setErr(null); };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true); setErr(null);
    const payload: Row = {};
    config.fields.forEach((f) => {
      if (f.perm && !can(f.perm.area, f.perm.min)) return;
      let v = editing[f.name];
      if (f.type === 'list' && Array.isArray(v)) v = v.map((s: string) => s.trim()).filter(Boolean);
      if (f.type === 'slug' && !v && f.from && editing[f.from]) v = slugify(String(editing[f.from]));
      if (v !== undefined) payload[f.name] = v;
    });
    const res = isNew
      ? await supabase.from(config.table).insert(payload).select().single()
      : await supabase.from(config.table).update(payload).eq(keyField, editing[keyField]).select().single();
    setSaving(false);
    if (res.error) { setErr(errorText(res.error)); return; }
    setEditing(null);
    void load();
  };

  const remove = async () => {
    if (!editing || isNew) return;
    if (!window.confirm(`Delete this ${config.singular.toLowerCase()}? This cannot be undone.`)) return;
    const { error } = await supabase.from(config.table).delete().eq(keyField, editing[keyField]);
    if (error) { setErr(errorText(error)); return; }
    setEditing(null);
    void load();
  };

  const folder = config.table.replace(/_/g, '-');

  return (
    <div>
      <div className="a-top">
        <h1>{config.title}</h1>
        {rows !== null && <span className="a-count" key={visibleRows.length}>{visibleRows.length}</span>}
        <span className="spacer" />
        <input className="input" style={{ maxWidth: 220, minHeight: 38 }} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
        {config.filter && (
          <select className="select" style={{ maxWidth: 200, minHeight: 38 }} value={filterVal} onChange={(e) => setFilterVal(e.target.value)} aria-label="Filter">
            <option value="">All</option>{config.filter.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        {canEdit && (config.canCreate ?? true) && <button className="btn small" onClick={startNew}>Add {config.singular.toLowerCase()}</button>}
      </div>
      {config.banner}
      {config.description && <p className="muted" style={{ marginTop: -8 }}>{config.description}</p>}
      {err && !editing && <div className="error">{err}</div>}
      {rows === null ? <ASkel /> : visibleRows.length === 0 ? <Empty icon={search || filterVal ? 'search' : 'sparkle'}>{search || filterVal ? 'Nothing matches this search.' : 'Nothing here yet.'}</Empty> : (
        <>
          <div className="table-wrap responsive">
            <table className="t">
              <thead><tr>{config.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
              <tbody>
                {visibleRows.map((r) => (
                  <tr key={r[keyField]} className="click" onClick={() => startEdit(r)}>
                    {config.columns.map((c) => <td key={c.key}>{c.render ? c.render(r, refMaps) : cell(r[c.key])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cards-mobile">
            {visibleRows.map((r) => (
              <button key={r[keyField]} className="a-panel" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => startEdit(r)}>
                {config.columns.map((c, i) => (
                  <div key={c.key} style={i === 0 ? { fontWeight: 600, marginBottom: 4 } : { fontSize: '.85rem' }}>
                    {i > 0 && <span className="muted">{c.label}: </span>}{c.render ? c.render(r, refMaps) : cell(r[c.key])}
                  </div>
                ))}
              </button>
            ))}
          </div>
        </>
      )}

      {editing && (
        <Modal title={isNew ? `New ${config.singular.toLowerCase()}` : `Edit ${config.singular.toLowerCase()}`} onClose={() => setEditing(null)}>
          <form className="a-form" onSubmit={save}>
            {err && <div className="error">{err}</div>}
            {!canEdit && <div className="notice">You have view access only.</div>}
            {config.fields.map((f) => (
              <FieldInput key={f.name} field={f} value={editing[f.name]} folder={folder}
                disabled={!canEdit || Boolean(f.perm && !can(f.perm.area, f.perm.min))}
                refOptions={refOptions[f.name]}
                onChange={(v) => setEditing((cur) => ({ ...cur!, [f.name]: v }))} />
            ))}
            <div className="modal-foot">
              {canEdit && <button className="btn small" type="submit" disabled={saving}>{saving ? <><span className="spin" aria-hidden="true" /> Saving</> : <><Icon name="check" size={16} />Save</>}</button>}
              <button className="btn ghost small" type="button" onClick={() => setEditing(null)}>Cancel</button>
              <span className="spacer" />
              {canDelete && !isNew && <button className="btn danger small" type="button" onClick={remove}><Icon name="trash" size={16} />Delete</button>}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
