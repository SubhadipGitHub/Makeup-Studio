import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, todayISO } from '../lib/format';
import {
  DOC_TITLE, GSTIN_RE, GST_STATES, amountInWords, computeTotals, inr, stateName,
  type DocType, type Invoice, type InvoiceLine, type InvoiceSettings, type Party,
} from '../lib/invoice';
import { ASkel, Badge, Modal, type Row } from './Crud';
import { Empty, Help, Icon } from '../components/ui';

const STATUS_LABEL: Record<string, string> = { draft: 'Draft', issued: 'Issued', cancelled: 'Cancelled' };
const STATUS_BADGE: Record<string, string> = { draft: 'draft', issued: 'on', cancelled: 'cancelled' };

function useInvoiceSettings() {
  const [s, setS] = useState<InvoiceSettings | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('invoice_settings').select('*').eq('id', 1).single();
    setS(data as InvoiceSettings | null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  return [s, load] as const;
}

// ---------------------------------------------------------------------------
// The document: used for the live preview, the issued view and printing
// ---------------------------------------------------------------------------
interface DocProps {
  docType: DocType;
  number: string | null;
  issueDate: string | null;
  status: Invoice['status'];
  supplier: Party;
  recipient: Party;
  posCode: string | null;
  posState: string | null;
  totals: ReturnType<typeof computeTotals> | Invoice;
  gst: boolean;
  intra: boolean;
  showSac: boolean;
  reference?: string | null;
  notes?: string | null;
  terms?: string | null;
}

function Lines({ text }: { text?: string | null }) {
  if (!text) return null;
  return <>{text.split('\n').map((l, i) => <span key={i}>{l}<br /></span>)}</>;
}

export function InvoiceDocument(p: DocProps) {
  const t = p.totals;
  const half = Number(t.gst_rate) / 2;
  const title = DOC_TITLE[p.docType];
  return (
    <article className={`inv-doc${p.status !== 'issued' ? ` is-${p.status}` : ''}`} aria-label={title}>
      {p.status !== 'issued' && <div className="inv-stamp" aria-hidden="true">{p.status === 'draft' ? 'Draft' : 'Cancelled'}</div>}
      <header className="inv-head">
        <div className="inv-from">
          <div className="inv-brand">{p.supplier.trade_name || p.supplier.name}</div>
          {p.supplier.trade_name && p.supplier.name && p.supplier.name !== p.supplier.trade_name && <div className="inv-legal">{p.supplier.name}</div>}
          <p><Lines text={p.supplier.address} /></p>
          <p>{[p.supplier.phone, p.supplier.email].filter(Boolean).join(' · ')}</p>
          {p.supplier.gstin && <p><strong>GSTIN</strong> {p.supplier.gstin}</p>}
        </div>
        <div className="inv-meta">
          <h2 className="inv-title">{title}</h2>
          <dl>
            <dt>Number</dt><dd>{p.number ?? <span className="inv-muted">Given when issued</span>}</dd>
            <dt>Date</dt><dd>{p.issueDate ? formatDate(p.issueDate) : <span className="inv-muted">Date of issue</span>}</dd>
            {p.reference && <><dt>Booking</dt><dd>{p.reference}</dd></>}
            {(p.gst || p.supplier.gstin) && <><dt>Place of supply</dt><dd>{p.posState || stateName(p.posCode)} ({p.posCode})</dd></>}
          </dl>
        </div>
      </header>

      <section className="inv-to">
        <div className="inv-label">Billed to</div>
        <div className="inv-to-name">{p.recipient.name || <span className="inv-muted">Client name</span>}</div>
        <p><Lines text={p.recipient.address} /></p>
        <p>{[p.recipient.phone, p.recipient.email].filter(Boolean).join(' · ')}</p>
        {p.recipient.gstin && <p><strong>GSTIN</strong> {p.recipient.gstin}</p>}
        {p.recipient.state_code && <p>State: {p.recipient.state_name || stateName(p.recipient.state_code)} ({p.recipient.state_code})</p>}
      </section>

      <table className="inv-lines">
        <thead><tr><th className="n">#</th><th>Description</th>{p.showSac && <th className="sac">SAC</th>}<th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead>
        <tbody>
          {t.lines.length === 0 && <tr><td colSpan={p.showSac ? 6 : 5} className="inv-muted">Add a line to the invoice.</td></tr>}
          {t.lines.map((l, i) => (
            <tr key={i}><td className="n">{i + 1}</td><td>{l.description}</td>{p.showSac && <td className="sac">{l.sac}</td>}<td className="r">{Number(l.qty)}</td><td className="r">{inr(Number(l.rate))}</td><td className="r">{inr(Number(l.amount))}</td></tr>
          ))}
        </tbody>
      </table>

      <div className="inv-sum">
        <div className="inv-words">
          <div className="inv-label">Amount in words</div>
          <p>{amountInWords(Number(t.total))}</p>
          {p.docType === 'tax_invoice' && <p className="inv-small">Tax payable on reverse charge: No</p>}
        </div>
        <dl className="inv-totals">
          <dt>Subtotal</dt><dd>{inr(t.subtotal)}</dd>
          {Number(t.discount) > 0 && <><dt>Discount</dt><dd>− {inr(t.discount)}</dd></>}
          {p.gst && <><dt>Taxable value</dt><dd>{inr(t.taxable)}</dd></>}
          {p.gst && p.intra && <><dt>CGST @ {half}%</dt><dd>{inr(t.cgst)}</dd><dt>SGST @ {half}%</dt><dd>{inr(t.sgst)}</dd></>}
          {p.gst && !p.intra && <><dt>IGST @ {Number(t.gst_rate)}%</dt><dd>{inr(t.igst)}</dd></>}
          {Number(t.round_off) !== 0 && <><dt>Round off</dt><dd>{Number(t.round_off) > 0 ? '+ ' : '− '}{inr(Math.abs(Number(t.round_off)))}</dd></>}
          <dt className="inv-grand">Total</dt><dd className="inv-grand">{inr(t.total)}</dd>
          {Number(t.advance_paid) > 0 && <><dt>Advance received</dt><dd>− {inr(t.advance_paid)}</dd><dt className="inv-due">Balance due</dt><dd className="inv-due">{inr(t.balance_due)}</dd></>}
        </dl>
      </div>

      {(p.notes || p.terms || p.supplier.payment_details) && (
        <footer className="inv-notes">
          {p.supplier.payment_details && <div><div className="inv-label">How to pay</div><p><Lines text={p.supplier.payment_details} /></p></div>}
          {p.notes && <div><div className="inv-label">Notes</div><p><Lines text={p.notes} /></p></div>}
          {p.terms && <div><div className="inv-label">Terms</div><p><Lines text={p.terms} /></p></div>}
        </footer>
      )}
      <div className="inv-sign">
        <span>For {p.supplier.name || p.supplier.trade_name}</span>
        <span className="inv-sign-line">Authorised signatory</span>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
export function InvoiceList() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [status, setStatus] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  useEffect(() => {
    supabase.from('invoices').select('id,number,status,doc_type,issue_date,recipient,total,balance_due,created_at,booking:bookings(reference)')
      .order('issue_date', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(1000)
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);
  const filtered = useMemo(() => (rows ?? []).filter((r) => !status || r.status === status), [rows, status]);
  return (
    <div>
      <div className="a-top">
        <h1>Invoices</h1>{rows && <span className="a-count" key={filtered.length}>{filtered.length}</span>}<span className="spacer" />
        <select className="select" style={{ maxWidth: 150 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All</option><option value="draft">Drafts</option><option value="issued">Issued</option><option value="cancelled">Cancelled</option>
        </select>
        {can('invoices', 4) && <button className="btn ghost small" onClick={() => setShowSettings(true)}><Icon name="sliders" size={16} />Invoice details</button>}
        {can('invoices', 3) && <Link className="btn small" to="/admin/invoices/new"><Icon name="plus" size={16} />New invoice</Link>}
      </div>
      {rows === null ? <ASkel /> : filtered.length === 0 ? (
        <Empty icon="receipt">No invoices yet. Open a booking and choose <strong>Create invoice</strong>, or start a new one here.</Empty>
      ) : (
        <>
          <div className="table-wrap responsive">
            <table className="t">
              <thead><tr><th>Number</th><th>Date</th><th>Client</th><th>Booking</th><th>Type</th><th className="r">Total</th><th className="r">Balance</th><th>Status</th></tr></thead>
              <tbody>{filtered.map((r) => (
                <tr key={r.id} className="click" onClick={() => nav(`/admin/invoices/${r.id}`)}>
                  <td><strong>{r.number ?? 'Draft'}</strong></td>
                  <td>{r.issue_date ? formatDate(r.issue_date) : <span className="muted">—</span>}</td>
                  <td>{r.recipient?.name ?? <span className="muted">—</span>}</td>
                  <td>{r.booking?.reference ?? <span className="muted">—</span>}</td>
                  <td>{DOC_TITLE[r.doc_type as DocType]}</td>
                  <td className="r">{inr(r.total)}</td>
                  <td className="r">{r.status === 'cancelled' ? <span className="muted">—</span> : inr(r.balance_due)}</td>
                  <td><Badge kind={STATUS_BADGE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="cards-mobile">{filtered.map((r) => (
            <Link key={r.id} to={`/admin/invoices/${r.id}`} className="a-panel" style={{ textDecoration: 'none' }}>
              <div className="row"><strong>{r.number ?? 'Draft'}</strong><span className="spacer" /><Badge kind={STATUS_BADGE[r.status]}>{STATUS_LABEL[r.status]}</Badge></div>
              <div className="small">{r.recipient?.name ?? 'No client'} · {inr(r.total)}</div>
              <div className="small muted">{r.issue_date ? formatDate(r.issue_date) : 'Not issued'}</div>
            </Link>
          ))}</div>
        </>
      )}
      {showSettings && <InvoiceSettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Business details printed on invoices
// ---------------------------------------------------------------------------
function InvoiceSettingsModal({ onClose }: { onClose: () => void }) {
  const [s, reload] = useInvoiceSettings();
  const [f, setF] = useState<InvoiceSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (s) setF(s); }, [s]);
  if (!f) return <Modal title="Invoice details" onClose={onClose}><ASkel rows={4} /></Modal>;
  const set = (patch: Partial<InvoiceSettings>) => { setF({ ...f, ...patch }); setSaved(false); };
  const save = async () => {
    setErr(null);
    const gstin = (f.gstin ?? '').trim().toUpperCase() || null;
    if (gstin && !GSTIN_RE.test(gstin)) { setErr('The GSTIN doesn\'t look right. It is 15 characters, like 19ABCDE1234F1Z5.'); return; }
    if (gstin && gstin.slice(0, 2) !== f.state_code) { setErr(`This GSTIN is registered in ${stateName(gstin.slice(0, 2)) || 'another state'}. Choose that state, or check the number.`); return; }
    if (f.gst_registered && !gstin) { setErr('Add the GSTIN to charge GST.'); return; }
    const prefix = f.number_prefix.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,5}$/.test(prefix)) { setErr('The number prefix is 1 to 5 letters or digits, like INV.'); return; }
    if (!/^[0-9]{4,8}$/.test(f.sac_code.trim())) { setErr('The SAC code is 4 to 8 digits.'); return; }
    const { error } = await supabase.from('invoice_settings').update({
      legal_name: f.legal_name?.trim() || null, address: f.address?.trim() || null,
      state_code: f.state_code, state_name: stateName(f.state_code),
      gst_registered: f.gst_registered, gstin, sac_code: f.sac_code.trim(), gst_rate: Number(f.gst_rate),
      number_prefix: prefix, payment_details: f.payment_details?.trim() || null, terms: f.terms?.trim() || null,
    }).eq('id', 1);
    if (error) { setErr(errorText(error)); return; }
    setSaved(true); void reload();
  };
  return (
    <Modal title="Invoice details" onClose={onClose}>
      <div className="a-form">
        <p className="small muted" style={{ margin: 0 }}>Printed on every invoice. Only the studio's team can see these.</p>
        <div className="field"><label htmlFor="is-legal">Legal name</label><input id="is-legal" className="input" value={f.legal_name ?? ''} onChange={(e) => set({ legal_name: e.target.value })} /><span className="hint">As on your PAN or GST registration. Leave blank to use the business name.</span></div>
        <div className="field"><label htmlFor="is-addr">Business address</label><textarea id="is-addr" className="textarea" rows={3} value={f.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></div>
        <div className="field"><label htmlFor="is-state">State</label>
          <select id="is-state" className="select" value={f.state_code} onChange={(e) => set({ state_code: e.target.value })}>
            {GST_STATES.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
          </select>
        </div>
        <label className="check"><input type="checkbox" checked={f.gst_registered} onChange={(e) => set({ gst_registered: e.target.checked })} /> Registered for GST</label>
        {f.gst_registered && (
          <>
            <div className="field"><label htmlFor="is-gstin">GSTIN</label><input id="is-gstin" className="input" value={f.gstin ?? ''} maxLength={15} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} style={{ textTransform: 'uppercase' }} /></div>
            <div className="a-grid two">
              <div className="field"><label htmlFor="is-rate">GST rate</label>
                <select id="is-rate" className="select" value={String(Number(f.gst_rate))} onChange={(e) => set({ gst_rate: Number(e.target.value) })}>
                  {[5, 18].concat([5, 18].includes(Number(f.gst_rate)) ? [] : [Number(f.gst_rate)]).map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
              </div>
              <div className="field"><label htmlFor="is-sac">SAC code</label><input id="is-sac" className="input" inputMode="numeric" value={f.sac_code} onChange={(e) => set({ sac_code: e.target.value.replace(/\D/g, '') })} /></div>
            </div>
            <div className="notice">Beauty services carry 5% GST without input tax credit since 22 September 2025. Check the rate and the 6-digit SAC code with your accountant.</div>
          </>
        )}
        <div className="field"><label htmlFor="is-prefix">Number prefix</label><input id="is-prefix" className="input" value={f.number_prefix} maxLength={5} onChange={(e) => set({ number_prefix: e.target.value.toUpperCase() })} /><span className="hint">Numbers look like {f.number_prefix || 'INV'}/26-27/0001 and restart each financial year.</span></div>
        <div className="field"><label htmlFor="is-pay">How clients pay you</label><textarea id="is-pay" className="textarea" rows={3} value={f.payment_details ?? ''} onChange={(e) => set({ payment_details: e.target.value })} /><span className="hint">UPI ID or bank details, printed on every invoice.</span></div>
        <div className="field"><label htmlFor="is-terms">Standard terms</label><textarea id="is-terms" className="textarea" rows={3} value={f.terms ?? ''} onChange={(e) => set({ terms: e.target.value })} /><span className="hint">Added to new invoices. You can change them per invoice.</span></div>
        {err && <div className="error">{err}</div>}
        {saved && <div className="success"><Icon name="check" size={18} />Saved</div>}
        <button className="btn small" onClick={() => void save()}>Save invoice details</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Detail: editor for drafts, document for issued and cancelled invoices
// ---------------------------------------------------------------------------
interface Draft {
  booking_id: string | null;
  customer_id: string | null;
  reference: string | null;
  gst_applied: boolean;
  recipient: Party;
  pos_code: string;
  pos_state: string;
  lines: InvoiceLine[];
  discount: string;
  advance_paid: string;
  notes: string;
  terms: string;
}

const blankLine = (): InvoiceLine => ({ description: '', qty: 1, rate: '' });

export function InvoiceDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { settings } = useSite();
  const [s] = useInvoiceSettings();
  const [inv, setInv] = useState<(Invoice & { booking?: { reference: string } | null }) | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issueDate, setIssueDate] = useState(todayISO());
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const isNew = id === 'new';
  const edit = can('invoices', 3);

  const load = useCallback(async () => {
    if (isNew) return;
    const { data, error } = await supabase.from('invoices').select('*, booking:bookings(reference)').eq('id', id).single();
    if (error) { setErr(errorText(error)); return; }
    const i = data as Invoice & { booking?: { reference: string } | null };
    setInv(i);
    if (i.status === 'draft') {
      setDraft({
        booking_id: i.booking_id, customer_id: i.customer_id, reference: i.booking?.reference ?? null,
        gst_applied: i.gst_applied, recipient: i.recipient ?? {}, pos_code: i.pos_code ?? '', pos_state: i.pos_state ?? '',
        lines: i.lines.length ? i.lines.map((l) => ({ description: l.description, sac: l.sac, qty: l.qty, rate: l.rate })) : [blankLine()],
        discount: Number(i.discount) ? String(i.discount) : '', advance_paid: Number(i.advance_paid) ? String(i.advance_paid) : '',
        notes: i.notes ?? '', terms: i.terms ?? '',
      });
    }
  }, [id, isNew]);
  useEffect(() => { void load(); }, [load]);

  // New invoice: prefill from the booking when there is one.
  useEffect(() => {
    if (!isNew || !s || draft) return;
    const base: Draft = {
      booking_id: null, customer_id: null, reference: null, gst_applied: s.gst_registered, recipient: {},
      pos_code: s.state_code, pos_state: s.state_name, lines: [blankLine()], discount: '', advance_paid: '', notes: '', terms: s.terms ?? '',
    };
    const bookingId = params.get('booking');
    if (!bookingId) { setDraft(base); return; }
    void supabase.from('bookings').select('id,reference,event_date,quoted_amount,deposit_status,deposit_amount,snapshot,customer:customers(id,name,phone,email)').eq('id', bookingId).single()
      .then(({ data }) => {
        const b = data as Row | null;
        if (!b) { setDraft(base); return; }
        const c = (Array.isArray(b.customer) ? b.customer[0] : b.customer) as Row | null;
        const looks = ((b.snapshot?.looks ?? []) as string[]).join(', ');
        const when = b.event_date ? ` on ${formatDate(b.event_date)}` : '';
        setDraft({
          ...base, booking_id: b.id, customer_id: c?.id ?? null, reference: b.reference,
          recipient: { name: c?.name ?? '', phone: c?.phone ?? '', email: c?.email ?? '' },
          lines: [{ description: `Makeup services${looks ? `: ${looks}` : ''}${when}`, qty: 1, rate: b.quoted_amount ?? '' }],
          advance_paid: b.deposit_status === 'received' && b.deposit_amount ? String(b.deposit_amount) : '',
        });
      });
  }, [isNew, s, draft, params]);

  const supplierLive: Party = useMemo(() => ({
    name: s?.legal_name || settings?.business_name, trade_name: settings?.business_name,
    address: s?.address ?? undefined, phone: settings?.phone_primary ?? undefined, email: settings?.email ?? undefined,
    gstin: s?.gst_registered ? s.gstin ?? undefined : undefined, state_name: s?.state_name, state_code: s?.state_code,
    payment_details: s?.payment_details ?? undefined,
  }), [s, settings]);

  if (err && !inv && !isNew) return <div className="error">{err}</div>;
  if (!isNew && !inv) return <ASkel rows={8} />;

  // ---- Issued or cancelled (or a draft for someone who can't edit) ----
  if (inv && (inv.status !== 'draft' || !edit)) {
    const supplier = inv.supplier ?? supplierLive;
    return (
      <div>
        <div className="a-top inv-noprint">
          <Link to="/admin/invoices" className="a-back" aria-label="Back to invoices"><Icon name="chevL" size={18} /></Link>
          <h1>{inv.number ?? 'Draft invoice'}</h1>
          <Badge kind={STATUS_BADGE[inv.status]}>{STATUS_LABEL[inv.status]}</Badge>
          <span className="spacer" />
          {inv.booking_id && can('bookings', 1) && <Link className="btn ghost small" to={`/admin/bookings/${inv.booking_id}`}>Booking</Link>}
          {inv.status === 'issued' && can('invoices', 4) && <button className="btn ghost small" onClick={() => setCancelling(true)}>Cancel invoice</button>}
          <button className="btn small" onClick={() => window.print()}><Icon name="print" size={16} />Print or save PDF</button>
        </div>
        {msg && <div className="success inv-noprint" key={msg}><Icon name="check" size={18} />{msg}</div>}
        {inv.status === 'cancelled' && <div className="notice inv-noprint" style={{ marginBottom: 16 }}>Cancelled {inv.cancelled_at ? formatDate(inv.cancelled_at) : ''}: {inv.cancel_reason}. The number stays used and isn't given to another invoice.</div>}
        <div className="inv-stage">
          <InvoiceDocument docType={inv.doc_type} number={inv.number} issueDate={inv.issue_date} status={inv.status} supplier={supplier} recipient={inv.recipient}
            posCode={inv.pos_code} posState={inv.pos_state} totals={inv} gst={inv.gst_applied} intra={inv.pos_code === supplier.state_code}
            showSac={Boolean(supplier.gstin)} reference={inv.booking?.reference} notes={inv.notes} terms={inv.terms} />
        </div>
        {cancelling && (
          <Modal title={`Cancel ${inv.number}`} onClose={() => setCancelling(false)}>
            <div className="a-form">
              <div className="notice">Cancel only an invoice issued by mistake. The number stays used. To refund a client after the service, record the refund on the booking.</div>
              <div className="field"><label htmlFor="inv-reason">Reason *</label><textarea id="inv-reason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
              {err && <div className="error">{err}</div>}
              <button className="btn small danger" disabled={busy} onClick={async () => {
                setBusy(true); setErr(null);
                const { error } = await supabase.rpc('cancel_invoice', { p_id: inv.id, p_reason: reason });
                setBusy(false);
                if (error) { setErr(errorText(error)); return; }
                setCancelling(false); setMsg('Invoice cancelled'); void load();
              }}>Cancel invoice</button>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  if (!draft || !s) return <ASkel rows={8} />;

  // ---- Draft editor ----
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setRec = (patch: Partial<Party>) => set({ recipient: { ...draft.recipient, ...patch } });
  const setLine = (i: number, patch: Partial<InvoiceLine>) => set({ lines: draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const intra = draft.pos_code === s.state_code;
  const totals = computeTotals(draft.lines, draft.discount, draft.gst_applied, Number(s.gst_rate), intra, draft.advance_paid);
  const docType: DocType = draft.gst_applied ? 'tax_invoice' : s.gst_registered ? 'bill_of_supply' : 'invoice';

  const payload = () => ({
    booking_id: draft.booking_id, customer_id: draft.customer_id, gst_applied: draft.gst_applied, recipient: draft.recipient,
    pos_code: draft.pos_code, pos_state: draft.pos_code === s.state_code ? s.state_name : stateName(draft.pos_code),
    lines: draft.lines, discount: draft.discount, advance_paid: draft.advance_paid, notes: draft.notes, terms: draft.terms,
  });
  const save = async (): Promise<string | null> => {
    setErr(null); setMsg(null); setBusy(true);
    const { data, error } = await supabase.rpc('save_invoice', { p_id: isNew ? null : id, p: payload() });
    setBusy(false);
    if (error) { setErr(errorText(error)); return null; }
    const newId = data as string;
    if (isNew) { nav(`/admin/invoices/${newId}`, { replace: true }); } else { setMsg('Draft saved'); void load(); }
    return newId;
  };
  const issue = async () => {
    const savedId = await save();
    if (!savedId) { setIssuing(false); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('issue_invoice', { p_id: savedId, p_date: issueDate });
    setBusy(false); setIssuing(false);
    if (error) { setErr(errorText(error)); return; }
    if (isNew) nav(`/admin/invoices/${savedId}`, { replace: true });
    setMsg(`Issued ${data as string}`); void load();
  };
  const remove = async () => {
    if (isNew) { nav('/admin/invoices'); return; }
    if (!window.confirm('Delete this draft?')) return;
    const { error } = await supabase.rpc('delete_invoice_draft', { p_id: id });
    if (error) { setErr(errorText(error)); return; }
    nav('/admin/invoices', { replace: true });
  };

  return (
    <div>
      <div className="a-top inv-noprint">
        <Link to="/admin/invoices" className="a-back" aria-label="Back to invoices"><Icon name="chevL" size={18} /></Link>
        <h1>{isNew ? 'New invoice' : 'Draft invoice'}</h1>
        {draft.reference && <span className="muted">for {draft.reference}</span>}
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => void remove()}>{isNew ? 'Discard' : 'Delete draft'}</button>
        <button className="btn ghost small" onClick={() => window.print()} title="Prints the preview, marked DRAFT"><Icon name="print" size={16} />Print draft</button>
        <button className="btn ghost small" disabled={busy} onClick={() => void save()}>Save draft</button>
        <button className="btn small" disabled={busy} onClick={() => setIssuing(true)}>Issue invoice</button>
      </div>
      {err && <div className="error inv-noprint">{err}</div>}
      {msg && <div className="success inv-noprint" key={msg}><Icon name="check" size={18} />{msg}</div>}
      {!s.address && can('invoices', 4) && <div className="notice inv-noprint" style={{ marginBottom: 16 }}>Add the business address under <Link to="/admin/invoices">Invoice details</Link> so it prints on invoices.</div>}

      <div className="inv-edit">
        <div className="inv-noprint">
          <div className="a-panel">
            <h3 className="a-h3">GST<Help>Charge GST only when the business is registered. Without GST the document is titled {s.gst_registered ? '“Bill of Supply”, for supplies that are exempt' : '“Invoice”'}.</Help></h3>
            <div className="seg" role="radiogroup" aria-label="GST">
              <button role="radio" aria-checked={draft.gst_applied} className={draft.gst_applied ? 'on' : ''} disabled={!s.gst_registered} onClick={() => set({ gst_applied: true })}>With GST ({Number(s.gst_rate)}%)</button>
              <button role="radio" aria-checked={!draft.gst_applied} className={!draft.gst_applied ? 'on' : ''} onClick={() => set({ gst_applied: false })}>Without GST</button>
            </div>
            {!s.gst_registered && <p className="small muted" style={{ marginBottom: 0 }}>Add a GSTIN under Invoice details to charge GST.</p>}
            {s.gst_registered && !draft.gst_applied && <p className="small muted" style={{ marginBottom: 0 }}>A registered business charges GST on beauty services. Use this only for exempt supplies.</p>}
            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="inv-pos">Where the service is performed</label>
              <select id="inv-pos" className="select" value={draft.pos_code} onChange={(e) => set({ pos_code: e.target.value })}>
                {GST_STATES.map((st) => <option key={st.code} value={st.code}>{st.name}</option>)}
              </select>
              <span className="hint">{intra ? `Same state as the studio: ${draft.gst_applied ? 'CGST + SGST' : 'no tax charged'}.` : `Another state: ${draft.gst_applied ? 'IGST' : 'no tax charged'}.`}</span>
            </div>
          </div>

          <div className="a-panel">
            <h3>Client</h3>
            <div className="a-form">
              <div className="field"><label htmlFor="inv-name">Name *</label><input id="inv-name" className="input" value={draft.recipient.name ?? ''} onChange={(e) => setRec({ name: e.target.value })} /></div>
              <div className="field"><label htmlFor="inv-addr">Address</label><textarea id="inv-addr" className="textarea" rows={2} value={draft.recipient.address ?? ''} onChange={(e) => setRec({ address: e.target.value })} /><span className="hint">Needed on tax invoices of ₹50,000 or more.</span></div>
              <div className="a-grid two">
                <div className="field"><label htmlFor="inv-phone">Phone</label><input id="inv-phone" className="input" value={draft.recipient.phone ?? ''} onChange={(e) => setRec({ phone: e.target.value })} /></div>
                <div className="field"><label htmlFor="inv-email">Email</label><input id="inv-email" className="input" type="email" value={draft.recipient.email ?? ''} onChange={(e) => setRec({ email: e.target.value })} /></div>
              </div>
              <div className="field"><label htmlFor="inv-cgstin">Client's GSTIN</label><input id="inv-cgstin" className="input" maxLength={15} value={draft.recipient.gstin ?? ''} onChange={(e) => {
                const g = e.target.value.toUpperCase();
                setRec({ gstin: g, ...(g.length >= 2 && stateName(g.slice(0, 2)) ? { state_code: g.slice(0, 2), state_name: stateName(g.slice(0, 2)) } : {}) });
              }} /><span className="hint">Only for a business client that wants to claim the tax.</span></div>
            </div>
          </div>

          <div className="a-panel">
            <h3>Lines</h3>
            <div className="inv-line-list">
              {draft.lines.map((l, i) => (
                <div key={i} className="inv-line">
                  <div className="field inv-desc"><label htmlFor={`l-d-${i}`}>Description</label><input id={`l-d-${i}`} className="input" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></div>
                  <div className="field"><label htmlFor={`l-q-${i}`}>Qty</label><input id={`l-q-${i}`} className="input" type="number" min="1" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></div>
                  <div className="field"><label htmlFor={`l-r-${i}`}>Rate (₹)</label><input id={`l-r-${i}`} className="input" type="number" min="0" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></div>
                  <button className="a-icon-btn" aria-label={`Remove line ${i + 1}`} disabled={draft.lines.length === 1} onClick={() => set({ lines: draft.lines.filter((_, j) => j !== i) })}><Icon name="trash" size={16} /></button>
                </div>
              ))}
            </div>
            <button className="btn ghost small" onClick={() => set({ lines: [...draft.lines, blankLine()] })}><Icon name="plus" size={16} />Add line</button>
            <div className="a-grid two" style={{ marginTop: 14 }}>
              <div className="field"><label htmlFor="inv-disc">Discount (₹)</label><input id="inv-disc" className="input" type="number" min="0" value={draft.discount} onChange={(e) => set({ discount: e.target.value })} /></div>
              <div className="field"><label htmlFor="inv-adv">Advance received (₹)</label><input id="inv-adv" className="input" type="number" min="0" value={draft.advance_paid} onChange={(e) => set({ advance_paid: e.target.value })} /></div>
            </div>
          </div>

          <div className="a-panel">
            <h3>Notes & terms</h3>
            <div className="a-form">
              <div className="field"><label htmlFor="inv-notes">Note to the client</label><textarea id="inv-notes" className="textarea" rows={2} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
              <div className="field"><label htmlFor="inv-terms">Terms</label><textarea id="inv-terms" className="textarea" rows={3} value={draft.terms} onChange={(e) => set({ terms: e.target.value })} /></div>
            </div>
          </div>
        </div>

        <div className="inv-preview" aria-label="Preview">
          <InvoiceDocument docType={docType} number={null} issueDate={null} status="draft" supplier={supplierLive} recipient={draft.recipient}
            posCode={draft.pos_code} posState={stateName(draft.pos_code)} totals={totals} gst={draft.gst_applied} intra={intra}
            showSac={s.gst_registered} reference={draft.reference} notes={draft.notes} terms={draft.terms} />
        </div>
      </div>

      {issuing && (
        <Modal title="Issue invoice" onClose={() => setIssuing(false)}>
          <div className="a-form">
            <p style={{ margin: 0 }}>Issuing gives the {DOC_TITLE[docType].toLowerCase()} its number. After that it can't be edited, only cancelled.</p>
            <dl className="kv">
              <dt>Client</dt><dd>{draft.recipient.name || '—'}</dd>
              <dt>Total</dt><dd><strong>{inr(totals.total)}</strong>{draft.gst_applied ? ` incl. ${inr(totals.cgst + totals.sgst + totals.igst)} GST` : ''}</dd>
            </dl>
            <div className="field"><label htmlFor="inv-date">Invoice date</label><input id="inv-date" className="input" type="date" max={todayISO()} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /><span className="hint">Today, or up to 30 days back.</span></div>
            {err && <div className="error">{err}</div>}
            <button className="btn small" disabled={busy} onClick={() => void issue()}>Issue invoice</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Invoices for one booking, on the booking page. */
export function BookingInvoices({ bookingId }: { bookingId: string }) {
  const { can } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    supabase.from('invoices').select('id,number,status,total,balance_due,issue_date').eq('booking_id', bookingId).order('created_at')
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, [bookingId]);
  if (!can('invoices', 2)) return null;
  return (
    <div className="a-panel">
      <h3>Invoices</h3>
      {rows === null ? null : rows.length === 0 ? <p className="small muted">No invoice yet.</p> : rows.map((r) => (
        <Link key={r.id} to={`/admin/invoices/${r.id}`} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--a-line)', textDecoration: 'none', color: 'inherit' }}>
          <span><strong>{r.number ?? 'Draft'}</strong><br /><span className="small muted">{r.issue_date ? formatDate(r.issue_date) : 'Not issued'} · {inr(r.total)}</span></span>
          <span className="spacer" /><Badge kind={STATUS_BADGE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
        </Link>
      ))}
      {can('invoices', 3) && <Link className="btn small" style={{ marginTop: 12 }} to={`/admin/invoices/new?booking=${bookingId}`}><Icon name="receipt" size={16} />Create invoice</Link>}
    </div>
  );
}
