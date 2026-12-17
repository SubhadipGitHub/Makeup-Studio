-- Privacy (Digital Personal Data Protection Act 2023 and DPDP Rules 2025).
--
-- 1. Erasure. forget_customer() used to leave internal notes, booking locations and notes,
--    review text and the email addresses and payloads of sent notifications. It now clears
--    all of them. Issued invoices keep their copy of the client's details: tax law requires
--    it (CGST Act s.36), and DPDP s.8(7) allows retention a law requires.
-- 2. Access. customer_data_export() returns everything held about one client, for a
--    request to see their data (DPDP s.11).
-- 3. Retention (DPDP s.8(7), Rule 8). A daily job:
--    * clears the free text of enquiries that never became a booking, 12 months after
--      their last update, and erases clients with nothing more recent;
--    * erases clients whose last booking or invoice is more than 8 years old;
--    * after one year, removes personal data from logs: audit snapshots, IP addresses,
--      rate-limit records and notification recipients. Rule 8(3) requires processing logs
--      to be kept for at least one year, so nothing is cleared sooner.
--
-- Depends on 0011 (invoices).

-- ---------------------------------------------------------------------------
-- Erase one client's personal data. Internal: no permission check, not callable by API roles.
-- ---------------------------------------------------------------------------
create or replace function public.erase_customer_data(p_customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_enq uuid[]; v_bk uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_enq from public.enquiries where customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_bk from public.bookings where customer_id = p_customer;

  update public.enquiries set message = null, venue = null, area = null, package_summary = null, utm = null,
    internal_notes = null, close_reason = null, preferred_time = null
  where id = any(v_enq);
  update public.bookings set location = null, notes = null, snapshot = null, cancellation_reason = null
  where id = any(v_bk);
  update public.booking_status_history set note = null where booking_id = any(v_bk) and note is not null;
  update public.refunds set reason = null where booking_id = any(v_bk) and reason is not null;
  update public.notifications set recipient = null, payload = null
  where enquiry_id = any(v_enq) or booking_id = any(v_bk);
  delete from public.reviews where customer_id = p_customer;
  delete from public.saved_packages where customer_id = p_customer;
  delete from public.invoices where customer_id = p_customer and status = 'draft';
  delete from public.customers where id = p_customer;
end $$;
revoke execute on function public.erase_customer_data(uuid) from public, anon, authenticated;

-- ADMIN: forget a client on request.
create or replace function public.forget_customer(p_customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('customers', 4) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.customers where id = p_customer) then raise exception 'Client not found'; end if;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id)
  select auth.uid(), email, 'delete_request', 'customers', p_customer::text from public.staff where id = auth.uid();
  perform public.erase_customer_data(p_customer);
end $$;
revoke execute on function public.forget_customer(uuid) from public, anon;
grant execute on function public.forget_customer(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- ADMIN: everything held about one client, for an access request.
-- ---------------------------------------------------------------------------
create or replace function public.customer_data_export(p_customer uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.can('customers', 4) then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'exported_at', now(),
    'client', to_jsonb(c) - 'phone_norm' - 'account_id',
    'enquiries', coalesce((select jsonb_agg(to_jsonb(e) - 'assigned_to' order by e.created_at) from public.enquiries e where e.customer_id = c.id), '[]'::jsonb),
    'bookings', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at) from public.bookings b where b.customer_id = c.id), '[]'::jsonb),
    'booking_history', coalesce((select jsonb_agg(jsonb_build_object('booking', b.reference, 'from', h.from_status, 'to', h.to_status,
        'old_date', h.old_date, 'new_date', h.new_date, 'at', h.changed_at, 'note', h.note) order by h.changed_at)
      from public.booking_status_history h join public.bookings b on b.id = h.booking_id where b.customer_id = c.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(to_jsonb(r) - 'moderated_by' order by r.created_at) from public.reviews r where r.customer_id = c.id), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('number', i.number, 'status', i.status, 'date', i.issue_date,
        'billed_to', i.recipient, 'lines', i.lines, 'total', i.total) order by i.created_at)
      from public.invoices i where i.customer_id = c.id), '[]'::jsonb),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('channel', n.channel, 'to', n.recipient, 'template', n.template,
        'status', n.status, 'at', coalesce(n.sent_at, n.created_at)) order by n.created_at)
      from public.notifications n
      where n.enquiry_id in (select id from public.enquiries where customer_id = c.id)
         or n.booking_id in (select id from public.bookings where customer_id = c.id)), '[]'::jsonb)
  ) into v
  from public.customers c where c.id = p_customer;
  if v is null then raise exception 'Client not found'; end if;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id)
  select auth.uid(), email, 'export', 'customers', p_customer::text from public.staff where id = auth.uid();
  return v;
end $$;
revoke execute on function public.customer_data_export(uuid) from public, anon;
grant execute on function public.customer_data_export(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Retention. Runs daily; returns what it did.
-- ---------------------------------------------------------------------------
create or replace function public.apply_retention() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_enq int; v_cust int := 0; v_audit int; v_rate int; v_notif int; c uuid;
  v_personal text[] := array['customers', 'enquiries', 'bookings', 'booking_artists', 'refunds', 'reviews',
    'invoices', 'staff', 'artists', 'availability', 'portfolio_items', 'orders'];
begin
  -- Clients with no enquiry activity for 12 months and no booking or invoice in the last 8 years.
  -- Runs first: clearing enquiry text below touches updated_at, which would make these clients look active.
  for c in
    select cu.id from public.customers cu
    where cu.updated_at < now() - interval '12 months'
      and not exists (select 1 from public.enquiries e where e.customer_id = cu.id and e.updated_at >= now() - interval '12 months')
      and not exists (select 1 from public.bookings b where b.customer_id = cu.id
                      and (coalesce(b.event_date, b.created_at::date) >= (now() - interval '8 years')::date
                           or b.updated_at >= now() - interval '12 months'))
      and not exists (select 1 from public.invoices i where i.customer_id = cu.id
                      and coalesce(i.issue_date, i.created_at::date) >= (now() - interval '8 years')::date)
  loop
    perform public.erase_customer_data(c);
    v_cust := v_cust + 1;
  end loop;

  -- Enquiries that never became a booking: clear their free text after 12 months without activity.
  update public.enquiries e set message = null, venue = null, area = null, package_summary = null, utm = null,
    internal_notes = null, close_reason = null, preferred_time = null
  where e.updated_at < now() - interval '12 months'
    and not exists (select 1 from public.bookings b where b.enquiry_id = e.id)
    and (e.message, e.venue, e.area, e.package_summary, e.utm, e.internal_notes, e.close_reason, e.preferred_time) is distinct from
        (null::text, null::text, null::text, null::jsonb, null::jsonb, null::text, null::text, null::text);
  get diagnostics v_enq = row_count;

  -- Logs: kept one year (Rule 8(3)), then stripped of personal data.
  update public.audit_log set before = null, after = null, ip = null, user_agent = null
  where created_at < now() - interval '1 year' and entity = any(v_personal)
    and (before is not null or after is not null or ip is not null or user_agent is not null);
  get diagnostics v_audit = row_count;
  update public.audit_log set ip = null, user_agent = null
  where created_at < now() - interval '1 year' and (ip is not null or user_agent is not null);
  delete from public.rate_events where at < now() - interval '1 year';
  get diagnostics v_rate = row_count;
  update public.notifications set recipient = null, payload = null
  where created_at < now() - interval '1 year' and (recipient is not null or payload is not null);
  get diagnostics v_notif = row_count;

  return jsonb_build_object('enquiries_cleared', v_enq, 'clients_erased', v_cust, 'audit_rows_cleared', v_audit,
    'rate_events_deleted', v_rate, 'notifications_cleared', v_notif);
end $$;
revoke execute on function public.apply_retention() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('apply-retention', '47 21 * * *', 'select public.apply_retention()');
