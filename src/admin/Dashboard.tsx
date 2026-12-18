import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatDateTime, formatMoney, todayISO } from '../lib/format';
import { BOOKING_STATUS_LABEL, ENQUIRY_STATUS_LABEL } from '../lib/types';
import { Dot, Help, Icon, type Tone } from '../components/ui';
import { ASkel, Badge, type Row } from './Crud';
import { MyTasksPanel } from './Tasks';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts up to n once, so the numbers feel live without being distracting. */
function useCountUp(n: number) {
  const [v, setV] = useState(reduced() ? n : 0);
  useEffect(() => {
    if (reduced()) { setV(n); return; }
    let raf = 0; const start = performance.now(); const dur = 700;
    const tick = (t: number) => { const p = Math.min(1, (t - start) / dur); setV(Math.round(n * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return v;
}

interface KpiProps { hideZero?: boolean; n: number; label: string; icon: string; tone: Tone; to?: string; alert?: boolean; help?: ReactNode; format?: (n: number) => string; index: number }

function Kpi({ n, label, icon, tone, to, alert, help, format, index }: KpiProps) {
  const v = useCountUp(Number(n) || 0);
  const body = (
    <>
      <span className={`kpi-ic tone-${tone}`}><Icon name={icon} size={18} /></span>
      {alert && <span className="kpi-alert"><Dot tone={tone} pulse /></span>}
      <div className="n">{format ? format(v) : v}</div>
      <div className="l">{label}</div>
    </>
  );
  const style = { '--i': index } as CSSProperties;
  return (
    <div className={`kpi tone-${tone} ${alert ? 'alert' : ''}`} style={style}>
      {to ? <Link to={to} className="kpi-link">{body}</Link> : <div className="kpi-link">{body}</div>}
      {help && <span className="kpi-help"><Help>{help}</Help></span>}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Dashboard() {
  const { can, staff } = useAuth();
  const { switches } = useSite();
  const [k, setK] = useState<Row | null>(null);
  const [upcoming, setUpcoming] = useState<Row[] | null>(null);
  const [recent, setRecent] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.rpc('admin_dashboard');
      if (error) setErr(errorText(error)); else setK(data as Row);
      if (can('bookings', 1)) {
        const { data: b } = await supabase.from('bookings').select('id,reference,status,event_date,location,customer:customers(name)')
          .gte('event_date', todayISO()).not('status', 'in', '(cancelled,completed)').order('event_date').limit(8);
        setUpcoming((b as Row[]) ?? []);
      }
      if (can('enquiries', 2)) {
        const { data: e } = await supabase.from('enquiries').select('id,reference,status,event_dates,looks,created_at,customer:customers(name)')
          .order('created_at', { ascending: false }).limit(8);
        setRecent((e as Row[]) ?? []);
      }
    })();
  }, [can]);

  const chart: { month: string; amount: number }[] = k?.quoted_by_month ?? [];
  const max = Math.max(1, ...chart.map((c) => Number(c.amount)));
  const thisMonth = todayISO().slice(0, 7);

  const kpis: Omit<KpiProps, 'index'>[] = [];
  if (k) {
    if (can('tasks', 1)) kpis.push({ n: k.my_tasks_due, label: 'Your tasks due', icon: 'tasks', tone: k.my_tasks_due > 0 ? 'warn' : 'idle', to: '/admin/tasks', alert: k.my_tasks_due > 0, help: 'Open tasks assigned to you that are due today or overdue.' });
    if (k.tasks_overdue !== undefined && k.tasks_overdue > 0) kpis.push({ n: k.tasks_overdue, label: 'Overdue tasks, everyone', icon: 'clock', tone: 'bad', to: '/admin/tasks', alert: true, help: 'Open tasks past their due date on open bookings, enquiries or on their own, whoever they belong to.' });
    if (k.payments_overdue !== undefined) {
      kpis.push({ n: k.payments_overdue, label: 'Payments overdue', hideZero: true, icon: 'wallet', tone: k.payments_overdue > 0 ? 'bad' : 'idle', to: '/admin/payments', alert: k.payments_overdue > 0, help: 'Scheduled payments past their due date on open bookings.' });
      kpis.push({ n: Number(k.payments_due_week), label: 'Due in the next 7 days', hideZero: true, icon: 'calendar', tone: Number(k.payments_due_week) > 0 ? 'warn' : 'idle', to: '/admin/payments', format: (v) => formatMoney(v), help: 'Total of scheduled payments due from today to a week from now.' });
    }
    if (k.supplies_to_buy !== undefined) kpis.push({ n: k.supplies_to_buy, label: 'Supplies to buy this week', hideZero: true, icon: 'cart', tone: k.supplies_to_buy > 0 ? 'warn' : 'idle', to: '/admin/procurement', help: 'Planned items not yet bought that are needed in the next 7 days.' });
    if (k.to_close !== undefined && k.to_close > 0) kpis.push({ n: k.to_close, label: 'Bookings to close', icon: 'check', tone: 'brand', to: '/admin/bookings', help: 'Completed or cancelled bookings that are not closed yet. Close them once the balance, review and costs are settled.' });
    if (can('enquiries', 2)) {
      kpis.push({ n: k.new_enquiries, label: 'New enquiries', icon: 'inbox', tone: k.new_enquiries > 0 ? 'warn' : 'idle', to: '/admin/enquiries', alert: k.new_enquiries > 0, help: 'Enquiries still marked New: nobody has replied yet.' });
      kpis.push({ n: k.open_enquiries, label: 'Open enquiries', icon: 'chat', tone: 'brand', to: '/admin/enquiries', help: 'New, contacted, quoted or waiting on the client.' });
    }
    if (can('bookings', 1)) kpis.push({ n: k.upcoming_bookings, label: 'Upcoming bookings', icon: 'calendar', tone: 'ok', to: '/admin/bookings', help: 'Bookings from today onward that are not cancelled or completed.' });
    if (can('bookings', 2)) {
      kpis.push({ n: k.awaiting_advance, label: 'Awaiting advance', hideZero: true, icon: 'wallet', tone: k.awaiting_advance > 0 ? 'warn' : 'idle', to: '/admin/bookings', alert: k.awaiting_advance > 0, help: 'Confirmed bookings with no advance recorded yet.' });
      kpis.push({ n: k.unassigned, label: 'Need an artist', hideZero: true, icon: 'brush', tone: k.unassigned > 0 ? 'bad' : 'idle', to: '/admin/bookings', alert: k.unassigned > 0, help: 'Confirmed bookings, or ones with the advance received, that have no artist assigned.' });
    }
    if (can('reviews', 2)) kpis.push({ n: k.pending_reviews, label: 'Reviews to moderate', hideZero: true, icon: 'star', tone: k.pending_reviews > 0 ? 'warn' : 'idle', to: '/admin/reviews', help: 'Client reviews waiting for approval before they can appear on the site.' });
    if (can('services', 2)) kpis.push({ n: k.items_needing_review, label: 'Marked “needs review”', hideZero: true, icon: 'alert', tone: k.items_needing_review > 0 ? 'warn' : 'idle', to: '/admin/services', alert: k.items_needing_review > 0, help: 'Services, package templates, builder options, FAQs and pages flagged to be checked.' });
    if (k.advance_received_month !== undefined) kpis.push({ n: Number(k.advance_received_month), label: 'Advance this month', icon: 'wallet', tone: 'ok', format: (n) => formatMoney(n), help: 'Total advance recorded since the start of this month.' });
  }

  return (
    <div>
      <div className="a-hello">
        <p className="a-eyebrow">{formatDate(todayISO(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1>{greeting()}{staff?.name ? `, ${staff.name.split(' ')[0]}` : ''}</h1>
      </div>
      {err && <div className="error">{err}</div>}
      {!k && !err ? <ASkel rows={4} /> : (
        <div className="kpis">{kpis.filter((p) => !(p.hideZero && !Number(p.n))).map((p, i) => <Kpi key={p.label} {...p} index={i} />)}</div>
      )}

      {can('tasks', 1) && <div style={{ marginTop: 18 }}><MyTasksPanel /></div>}

      <div className="a-grid two" style={{ marginTop: 18 }}>
        {can('bookings', 1) && (
          <section className="a-panel">
            <h3 className="a-h3"><Icon name="calendar" size={18} />Coming up<Link to="/admin/calendar" className="a-more-link">Calendar <Icon name="chevR" size={14} /></Link></h3>
            {upcoming === null ? <ASkel rows={3} /> : upcoming.length === 0 ? <p className="a-quiet">No upcoming bookings.</p> : (
              <div className="a-list">
                {upcoming.map((b) => {
                  const d = b.event_date ? new Date(`${b.event_date}T00:00:00`) : null;
                  return (
                    <Link key={b.id} to={`/admin/bookings/${b.id}`} className="a-list-item">
                      <span className={`date-tile ${b.event_date === todayISO() ? 'is-today' : ''}`}>
                        <b>{d ? d.getDate() : '–'}</b><small>{d ? d.toLocaleDateString('en-IN', { month: 'short' }) : ''}</small>
                      </span>
                      <span className="a-list-main"><strong>{b.customer?.name ?? b.reference}</strong><span className="small muted">{b.location || b.reference}</span></span>
                      <Badge kind={b.status}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        )}
        {can('enquiries', 2) && (
          <section className="a-panel">
            <h3 className="a-h3"><Icon name="inbox" size={18} />Latest enquiries<Link to="/admin/enquiries" className="a-more-link">All <Icon name="chevR" size={14} /></Link></h3>
            {recent === null ? <ASkel rows={3} /> : recent.length === 0 ? <p className="a-quiet">No enquiries yet. They arrive here from the website.</p> : (
              <div className="a-list">
                {recent.map((e) => (
                  <Link key={e.id} to={`/admin/enquiries/${e.id}`} className="a-list-item">
                    <span className="a-avatar sm" aria-hidden="true">{(e.customer?.name ?? '?').trim().charAt(0).toUpperCase()}</span>
                    <span className="a-list-main"><strong>{e.customer?.name ?? e.reference}</strong><span className="small muted">{(e.looks ?? []).join(', ') || e.reference} · {formatDateTime(e.created_at)}</span></span>
                    <Badge kind={e.status}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {chart.length > 0 && (
        <section className="a-panel" style={{ marginTop: 18 }}>
          <h3 className="a-h3"><Icon name="chart" size={18} />Quoted value by event month<Help>Sum of quoted amounts on bookings that are not cancelled, by the month of the event.</Help></h3>
          <div className="bar-chart" role="img" aria-label="Quoted value by month">
            {chart.map((c, i) => (
              <div key={c.month} className={`b ${c.month === thisMonth ? 'now' : ''}`} title={`${c.month}: ${formatMoney(Number(c.amount))}`}>
                <small>{Number(c.amount) ? formatMoney(Number(c.amount)) : ''}</small>
                <i style={{ height: `${(Number(c.amount) / max) * 100}%`, '--i': i } as CSSProperties} />
                <small>{new Date(`${c.month}-01`).toLocaleDateString('en-IN', { month: 'short' })}</small>
              </div>
            ))}
          </div>
        </section>
      )}

      {can('switches', 2) && (
        <section className="a-panel" style={{ marginTop: 18 }}>
          <h3 className="a-h3"><Icon name="toggle" size={18} />Site switches<Link to="/admin/switches" className="a-more-link">Manage <Icon name="chevR" size={14} /></Link></h3>
          <div className="a-switch-sum">
            {[
              { on: switches.online_booking_confirmation, label: 'Online booking' },
              { on: switches.price_display, label: 'Prices shown' },
              { on: switches.shop_products, label: 'Shop' },
            ].map((x) => (
              <span key={x.label} className={`a-switch-chip ${x.on ? 'is-on' : ''}`}><Dot tone={x.on ? 'ok' : 'idle'} />{x.label}<b>{x.on ? 'On' : 'Off'}</b></span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
