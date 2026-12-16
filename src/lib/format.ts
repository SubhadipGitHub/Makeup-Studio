export const PRICE_ON_ENQUIRY = 'Price on enquiry';

export function formatMoney(n: number | null | undefined, currency = 'INR'): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(n));
}

/** Price label honouring the price display switch: blank or hidden → "Price on enquiry". */
export function priceLabel(n: number | null | undefined, visible: boolean, prefix = ''): string {
  if (!visible || n === null || n === undefined) return PRICE_ON_ENQUIRY;
  return `${prefix}${formatMoney(n)}`;
}

export function formatDate(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!d) return '';
  const date = d.length === 10 ? new Date(`${d}T00:00:00`) : new Date(d);
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString('en-IN', opts);
}

export function formatDateTime(d: string | null | undefined): string {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function digits(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '');
}

export function telHref(phone: string | null | undefined, dial = '91'): string {
  const d = digits(phone);
  if (!d) return '';
  return d.length === 10 ? `tel:+${dial}${d}` : `tel:+${d}`;
}

export function whatsappHref(phone: string | null | undefined, dial = '91', text?: string): string {
  const d = digits(phone);
  if (!d) return '';
  const full = d.length === 10 ? `${dial}${d}` : d;
  return `https://wa.me/${full}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function todayISO(): string {
  const t = new Date();
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
}

export function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
