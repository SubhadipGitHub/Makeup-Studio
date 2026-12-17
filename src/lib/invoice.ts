/** GST state and union territory codes (first two digits of a GSTIN). */
export const GST_STATES: { code: string; name: string }[] = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'],
  ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'], ['97', 'Other Territory'],
].map(([code, name]) => ({ code, name }));

export const stateName = (code?: string | null) => GST_STATES.find((s) => s.code === code)?.name ?? '';

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export type DocType = 'tax_invoice' | 'bill_of_supply' | 'invoice';
export const DOC_TITLE: Record<DocType, string> = { tax_invoice: 'Tax Invoice', bill_of_supply: 'Bill of Supply', invoice: 'Invoice' };

export interface InvoiceSettings {
  legal_name: string | null;
  address: string | null;
  state_name: string;
  state_code: string;
  gst_registered: boolean;
  gstin: string | null;
  sac_code: string;
  gst_rate: number;
  number_prefix: string;
  payment_details: string | null;
  terms: string | null;
}

export interface InvoiceLine { description: string; sac?: string | null; qty: number | string; rate: number | string; amount?: number }

export interface Party {
  name?: string; trade_name?: string; address?: string; phone?: string; email?: string;
  gstin?: string; state_name?: string; state_code?: string; payment_details?: string;
}

export interface Invoice {
  id: string;
  number: string | null;
  booking_id: string | null;
  customer_id: string | null;
  status: 'draft' | 'issued' | 'cancelled';
  gst_applied: boolean;
  doc_type: DocType;
  issue_date: string | null;
  supplier: Party | null;
  recipient: Party;
  pos_state: string | null;
  pos_code: string | null;
  lines: InvoiceLine[];
  subtotal: number; discount: number; taxable: number; gst_rate: number;
  cgst: number; sgst: number; igst: number; round_off: number; total: number;
  advance_paid: number; balance_due: number;
  notes: string | null; terms: string | null;
  cancel_reason: string | null; cancelled_at: string | null;
  created_at: string;
}

export interface Totals {
  lines: (InvoiceLine & { amount: number })[];
  subtotal: number; discount: number; taxable: number; gst_rate: number;
  cgst: number; sgst: number; igst: number; round_off: number; total: number; advance_paid: number; balance_due: number;
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Mirrors public.invoice_compute() for the live preview. The server's figures are the ones saved. */
export function computeTotals(lines: InvoiceLine[], discount: unknown, gst: boolean, rate: number, intra: boolean, advance: unknown): Totals {
  const clean = lines.filter((l) => l.description.trim()).map((l) => {
    const qty = l.qty === '' ? 1 : num(l.qty);
    const amount = r2(qty * num(l.rate));
    return { ...l, qty, rate: num(l.rate), amount };
  });
  const subtotal = r2(clean.reduce((s, l) => s + l.amount, 0));
  const disc = Math.min(r2(num(discount)), subtotal);
  const taxable = r2(subtotal - disc);
  let cgst = 0; let sgst = 0; let igst = 0;
  if (gst) {
    if (intra) { cgst = Math.round(taxable * 100 * rate / 200) / 100; sgst = cgst; } else igst = Math.round(taxable * 100 * rate / 100) / 100;
  }
  const gross = r2(taxable + cgst + sgst + igst);
  const total = Math.round(gross);
  const adv = r2(num(advance));
  return { lines: clean, subtotal, discount: disc, taxable, gst_rate: gst ? rate : 0, cgst, sgst, igst, round_off: r2(total - gross), total, advance_paid: adv, balance_due: r2(total - adv) };
}

/** Rupees with paise, Indian digit grouping: ₹1,25,000.00 */
export function inr(n: number | null | undefined): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n ?? 0));
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const h = Math.floor(n / 100); const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rest) parts.push(rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? `-${ONES[rest % 10]}` : ''}`);
  return parts.join(' ');
}

/** Indian numbering in words: crore, lakh, thousand. */
export function inWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${inWords(crore)} Crore`);
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  return `Rupees ${inWords(rupees)}${paise ? ` and ${inWords(paise)} Paise` : ''} Only`;
}
