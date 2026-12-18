import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatMoney, todayISO, whatsappHref } from '../lib/format';
import { ASkel, Badge, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';
import { addDays, DueChip, n, PAYMENT_KIND_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from './ops';

export const paymentLabel = (p: Row) => p.label || PAYMENT_KIND_LABEL[p.kind] || 'Payment';

/** Quote, received, scheduled and balance for one booking. */
export function moneyOf(quoted: unknown, rows: Row[]) {
  const quote = n(quoted);
  const received = rows.filter((p) => p.status === 'paid').reduce((s, p) => s + n(p.amount), 0);
  const scheduled = rows.filter((p) => p.status === 'due').reduce((s, p) => s + n(p.amount), 0);
  const balance = quote - received;
  return { quote, received, scheduled, balance, unscheduled: Math.max(0, balance - scheduled) };
}

/** A prefilled WhatsApp reminder for one payment. Staff read and send it themselves. */
function reminderHref(p: Row, booking: Row, customer: Row | null | undefined, dial?: string) {
  if (!customer) return '';
  const phone = customer.whatsapp_same === false && customer.whatsapp ? customer.whatsapp : customer.phone;
  const first = String(customer.name ?? '').trim().split(/\s+/)[0] ?? '';
  const due = p.due_date ? (p.due_date < todayISO() ? `was due on ${formatDate(p.due_date)}` : `is due on ${formatDate(p.due_date)}`) : 'is due';
  return whatsappHref(phone, dial, `Hi ${first}, a gentle reminder that the ${paymentLabel(p).toLowerCase()} of ${formatMoney(n(p.amount))} for your booking ${booking.reference} ${due}. Thank you!`);
}

function PaidModal({ p, onClose, onSaved }: { p: Row; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ amount: String(p.amount ?? ''), method: 'upi', date: todayISO(), reference: '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const { error } = await supabase.from('booking_payments').update({
      status: 'paid', amount: Number(f.amount), method: f.method, reference: f.reference || null,
      paid_at: new Date(`${f.date}T12:00:00`).toISOString(),
    }).eq('id', p.id);
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  return (
    <Modal title={`Mark paid: ${paymentLabel(p)}`} onClose={onClose}>
      <form className="a-form" onSubmit={save}>
        {err && <div className="error">{err}</div>}
        {p.kind === 'advance' && <div className="notice">This records the advance on the booking and, the first time, moves it to Advance received (the client gets the usual email).</div>}
        <div className="a-form-2">
          <div className="field"><label htmlFor="pm-amt">Amount received (₹) *</label><input id="pm-amt" className="input" type="number" min="1" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="field"><label htmlFor="pm-date">Received on</label><input id="pm-date" className="input" type="date" required value={f.date} max={todayISO()} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        </div>
        <div className="a-form-2">
          <div className="field"><label htmlFor="pm-m">Method</label>
            <select id="pm-m" className="select" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(PAYMENT_METHOD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          <div className="field"><label htmlFor="pm-ref">Transaction reference</label><input id="pm-ref" className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="UPI or bank reference" /></div>
        </div>
        <button className="btn small" type="submit">Mark paid</button>
      </form>
    </Modal>
  );
}

function PaymentEditor({ p, bookingId, suggest, onClose, onSaved }: { p: Row | null; bookingId: string; suggest?: Row; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const [f, setF] = useState<Row>(() => p ?? { kind: 'instalment', label: '', amount: '', due_date: todayISO(), notes: '', ...suggest });
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const row = { kind: f.kind, label: f.label || null, amount: Number(f.amount), due_date: f.due_date || null, notes: f.notes || null };
    const { error } = p ? await supabase.from('booking_payments').update(row).eq('id', p.id)
      : await supabase.from('booking_payments').insert({ ...row, booking_id: bookingId });
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  const remove = async () => {
    if (!p || !window.confirm(`Delete “${paymentLabel(p)}”? To keep a record, waive it instead.`)) return;
    const { error } = await supabase.from('booking_payments').delete().eq('id', p.id);
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  return (
    <Modal title={p ? 'Edit payment' : 'Add a payment to the schedule'} onClose={onClose}>
      <form className="a-form" onSubmit={save}>
        {err && <div className="error">{err}</div>}
        <div className="a-form-2">
          <div className="field"><label htmlFor="pe-kind">Type</label>
            <select id="pe-kind" className="select" value={f.kind} disabled={p?.status === 'paid'} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(PAYMENT_KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          <div className="field"><label htmlFor="pe-label">Label</label><input id="pe-label" className="input" value={f.label ?? ''} placeholder={PAYMENT_KIND_LABEL[f.kind]} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        </div>
        <div className="a-form-2">
          <div className="field"><label htmlFor="pe-amt">Amount (₹) *</label><input id="pe-amt" className="input" type="number" min="1" required value={f.amount ?? ''} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="field"><label htmlFor="pe-due">Due on</label><input id="pe-due" className="input" type="date" value={f.due_date ?? ''} onChange={(e) => setF({ ...f, due_date: e.target.value || null })} /></div>
        </div>
        <div className="field"><label htmlFor="pe-notes">Notes (internal)</label><input id="pe-notes" className="input" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        <div className="row">
          <button className="btn small" type="submit">{p ? 'Save' : 'Add to schedule'}</button>
          {p && can('payments', 4) && <button className="btn danger small" type="button" onClick={remove}><Icon name="trash" size={16} />Delete</button>}
        </div>
      </form>
    </Modal>
  );
}

/** One-step plan: an advance now and the balance on the event day. */
function PlanModal({ booking, money, hasAdvance, onClose, onSaved }: { booking: Row; money: ReturnType<typeof moneyOf>; hasAdvance: boolean; onClose: () => void; onSaved: () => void }) {
  const today = todayISO();
  const [adv, setAdv] = useState(hasAdvance ? '' : String(Math.round(money.unscheduled * 0.3 / 100) * 100 || ''));
  const [advDue, setAdvDue] = useState(addDays(today, 3));
  const [balDue, setBalDue] = useState(booking.event_date && booking.event_date >= today ? booking.event_date : addDays(today, 7));
  const [err, setErr] = useState<string | null>(null);
  const balance = money.unscheduled - n(adv);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const rows = [
      ...(n(adv) > 0 ? [{ booking_id: booking.id, kind: 'advance', label: 'Advance', amount: n(adv), due_date: advDue }] : []),
      ...(balance > 0 ? [{ booking_id: booking.id, kind: 'balance', label: 'Balance', amount: balance, due_date: balDue }] : []),
    ];
    if (!rows.length) { setErr('There is nothing left to schedule.'); return; }
    const { error } = await supabase.from('booking_payments').insert(rows);
    if (error) setErr(errorText(error)); else { onSaved(); onClose(); }
  };
  return (
    <Modal title="Plan payments" onClose={onClose}>
      <form className="a-form" onSubmit={save}>
        {err && <div className="error">{err}</div>}
        <p className="small" style={{ margin: 0 }}>{formatMoney(money.unscheduled)} of the {formatMoney(money.quote)} quote is not scheduled yet. Split it into an advance and a balance; you can add more instalments afterwards.</p>
        {!hasAdvance && (
          <div className="a-form-2">
            <div className="field"><label htmlFor="pl-adv">Advance (₹)</label><input id="pl-adv" className="input" type="number" min="0" value={adv} onChange={(e) => setAdv(e.target.value)} /></div>
            <div className="field"><label htmlFor="pl-advd">Advance due</label><input id="pl-advd" className="input" type="date" value={advDue} onChange={(e) => setAdvDue(e.target.value)} /></div>
          </div>
        )}
        <div className="a-form-2">
          <div className="field"><label>Balance (₹)</label><input className="input" value={balance > 0 ? balance : 0} readOnly aria-readonly="true" /></div>
          <div className="field"><label htmlFor="pl-bald">Balance due</label><input id="pl-bald" className="input" type="date" value={balDue} onChange={(e) => setBalDue(e.target.value)} /></div>
        </div>
        <button className="btn small" type="submit">Add to schedule</button>
      </form>
    </Modal>
  );
}

function PaymentActions({ p, booking, customer, onChange, onPaid }: { p: Row; booking: Row; customer?: Row | null; onChange: () => void; onPaid: (p: Row) => void }) {
  const { can } = useAuth();
  const { settings } = useSite();
  const [err, setErr] = useState<string | null>(null);
  if (!can('payments', 3)) return null;
  const set = async (patch: Row) => {
    setErr(null);
    const { error } = await supabase.from('booking_payments').update(patch).eq('id', p.id);
    if (error) setErr(errorText(error)); else onChange();
  };
  const remind = reminderHref(p, booking, customer, settings?.country_dial_code);
  return (
    <span className="pay-actions">
      {p.status === 'due' && <button className="btn small" onClick={() => onPaid(p)}>Mark paid</button>}
      {p.status === 'due' && remind && (
        <a className="btn ghost small" href={remind} target="_blank" rel="noreferrer" onClick={() => void set({ reminded_at: new Date().toISOString() })}
          title={p.reminded_at ? `Last reminded ${formatDate(p.reminded_at)}` : 'Opens WhatsApp with a reminder you can edit'}><Icon name="chat" size={15} />Remind</a>
      )}
      {p.status === 'due' && <button className="btn ghost small" onClick={() => set({ status: 'waived' })} title="Not collecting this">Waive</button>}
      {p.status !== 'due' && <button className="btn ghost small" onClick={() => set({ status: 'due', paid_at: null })}>{p.status === 'paid' ? 'Undo payment' : 'Restore'}</button>}
      {err && <span className="error small">{err}</span>}
    </span>
  );
}

/** Payment schedule on the booking page. */
export function PaymentPanel({ booking, customer, rows, onChange }: { booking: Row; customer?: Row | null; rows: Row[] | null; onChange: () => void }) {
  const { can } = useAuth();
  const [paid, setPaid] = useState<Row | null>(null);
  const [edit, setEdit] = useState<Row | null | undefined>(undefined);
  const [plan, setPlan] = useState(false);
  if (!can('payments', 2)) return null;
  const manage = can('payments', 3);
  const list = [...(rows ?? [])].sort((a, b) => (a.due_date ?? a.paid_at ?? '').localeCompare(b.due_date ?? b.paid_at ?? ''));
  const m = moneyOf(booking.quoted_amount, list);
  const live = booking.status !== 'cancelled' && !booking.closed_at;
  return (
    <div className="a-panel">
      <h3 className="a-h3"><Icon name="wallet" size={18} />Payments<Help>The schedule of what the client pays and when. Due payments appear on the dashboard and in the morning email from three days before. “Record advance” in Status adds a paid advance here too.</Help>
        {manage && <button className="btn ghost small a-h3-act" onClick={() => setEdit(null)}><Icon name="plus" size={15} />Add</button>}
      </h3>
      <div className="money-strip">
        <div><span>Quote</span><b>{m.quote ? formatMoney(m.quote) : '—'}</b></div>
        <div><span>Received</span><b className="is-ok">{formatMoney(m.received)}</b></div>
        <div><span>Balance</span><b className={m.balance > 0 ? 'is-warn' : 'is-ok'}>{formatMoney(Math.max(0, m.balance))}</b></div>
      </div>
      {!m.quote && <p className="a-quiet">Add the quoted amount under “Quote & notes” to see the balance.</p>}
      {rows === null ? <ASkel rows={2} /> : list.length > 0 && (
        <ul className="pay-list">
          {list.map((p) => (
            <li key={p.id} className={`pay is-${p.status}`}>
              <div className="pay-main">
                <span>{manage ? <button type="button" className="link-btn" onClick={() => setEdit(p)}>{paymentLabel(p)}</button> : paymentLabel(p)}</span>
                <span className="small muted">
                  {p.status === 'paid' ? `Paid ${formatDate(p.paid_at)}${p.method ? ` · ${PAYMENT_METHOD_LABEL[p.method] ?? p.method}` : ''}${p.reference ? ` · ${p.reference}` : ''}`
                    : p.status === 'waived' ? `Waived${p.notes ? ` · ${p.notes}` : ''}` : p.reminded_at ? `Reminded ${formatDate(p.reminded_at)}` : p.due_date ? `Due ${formatDate(p.due_date)}` : 'No due date'}
                </span>
              </div>
              <b className="pay-amt">{formatMoney(n(p.amount))}</b>
              {p.status === 'due' ? <DueChip date={p.due_date} /> : <Badge kind={p.status}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>}
              {live && <PaymentActions p={p} booking={booking} customer={customer} onChange={onChange} onPaid={setPaid} />}
            </li>
          ))}
        </ul>
      )}
      {manage && live && m.quote > 0 && m.unscheduled > 0 && (
        <div className="pay-gap">
          <span><b>{formatMoney(m.unscheduled)}</b> of the quote has no due date yet.</span>
          <button className="btn small" onClick={() => setPlan(true)}>Plan payments</button>
        </div>
      )}
      {paid && <PaidModal p={paid} onClose={() => setPaid(null)} onSaved={onChange} />}
      {edit !== undefined && <PaymentEditor p={edit} bookingId={booking.id} suggest={edit === null && m.unscheduled > 0 ? { amount: m.unscheduled } : undefined} onClose={() => setEdit(undefined)} onSaved={onChange} />}
      {plan && <PlanModal booking={booking} money={m} hasAdvance={list.some((p) => p.kind === 'advance' && p.status !== 'waived') || booking.deposit_status === 'received'} onClose={() => setPlan(false)} onSaved={onChange} />}
    </div>
  );
}

/** Money owed across bookings: what is due, what is overdue and what has no schedule yet. */
export function PaymentsPage() {
  const [bookings, setBookings] = useState<Row[] | null>(null);
  const [month, setMonth] = useState(0);
  const [paid, setPaid] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const today = todayISO();
  const load = useCallback(async () => {
    const start = `${today.slice(0, 7)}-01T00:00:00`;
    const [b, r] = await Promise.all([
      supabase.from('bookings').select('id,reference,event_date,status,closed_at,quoted_amount,deposit_status,customer:customers(name,phone,whatsapp,whatsapp_same),booking_payments(*)')
        .neq('status', 'cancelled').is('closed_at', null).order('event_date', { ascending: true, nullsFirst: false }).limit(1000),
      supabase.from('booking_payments').select('amount').eq('status', 'paid').gte('paid_at', new Date(start).toISOString()),
    ]);
    if (b.error) setErr(errorText(b.error));
    setBookings((b.data as Row[]) ?? []);
    setMonth(((r.data as Row[]) ?? []).reduce((s, p) => s + n(p.amount), 0));
  }, [today]);
  useEffect(() => { void load(); }, [load]);

  const due = useMemo(() => (bookings ?? []).flatMap((b) => (b.booking_payments as Row[]).filter((p) => p.status === 'due').map((p) => ({ p, b })))
    .sort((x, y) => (x.p.due_date ?? '9999').localeCompare(y.p.due_date ?? '9999')), [bookings]);
  const gaps = useMemo(() => (bookings ?? []).map((b) => ({ b, m: moneyOf(b.quoted_amount, b.booking_payments as Row[]) }))
    .filter((x) => x.m.quote > 0 && x.m.unscheduled > 0), [bookings]);
  const overdue = due.filter((x) => x.p.due_date && x.p.due_date < today);
  const week = due.filter((x) => x.p.due_date && x.p.due_date >= today && x.p.due_date <= addDays(today, 7));
  const sum = (xs: { p: Row }[]) => xs.reduce((s, x) => s + n(x.p.amount), 0);

  return (
    <div>
      <div className="a-top"><h1>Payments</h1><span className="spacer" /></div>
      <p className="a-lead">What clients owe on open bookings. Mark a payment paid when it arrives, or send a reminder on WhatsApp.</p>
      {err && <div className="error">{err}</div>}
      <div className="kpis kpis-3">
        <div className={`kpi tone-${overdue.length ? 'bad' : 'idle'}`}><div className="kpi-link"><span className="kpi-ic"><Icon name="alert" size={18} /></span><div className="n">{formatMoney(sum(overdue))}</div><div className="l">Overdue · {overdue.length} payment{overdue.length === 1 ? '' : 's'}</div></div></div>
        <div className="kpi tone-warn"><div className="kpi-link"><span className="kpi-ic"><Icon name="calendar" size={18} /></span><div className="n">{formatMoney(sum(week))}</div><div className="l">Due in the next 7 days</div></div></div>
        <div className="kpi tone-ok"><div className="kpi-link"><span className="kpi-ic"><Icon name="wallet" size={18} /></span><div className="n">{formatMoney(month)}</div><div className="l">Received this month</div></div></div>
      </div>
      {bookings === null ? <ASkel /> : (
        <>
          <section className="a-panel" style={{ marginTop: 18 }}>
            <h3 className="a-h3">Due<span className="a-count-sm">{due.length}</span></h3>
            {due.length === 0 ? <Empty icon="wallet">Nothing is due. Payments appear here once they are scheduled on a booking.</Empty> : (
              <ul className="pay-list">
                {due.map(({ p, b }) => (
                  <li key={p.id} className="pay is-due">
                    <div className="pay-main">
                      <span><Link className="link" to={`/admin/bookings/${b.id}`}>{b.reference}</Link> · {paymentLabel(p)}</span>
                      <span className="small muted">{b.customer?.name ?? 'Client'}{b.event_date ? ` · event ${formatDate(b.event_date)}` : ''}{p.reminded_at ? ` · reminded ${formatDate(p.reminded_at)}` : ''}</span>
                    </div>
                    <b className="pay-amt">{formatMoney(n(p.amount))}</b>
                    <DueChip date={p.due_date} />
                    <PaymentActions p={p} booking={b} customer={b.customer} onChange={load} onPaid={setPaid} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {gaps.length > 0 && (
            <section className="a-panel">
              <h3 className="a-h3">Not scheduled yet<span className="a-count-sm">{gaps.length}</span><Help>Bookings where part of the quote has no payment with a due date, so nobody will be reminded about it.</Help></h3>
              <ul className="pay-list">
                {gaps.map(({ b, m }) => (
                  <li key={b.id} className="pay">
                    <div className="pay-main"><span><Link className="link" to={`/admin/bookings/${b.id}`}>{b.reference}</Link></span><span className="small muted">{b.customer?.name ?? 'Client'}{b.event_date ? ` · event ${formatDate(b.event_date)}` : ''} · quote {formatMoney(m.quote)}, received {formatMoney(m.received)}</span></div>
                    <b className="pay-amt">{formatMoney(m.unscheduled)}</b>
                    <Link className="btn ghost small" to={`/admin/bookings/${b.id}`}>Plan</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {paid && <PaidModal p={paid} onClose={() => setPaid(null)} onSaved={load} />}
    </div>
  );
}
