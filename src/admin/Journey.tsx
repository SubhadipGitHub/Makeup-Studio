import type { CSSProperties } from 'react';
import { formatDate, todayISO } from '../lib/format';
import { Icon } from '../components/ui';
import type { Row } from './Crud';
import { moneyOf } from './Payments';

type State = 'done' | 'todo' | 'na';
interface Step { key: string; label: string; state: State; at?: string | null; note?: string }
interface Phase { key: string; label: string; steps: Step[] }

export interface JourneyProps {
  enquiry?: Row | null;
  enquiryHistory?: Row[] | null;
  booking?: Row | null;
  /** booking_status_history; when absent, steps are inferred from the current status. */
  history?: Row[] | null;
  artistAssigned?: boolean;
  payments?: Row[] | null;
  costs?: Row[] | null;
  reviews?: Row[] | null;
}

const PAST_CONFIRMED = ['confirmed', 'artist_assigned', 'deposit_received', 'completed'];

const step = (key: string, label: string, done: boolean, at?: string | null, note?: string): Step =>
  ({ key, label, state: done ? 'done' : 'todo', at: done ? at : undefined, note });

/** Builds the milestones from enquiry to closed and reviewed, from whatever data the viewer can see. */
function phases(p: JourneyProps): Phase[] {
  const { enquiry: e, enquiryHistory: eh, booking: b, history: h } = p;
  const hist = (to: string) => h?.find((x) => x.to_status === to)?.changed_at as string | undefined;
  const reached = (to: string, statuses: string[]) => Boolean(h ? hist(to) : b && statuses.includes(b.status));
  const out: Phase[] = [];

  const enq: Step[] = [];
  if (e) {
    enq.push(step('received', 'Enquiry received', true, e.created_at));
    const replied = eh?.find((x) => x.from_status === 'new');
    enq.push(step('replied', 'Replied', Boolean(replied) || e.status !== 'new', replied?.changed_at));
    const quoted = eh?.find((x) => x.to_status === 'quoted');
    enq.push(step('quoted', 'Quote sent', Boolean(quoted) || (b?.quoted_amount ?? null) !== null, quoted?.changed_at));
  }
  if (b) enq.push(step('booked', 'Date approved', true, b.created_at));
  else if (e?.status === 'closed') enq.push({ key: 'booked', label: 'Enquiry closed', state: 'done', note: e.close_reason ?? undefined });
  else enq.push(step('booked', 'Date approved', false));
  out.push({ key: 'enquiry', label: 'Enquiry', steps: enq });
  if (!b) return out;

  const confirmed = reached('confirmed', PAST_CONFIRMED);
  const completed = reached('completed', ['completed']);
  const advance = b.deposit_status === 'received' || b.deposit_status === 'refunded';
  out.push({ key: 'booking', label: 'Booking', steps: [
    step('confirmed', 'Confirmed', confirmed, hist('confirmed')),
    step('advance', 'Advance received', advance, b.deposit_received_at),
    step('artist', 'Artist assigned', Boolean(p.artistAssigned ?? ['artist_assigned', 'completed'].includes(b.status)), hist('artist_assigned')),
  ] });

  const ev: Step[] = [];
  if (p.costs) {
    const live = p.costs.filter((c) => c.status !== 'not_needed');
    const open = live.filter((c) => c.status === 'to_buy' || c.status === 'ordered').length;
    ev.push(live.length === 0 ? { key: 'supplies', label: 'Supplies', state: 'na', note: 'Nothing planned' }
      : step('supplies', 'Supplies bought', open === 0, null, open ? `${open} still to buy` : undefined));
  }
  const today = todayISO();
  ev.push(step('event', 'Event day', Boolean(b.event_date && b.event_date <= today), b.event_date, b.event_date && b.event_date > today ? formatDate(b.event_date, { day: 'numeric', month: 'short' }) : undefined));
  ev.push(step('completed', 'Completed', completed, hist('completed')));
  out.push({ key: 'event', label: 'Event', steps: ev });

  const after: Step[] = [];
  if (p.payments) {
    const m = moneyOf(b.quoted_amount, p.payments);
    const last = p.payments.filter((x) => x.status === 'paid').map((x) => x.paid_at as string).sort().pop();
    after.push(m.quote > 0 ? step('paid', 'Paid in full', m.balance <= 0, last) : { key: 'paid', label: 'Paid in full', state: 'todo', note: 'No quote yet' });
  }
  const reviewed = (p.reviews ?? []).map((r) => r.created_at as string).sort()[0];
  after.push(step('review_asked', 'Review requested', Boolean(b.review_requested_at || reviewed), b.review_requested_at ?? reviewed));
  if (p.reviews) after.push(step('review', 'Review received', Boolean(reviewed), reviewed));
  after.push(step('closed', 'Closed', Boolean(b.closed_at), b.closed_at));
  out.push({ key: 'after', label: 'After the event', steps: after });
  return out;
}

/** The whole journey of one enquiry or booking, in four phases. */
export function Journey(props: JourneyProps) {
  const ph = phases(props);
  const cancelled = props.booking?.status === 'cancelled';
  const all = ph.flatMap((x) => x.steps);
  const current = cancelled ? undefined : all.find((s) => s.state === 'todo');
  const done = all.filter((s) => s.state === 'done').length;
  const counted = all.filter((s) => s.state !== 'na').length;
  return (
    <div className={`journey ${cancelled ? 'is-cancelled' : ''}`}>
      <div className="journey-head">
        <div className="journey-bar" role="progressbar" aria-valuemin={0} aria-valuemax={counted} aria-valuenow={done} aria-label="Journey progress">
          <i style={{ width: `${(done / Math.max(1, counted)) * 100}%` }} />
        </div>
        <span className="small muted">{cancelled ? 'Cancelled' : props.booking?.closed_at ? 'Closed' : current ? <>Next: <b>{current.label}</b></> : 'All done'}</span>
      </div>
      <div className="journey-phases">
        {ph.map((phase, pi) => (
          <section key={phase.key} className="journey-phase" style={{ '--i': pi } as CSSProperties}>
            <h4>{phase.label}</h4>
            <ol>
              {phase.steps.map((s) => (
                <li key={s.key} className={`is-${s.state} ${s === current ? 'is-current' : ''}`}>
                  <span className="journey-dot" aria-hidden="true">{s.state === 'done' && <Icon name="check" size={11} />}</span>
                  <span className="journey-label">{s.label}<span className="visually-hidden">{s.state === 'done' ? ' (done)' : s === current ? ' (next)' : ''}</span></span>
                  {(s.at || s.note) && <span className="journey-when">{s.at ? formatDate(s.at, { day: 'numeric', month: 'short' }) : s.note}</span>}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
