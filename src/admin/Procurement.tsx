import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { formatDate, formatMoney, todayISO } from '../lib/format';
import { ASkel, Badge, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';
import { addDays, COST_CATEGORY_LABEL, COST_STATUS_LABEL, DueChip, n } from './ops';

export const planned = (c: Row) => n(c.qty) * n(c.unit_cost);
/** What a line will cost: the actual once known, otherwise the plan. Lines not needed cost nothing. */
export const expected = (c: Row) => (c.status === 'not_needed' ? 0 : c.actual_cost != null ? n(c.actual_cost) : planned(c));

export function costTotals(rows: Row[]) {
  const live = rows.filter((c) => c.status !== 'not_needed');
  return {
    planned: live.reduce((s, c) => s + planned(c), 0),
    actual: live.reduce((s, c) => s + n(c.actual_cost), 0),
    expected: live.reduce((s, c) => s + expected(c), 0),
    open: live.filter((c) => c.status === 'to_buy' || c.status === 'ordered').length,
  };
}

function useSupplies() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { supabase.from('supply_items').select('*').eq('active', true).order('name').then(({ data }) => setRows((data as Row[]) ?? [])); }, []);
  return rows;
}

/** Add or edit a planned cost; picking from the catalogue fills in the usual price and vendor. */
function CostEditor({ cost, booking, status, onClose, onSaved }: { cost: Row | null; booking: Row; status?: string; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const supplies = useSupplies();
  const today = todayISO();
  const defaultNeed = booking.event_date ? (addDays(booking.event_date, -2) < today ? booking.event_date : addDays(booking.event_date, -2)) : null;
  const [f, setF] = useState<Row>(() => cost
    ? { ...cost, status: status ?? cost.status, actual_cost: status === 'bought' && cost.actual_cost == null ? planned(cost) || '' : cost.actual_cost }
    : { description: '', category: 'makeup_products', qty: 1, unit_cost: '', actual_cost: '', status: 'to_buy', needed_by: defaultNeed, vendor: '', notes: '', supply_item_id: null });
  const [err, setErr] = useState<string | null>(null);
  const pick = (id: string) => {
    const s = supplies.find((x) => x.id === id);
    if (!s) { setF({ ...f, supply_item_id: null }); return; }
    setF({ ...f, supply_item_id: s.id, description: s.name, category: s.category, unit_cost: s.default_cost ?? '', vendor: s.vendor ?? '' });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const row = {
      description: String(f.description).trim(), category: f.category, qty: Number(f.qty) || 1,
      unit_cost: f.unit_cost === '' || f.unit_cost == null ? null : Number(f.unit_cost),
      actual_cost: f.actual_cost === '' || f.actual_cost == null ? null : Number(f.actual_cost),
      status: f.status, needed_by: f.needed_by || null, vendor: f.vendor || null, notes: f.notes || null, supply_item_id: f.supply_item_id || null,
    };
    const { error } = cost ? await supabase.from('booking_costs').update(row).eq('id', cost.id)
      : await supabase.from('booking_costs').insert({ ...row, booking_id: booking.id });
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  const remove = async () => {
    if (!cost || !window.confirm(`Remove “${cost.description}” from this booking's plan?`)) return;
    const { error } = await supabase.from('booking_costs').delete().eq('id', cost.id);
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  const plan = n(f.qty) * n(f.unit_cost);
  return (
    <Modal title={status === 'bought' ? `Bought: ${cost?.description}` : cost ? 'Edit item' : 'Plan an item or cost'} onClose={onClose}>
      <form className="a-form" onSubmit={save}>
        {err && <div className="error">{err}</div>}
        {!cost && supplies.length > 0 && (
          <div className="field"><label htmlFor="c-cat">From the supplies catalogue</label>
            <select id="c-cat" className="select" value={f.supply_item_id ?? ''} onChange={(e) => pick(e.target.value)}>
              <option value="">Something else…</option>{supplies.map((s) => <option key={s.id} value={s.id}>{s.name}{s.default_cost != null ? ` · ${formatMoney(s.default_cost)}` : ''}</option>)}
            </select>
          </div>
        )}
        {status !== 'bought' && (
          <>
            <div className="field"><label htmlFor="c-desc">Item or cost *</label><input id="c-desc" className="input" required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. HD foundation, cab to venue, assistant" /></div>
            <div className="a-form-2">
              <div className="field"><label htmlFor="c-type">Category</label>
                <select id="c-type" className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(COST_CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <div className="field"><label htmlFor="c-vendor">Vendor / shop</label><input id="c-vendor" className="input" value={f.vendor ?? ''} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></div>
            </div>
            <div className="a-form-3">
              <div className="field"><label htmlFor="c-qty">Quantity</label><input id="c-qty" className="input" type="number" min="0.01" step="any" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></div>
              <div className="field"><label htmlFor="c-unit">Planned cost each (₹)</label><input id="c-unit" className="input" type="number" min="0" value={f.unit_cost ?? ''} onChange={(e) => setF({ ...f, unit_cost: e.target.value })} /></div>
              <div className="field"><label htmlFor="c-need">Needed by</label><input id="c-need" className="input" type="date" value={f.needed_by ?? ''} onChange={(e) => setF({ ...f, needed_by: e.target.value || null })} /></div>
            </div>
            {plan > 0 && <p className="hint" style={{ margin: 0 }}>Planned total {formatMoney(plan)}</p>}
            <div className="field"><label htmlFor="c-status">Status</label>
              <select id="c-status" className="select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(COST_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
          </>
        )}
        {(f.status === 'bought' || cost?.actual_cost != null) && (
          <div className="field"><label htmlFor="c-act">Actual cost, total (₹)</label><input id="c-act" className="input" type="number" min="0" autoFocus={status === 'bought'} value={f.actual_cost ?? ''} onChange={(e) => setF({ ...f, actual_cost: e.target.value })} />
            <span className="hint">What was actually spent on this line. Leave blank if it came from existing stock.</span></div>
        )}
        {status !== 'bought' && <div className="field"><label htmlFor="c-notes">Notes</label><input id="c-notes" className="input" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Shade, size, brand…" /></div>}
        <div className="row">
          <button className="btn small" type="submit">{status === 'bought' ? 'Mark bought' : cost ? 'Save' : 'Add to plan'}</button>
          {cost && !status && can('procurement', 3) && <button className="btn danger small" type="button" onClick={remove}><Icon name="trash" size={16} />Remove</button>}
        </div>
      </form>
    </Modal>
  );
}

function CostStatus({ c, onChange, onBought }: { c: Row; onChange: () => void; onBought: (c: Row) => void }) {
  const { can } = useAuth();
  const [err, setErr] = useState<string | null>(null);
  if (!can('procurement', 3)) return <Badge kind={`c-${c.status}`}>{COST_STATUS_LABEL[c.status]}</Badge>;
  const set = async (status: string) => {
    if (status === 'bought') { onBought(c); return; }
    setErr(null);
    const { error } = await supabase.from('booking_costs').update({ status }).eq('id', c.id);
    if (error) setErr(errorText(error)); else onChange();
  };
  return (
    <>
      <select className={`select cost-status s-${c.status}`} value={c.status} onChange={(e) => void set(e.target.value)} aria-label={`Status of ${c.description}`}>
        {Object.entries(COST_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {err && <span className="error small">{err}</span>}
    </>
  );
}

/** Products and costs planned for one booking, against what was actually spent. */
export function CostPanel({ booking, rows, onChange, showMargin }: { booking: Row; rows: Row[] | null; onChange: () => void; showMargin: boolean }) {
  const { can } = useAuth();
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const [bought, setBought] = useState<Row | null>(null);
  if (!can('procurement', 1)) return null;
  const manage = can('procurement', 3);
  const list = rows ?? [];
  const t = costTotals(list);
  const margin = n(booking.quoted_amount) - t.expected;
  const byCat = Object.keys(COST_CATEGORY_LABEL).map((k) => ({ k, items: list.filter((c) => c.category === k) })).filter((g) => g.items.length);
  return (
    <div className="a-panel">
      <h3 className="a-h3"><Icon name="cart" size={18} />Supplies & costs<Help>Plan the products and other costs for this booking (travel, an assistant, food), then record what each one actually cost. Items still to buy appear on the shopping list and in the morning email.</Help>
        {manage && <button className="btn ghost small a-h3-act" onClick={() => setEdit(null)}><Icon name="plus" size={15} />Add</button>}
      </h3>
      {rows === null ? <ASkel rows={2} /> : list.length === 0 ? <p className="a-quiet">Nothing planned yet.{manage ? ' Add the products to buy and any other costs.' : ''}</p> : (
        <>
          <div className="money-strip">
            <div><span>Planned</span><b>{formatMoney(t.planned)}</b></div>
            <div><span>Spent</span><b>{formatMoney(t.actual)}</b></div>
            {showMargin && n(booking.quoted_amount) > 0 && <div><span>Margin<Help>Quote less what the costs will come to (actual where known, otherwise planned).</Help></span><b className={margin < 0 ? 'is-bad' : 'is-ok'}>{formatMoney(margin)}</b></div>}
          </div>
          {byCat.map((g) => (
            <div key={g.k} className="cost-group">
              <h4>{COST_CATEGORY_LABEL[g.k]}</h4>
              <ul className="cost-list">
                {g.items.map((c) => (
                  <li key={c.id} className={`cost is-${c.status}`}>
                    <div className="cost-main">
                      <span>{manage ? <button type="button" className="link-btn" onClick={() => setEdit(c)}>{c.description}</button> : c.description}{n(c.qty) !== 1 && <span className="muted"> × {n(c.qty)}</span>}</span>
                      <span className="small muted">{[c.vendor, c.notes].filter(Boolean).join(' · ') || ' '}</span>
                    </div>
                    <span className="cost-money">
                      {c.actual_cost != null ? <><b>{formatMoney(n(c.actual_cost))}</b>{planned(c) > 0 && n(c.actual_cost) !== planned(c) && <s className="muted small">{formatMoney(planned(c))}</s>}</>
                        : planned(c) > 0 ? <span className="muted">{formatMoney(planned(c))}</span> : <span className="muted">—</span>}
                    </span>
                    {(c.status === 'to_buy' || c.status === 'ordered') && <DueChip date={c.needed_by} />}
                    <CostStatus c={c} onChange={onChange} onBought={setBought} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
      {edit !== undefined && <CostEditor cost={edit} booking={booking} onClose={() => setEdit(undefined)} onSaved={onChange} />}
      {bought && <CostEditor cost={bought} booking={booking} status="bought" onClose={() => setBought(null)} onSaved={onChange} />}
    </div>
  );
}

/** Shopping list: everything still to buy for open bookings, by date or by shop. */
export function ProcurementPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [group, setGroup] = useState<'date' | 'vendor'>('date');
  const [show, setShow] = useState('open');
  const [bought, setBought] = useState<Row | null>(null);
  const load = useCallback(async () => {
    let q = supabase.from('booking_costs').select('*, booking:bookings!inner(id,reference,event_date,status,closed_at,quoted_amount)')
      .neq('booking.status', 'cancelled').is('booking.closed_at', null).limit(2000);
    q = show === 'open' ? q.in('status', ['to_buy', 'ordered']) : q.eq('status', show);
    const { data, error } = await q;
    if (error) setErr(errorText(error));
    setRows((data as Row[]) ?? []);
  }, [show]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const list = [...(rows ?? [])].sort((a, b) => (a.needed_by ?? a.booking?.event_date ?? '9999').localeCompare(b.needed_by ?? b.booking?.event_date ?? '9999'));
    const keyOf = (c: Row) => (group === 'vendor' ? c.vendor?.trim() || 'No vendor set' : c.needed_by ?? '');
    const map = new Map<string, Row[]>();
    list.forEach((c) => map.set(keyOf(c), [...(map.get(keyOf(c)) ?? []), c]));
    return [...map.entries()].sort((a, b) => (group === 'vendor' ? a[0].localeCompare(b[0]) : 0)).map(([key, items]) => ({ key, items }));
  }, [rows, group]);
  const total = (rows ?? []).reduce((s, c) => s + expected(c), 0);
  const bookingFor = bought ? bought.booking as Row : null;

  return (
    <div>
      <div className="a-top">
        <h1>Shopping list</h1>{rows && <span className="a-count" key={rows.length}>{rows.length}</span>}<span className="spacer" />
        <select className="select" style={{ maxWidth: 150, minHeight: 38 }} value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show">
          <option value="open">Still to get</option><option value="to_buy">To buy</option><option value="ordered">Ordered</option><option value="bought">Bought</option>
        </select>
        <div className="seg" role="group" aria-label="Group by">
          <button className={group === 'date' ? 'on' : ''} onClick={() => setGroup('date')}>By date</button>
          <button className={group === 'vendor' ? 'on' : ''} onClick={() => setGroup('vendor')}>By shop</button>
        </div>
      </div>
      <p className="a-lead">Products and costs planned on open bookings. Plan them on each booking's page; mark them ordered or bought here.{rows && rows.length > 0 ? ` These come to about ${formatMoney(total)}.` : ''}</p>
      {err && <div className="error">{err}</div>}
      {rows === null ? <ASkel /> : rows.length === 0 ? <Empty icon="cart">{show === 'open' ? 'Nothing to buy. Items planned on a booking appear here until they are bought.' : 'Nothing here.'}</Empty> : groups.map((g) => (
        <section key={g.key} className="a-panel">
          <h3 className="a-h3">{group === 'vendor' ? g.key : g.key ? <>Needed by {formatDate(g.key, { weekday: 'short', day: 'numeric', month: 'short' })} <DueChip date={g.key} done={show === 'bought'} /></> : 'No date set'}
            <span className="a-count-sm">{g.items.length}</span></h3>
          <ul className="cost-list">
            {g.items.map((c) => (
              <li key={c.id} className={`cost is-${c.status}`}>
                <div className="cost-main">
                  <span>{c.description}{n(c.qty) !== 1 && <span className="muted"> × {n(c.qty)}</span>}</span>
                  <span className="small muted"><Link className="link" to={`/admin/bookings/${c.booking.id}`}>{c.booking.reference}</Link>{c.booking.event_date ? ` · event ${formatDate(c.booking.event_date, { day: 'numeric', month: 'short' })}` : ''} · {COST_CATEGORY_LABEL[c.category]}{group === 'date' && c.vendor ? ` · ${c.vendor}` : ''}{c.notes ? ` · ${c.notes}` : ''}</span>
                </div>
                <span className="cost-money">{expected(c) > 0 ? formatMoney(expected(c)) : <span className="muted">—</span>}</span>
                <CostStatus c={c} onChange={load} onBought={setBought} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {bought && bookingFor && <CostEditor cost={bought} booking={bookingFor} status="bought" onClose={() => setBought(null)} onSaved={load} />}
    </div>
  );
}
