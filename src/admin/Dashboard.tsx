import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { formatDate, formatDateTime, formatMoney, todayISO } from '../lib/format';
import { BOOKING_STATUS_LABEL, ENQUIRY_STATUS_LABEL } from '../lib/types';
import { Badge, type Row } from './Crud';

export default function Dashboard() {
  const { can, staff } = useAuth();
  const { switches } = useSite();
  const [k, setK] = useState<Row | null>(null);
  const [upcoming, setUpcoming] = useState<Row[]>([]);
  const [recent, setRecent] = useState<Row[]>([]);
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

  const kpi = (n: unknown, label: string, to?: string, alert?: boolean) => {
    const inner = <><div className="n">{String(n ?? '—')}</div><div className="l">{label}</div></>;
    return to ? <Link to={to} className={`kpi ${alert ? 'alert' : ''}`}>{inner}</Link> : <div className={`kpi ${alert ? 'alert' : ''}`}>{inner}</div>;
  };
  const chart: { month: string; amount: number }[] = k?.quoted_by_month ?? [];
  const max = Math.max(1, ...chart.map((c) => Number(c.amount)));

  return (
    <div>
      <div className="a-top"><h1>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}{staff?.name ? `, ${staff.name.split(' ')[0]}` : ''}</h1></div>
      {err && <div className="error">{err}</div>}
      {k && (
        <div className="kpis">
          {can('enquiries', 2) && kpi(k.new_enquiries, 'New enquiries', '/admin/enquiries', k.new_enquiries > 0)}
          {can('enquiries', 2) && kpi(k.open_enquiries, 'Open enquiries', '/admin/enquiries')}
          {can('bookings', 1) && kpi(k.upcoming_bookings, 'Upcoming bookings', '/admin/bookings')}
          {can('bookings', 2) && kpi(k.awaiting_advance, 'Awaiting advance', '/admin/bookings', k.awaiting_advance > 0)}
          {can('bookings', 2) && kpi(k.unassigned, 'Need an artist', '/admin/bookings', k.unassigned > 0)}
          {can('reviews', 2) && kpi(k.pending_reviews, 'Reviews to moderate', '/admin/reviews')}
          {can('services', 2) && kpi(k.items_needing_review, 'Items marked “needs review”', '/admin/services', k.items_needing_review > 0)}
          {k.advance_received_month !== undefined && kpi(formatMoney(Number(k.advance_received_month)), 'Advance received this month')}
        </div>
      )}

      <div className="a-grid two" style={{ marginTop: 16 }}>
        {can('bookings', 1) && (
          <div className="a-panel">
            <h3>Coming up</h3>
            {upcoming.length === 0 ? <p className="muted small">No upcoming bookings.</p> : upcoming.map((b) => (
              <Link key={b.id} to={`/admin/bookings/${b.id}`} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--a-line)', textDecoration: 'none' }}>
                <strong style={{ minWidth: 92 }}>{formatDate(b.event_date, { day: 'numeric', month: 'short' })}</strong>
                <span>{b.customer?.name ?? b.reference}<br /><span className="small muted">{b.location ?? ''}</span></span>
                <span className="spacer" /><Badge kind={b.status}>{BOOKING_STATUS_LABEL[b.status]}</Badge>
              </Link>
            ))}
          </div>
        )}
        {can('enquiries', 2) && (
          <div className="a-panel">
            <h3>Latest enquiries</h3>
            {recent.length === 0 ? <p className="muted small">No enquiries yet. They arrive here from the website and are also sent to WhatsApp.</p> : recent.map((e) => (
              <Link key={e.id} to={`/admin/enquiries/${e.id}`} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--a-line)', textDecoration: 'none' }}>
                <span>{e.customer?.name ?? e.reference}<br /><span className="small muted">{(e.looks ?? []).join(', ') || '—'} · {formatDateTime(e.created_at)}</span></span>
                <span className="spacer" /><Badge kind={e.status}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
              </Link>
            ))}
          </div>
        )}
      </div>

      {chart.length > 0 && (
        <div className="a-panel" style={{ marginTop: 16 }}>
          <h3>Quoted value by event month</h3>
          <div className="bar-chart" role="img" aria-label="Quoted value by month">
            {chart.map((c) => (
              <div key={c.month} className="b" title={`${c.month}: ${formatMoney(Number(c.amount))}`}>
                <small>{Number(c.amount) ? formatMoney(Number(c.amount)) : ''}</small>
                <i style={{ height: `${(Number(c.amount) / max) * 100}%` }} />
                <small>{new Date(`${c.month}-01`).toLocaleDateString('en-IN', { month: 'short' })}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {can('switches', 2) && (
        <div className="a-panel" style={{ marginTop: 16 }}>
          <h3>Site switches</h3>
          <div className="row">
            <Badge kind={switches.online_booking_confirmation ? 'on' : 'off'}>Online booking {switches.online_booking_confirmation ? 'on' : 'off'}</Badge>
            <Badge kind={switches.price_display ? 'on' : 'off'}>Prices {switches.price_display ? 'shown' : 'hidden'}</Badge>
            <Badge kind={switches.shop_products ? 'on' : 'off'}>Shop {switches.shop_products ? 'on' : 'off'}</Badge>
            <span className="spacer" /><Link to="/admin/switches" className="link-arrow small">Manage</Link>
          </div>
        </div>
      )}
    </div>
  );
}
