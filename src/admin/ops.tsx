import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { formatDate, todayISO } from '../lib/format';
import type { Row } from './Crud';

/* Shared labels and helpers for tasks, payments and procurement (migration 0014). */

export const TASK_KIND_LABEL: Record<string, string> = {
  general: 'General', prep: 'Preparation', payment: 'Payment', procurement: 'Supplies', review: 'Review',
};
export const DONE_WHEN_LABEL: Record<string, string> = {
  artist_assigned: 'Ticks itself off when an artist is assigned',
  advance_paid: 'Ticks itself off when the advance is paid',
  paid_in_full: 'Ticks itself off when the booking is paid in full',
  supplies_ready: 'Ticks itself off when every planned item is bought',
  review_requested: 'Ticks itself off when you ask for a review',
  closed: 'Ticks itself off when the booking is closed',
};
export const PAYMENT_KIND_LABEL: Record<string, string> = { advance: 'Advance', instalment: 'Instalment', balance: 'Balance', other: 'Other' };
export const PAYMENT_STATUS_LABEL: Record<string, string> = { due: 'Due', paid: 'Paid', waived: 'Waived' };
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  upi: 'UPI', cash: 'Cash', bank: 'Bank transfer', card: 'Card', online: 'Online payment', offline: 'Offline', other: 'Other',
};
export const COST_CATEGORY_LABEL: Record<string, string> = {
  makeup_products: 'Makeup products', hair: 'Hair & styling', accessories: 'Jewellery & accessories',
  travel: 'Travel', assistant: 'Assistant', food: 'Food', misc: 'Miscellaneous',
};
export const COST_STATUS_LABEL: Record<string, string> = { to_buy: 'To buy', ordered: 'Ordered', bought: 'Bought', not_needed: 'Not needed' };

export const options = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** How a due date reads today: overdue, today, tomorrow or the date. */
export function dueInfo(d: string | null | undefined, today = todayISO()): { label: string; tone: 'bad' | 'warn' | 'ok' | 'idle' } {
  if (!d) return { label: 'No date', tone: 'idle' };
  if (d < today) {
    const days = Math.round((new Date(`${today}T00:00:00`).getTime() - new Date(`${d}T00:00:00`).getTime()) / 86400000);
    return { label: days === 1 ? 'Yesterday' : `${days} days late`, tone: 'bad' };
  }
  if (d === today) return { label: 'Today', tone: 'warn' };
  if (d === addDays(today, 1)) return { label: 'Tomorrow', tone: 'ok' };
  return { label: formatDate(d, { day: 'numeric', month: 'short' }), tone: 'idle' };
}

export function DueChip({ date, done }: { date?: string | null; done?: boolean }) {
  const i = dueInfo(date);
  return <span className={`due-chip tone-${done ? 'idle' : i.tone}`} title={date ? formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : undefined}>{i.label}</span>;
}

let staffCache: Promise<Row[]> | null = null;
/** Active team members (id, name) for assignee pickers. */
export function useTeam(): Row[] {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    staffCache ??= Promise.resolve(supabase.rpc('staff_directory')).then(({ data }) => (data as Row[]) ?? []);
    let live = true;
    void staffCache.then((r) => { if (live) setRows(r); });
    return () => { live = false; };
  }, []);
  return rows;
}

export const n = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));
