-- 0017 Online payments through Razorpay payment links.
--
-- Staff create a link for a due payment (payment-link edge function), send it on WhatsApp, and the
-- client pays by UPI, card or net banking. Razorpay calls the razorpay-webhook edge function, which
-- hands the event to handle_razorpay_event(): the payment row is marked paid, and the existing
-- triggers update the booking's advance, tick the payment tasks and email the client when the
-- booking moves to "advance received". Nothing is sent to clients automatically by Razorpay.
--
-- Off until Settings → "Take payments online" is on and the Razorpay keys are saved as function secrets.

alter table public.studio_settings add column if not exists online_payments boolean not null default false;

alter table public.booking_payments
  add column if not exists link_id text unique,
  add column if not exists link_url text,
  add column if not exists link_status text check (link_status in ('created', 'paid', 'expired', 'cancelled')),
  add column if not exists link_created_at timestamptz,
  add column if not exists link_expires_at timestamptz;

-- Webhook deliveries, one row per Razorpay event id, so a repeated delivery changes nothing.
-- Only the fields used are kept: no client name, phone or email.
create table public.payment_events (
  id bigserial primary key,
  provider text not null default 'razorpay',
  event_id text not null,
  event_type text not null,
  link_id text,
  payment_ref text,
  amount_paise bigint,
  method text,
  outcome text,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);
alter table public.payment_events enable row level security;
revoke all on public.payment_events from anon, authenticated;
grant select on public.payment_events to authenticated;
create policy payment_events_read on public.payment_events for select to authenticated using (public.can('payments', 4));

-- While a link is live, the row can't be marked paid, waived, re-priced or deleted from the admin
-- (the client could pay it). Rows paid through Razorpay can't be undone here: refunds go through
-- Razorpay. Link columns are only written by the functions below.
create or replace function public.guard_payment_link() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.link_status = 'created' then raise exception 'Cancel the payment link before deleting this payment'; end if;
    if old.link_status = 'paid' and old.status = 'paid' then raise exception 'This payment was received online, so it can''t be deleted'; end if;
    return old;
  end if;
  if (new.link_id, new.link_url, new.link_status, new.link_created_at, new.link_expires_at)
     is distinct from (old.link_id, old.link_url, old.link_status, old.link_created_at, old.link_expires_at) then
    raise exception 'Payment links are created and cancelled from the Payment link button';
  end if;
  if old.link_status = 'created' and (new.status is distinct from old.status or new.amount is distinct from old.amount) then
    raise exception 'A payment link is out for this payment. Cancel the link first, so the client can''t pay twice.';
  end if;
  if old.link_status = 'paid' and old.status = 'paid'
     and (new.status, new.amount, new.paid_at, new.method, new.reference) is distinct from (old.status, old.amount, old.paid_at, old.method, old.reference) then
    raise exception 'This payment was received online through Razorpay. Refund it there; it can''t be changed here.';
  end if;
  return new;
end $$;
create trigger trg_guard_payment_link before update or delete on public.booking_payments
  for each row execute function public.guard_payment_link();

-- A paid advance moves a confirmed booking to "advance received". change_booking_status() needs a
-- signed-in member of staff, which a Razorpay webhook isn't, so server-side payments (no auth.uid())
-- write the same history row and status directly. API users can't reach this path: they always
-- have an auth.uid(), and only service_role and postgres run without one.
create or replace function public.sync_booking_advance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := coalesce((to_jsonb(new) ->> 'booking_id')::uuid, (to_jsonb(old) ->> 'booking_id')::uuid);
  v_b public.bookings; v_sum numeric; v_first timestamptz; v_online boolean;
  v_note text := coalesce(nullif(trim(to_jsonb(new) ->> 'notes'), ''), 'Advance received');
begin
  if coalesce(to_jsonb(new) ->> 'kind', '') <> 'advance' and coalesce(to_jsonb(old) ->> 'kind', '') <> 'advance' then return null; end if;
  select * into v_b from public.bookings where id = v_id for update;
  if not found or v_b.deposit_status = 'refunded' then return null; end if;
  select coalesce(sum(amount), 0), min(paid_at), coalesce(bool_or(method = 'online' or link_status = 'paid'), false)
    into v_sum, v_first, v_online
  from public.booking_payments where booking_id = v_id and kind = 'advance' and status = 'paid';
  if v_sum > 0 and v_b.status = 'approved' then raise exception 'Confirm the booking before recording the advance'; end if;
  if v_sum = 0 and coalesce(to_jsonb(old) ->> 'status', '') <> 'paid' then return null; end if;
  update public.bookings set
    deposit_status = case when v_sum > 0 then 'received' else 'none' end,
    deposit_amount = nullif(v_sum, 0),
    deposit_received_at = v_first,
    deposit_method = case when v_sum > 0 then case when v_online then 'online' else 'offline' end end
  where id = v_id;
  if v_sum > 0 and v_b.status in ('confirmed', 'artist_assigned') and not exists (
       select 1 from public.booking_status_history where booking_id = v_id and to_status = 'deposit_received') then
    if auth.uid() is null then
      insert into public.booking_status_history(booking_id, from_status, to_status, changed_by, note)
      values (v_id, v_b.status, 'deposit_received', null, v_note);
      update public.bookings set status = 'deposit_received' where id = v_id;
    else
      perform public.change_booking_status(v_id, 'deposit_received', v_note);
    end if;
  end if;
  return null;
end $$;
revoke execute on function public.sync_booking_advance() from public, anon, authenticated;

-- Called by the payment-link function with the caller's own login, so permissions are theirs.
-- 'create' returns what the link needs (and a live link to reuse); 'cancel' returns the link id.
create or replace function public.payment_link_request(p_payment uuid, p_action text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_p public.booking_payments; v_b public.bookings; v_c public.customers; v_s public.studio_settings;
begin
  if not public.can('payments', 3) then raise exception 'Not allowed'; end if;
  select * into v_s from public.studio_settings limit 1;
  if not coalesce(v_s.online_payments, false) then raise exception 'Online payments are off. Turn on “Take payments online” in Settings first.'; end if;
  select * into v_p from public.booking_payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into v_b from public.bookings where id = v_p.booking_id;

  if p_action = 'cancel' then
    if v_p.link_status is distinct from 'created' then raise exception 'There is no live payment link for this payment'; end if;
    return jsonb_build_object('link_id', v_p.link_id);
  elsif p_action <> 'create' then
    raise exception 'Unknown action';
  end if;

  if v_p.status <> 'due' then raise exception 'Only a due payment can have a payment link'; end if;
  if v_b.status = 'cancelled' or v_b.closed_at is not null then raise exception 'This booking is cancelled or closed'; end if;
  if v_p.kind = 'advance' and v_b.status = 'approved' then raise exception 'Confirm the booking before asking for the advance'; end if;
  if v_p.amount < 1 or v_p.amount > 500000 then raise exception 'Payment links are for amounts from ₹1 to ₹5,00,000'; end if;
  select * into v_c from public.customers where id = v_b.customer_id;

  return jsonb_build_object(
    'payment_id', v_p.id,
    'amount_paise', round(v_p.amount * 100)::bigint,
    'label', coalesce(nullif(btrim(v_p.label), ''), initcap(v_p.kind)),
    'due_date', v_p.due_date,
    'booking_id', v_b.id,
    'reference', v_b.reference,
    'studio', v_s.business_name,
    'dial', v_s.country_dial_code,
    'customer', case when v_c.id is null then null else jsonb_build_object(
      'name', v_c.name, 'phone', v_c.phone, 'email', nullif(btrim(v_c.email), '')) end,
    'existing', case when v_p.link_status = 'created' and coalesce(v_p.link_expires_at, 'infinity') > now() + interval '1 hour'
      then jsonb_build_object('link_id', v_p.link_id, 'url', v_p.link_url, 'expires_at', v_p.link_expires_at) end);
end $$;

-- Service role only: the payment-link function saves the link it created, or a cancellation.
create or replace function public.save_payment_link(p_payment uuid, p_link_id text, p_url text, p_expires timestamptz)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.booking_payments set link_id = p_link_id, link_url = p_url, link_status = 'created',
    link_created_at = now(), link_expires_at = p_expires
  where id = p_payment and status = 'due';
  if not found then raise exception 'Payment not found or no longer due'; end if;
end $$;

create or replace function public.set_payment_link_state(p_link_id text, p_state text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_state not in ('expired', 'cancelled') then raise exception 'Unknown state'; end if;
  update public.booking_payments set link_status = p_state where link_id = p_link_id and link_status = 'created';
  return found;
end $$;

-- A task for the team when an online payment needs a person to look at it.
create or replace function public.payment_attention(p_booking uuid, p_title text, p_notes text) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.tasks(booking_id, title, notes, kind, due_date) values (p_booking, p_title, p_notes, 'payment', public.studio_today());
$$;

-- Records a payment Razorpay reports as captured against a link. Returns what happened.
create or replace function public.record_online_payment(p_link_id text, p_payment_ref text, p_amount_paise bigint,
  p_method text, p_paid_at timestamptz) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_p public.booking_payments; v_b public.bookings; v_method text; v_amount text;
begin
  select * into v_p from public.booking_payments where link_id = p_link_id for update;
  if not found then return 'unknown_link'; end if;
  select * into v_b from public.bookings where id = v_p.booking_id;
  v_amount := '₹' || to_char(p_amount_paise / 100.0, 'FM99,99,99,990.00');

  if v_p.status = 'paid' and v_p.reference = p_payment_ref then return 'duplicate'; end if;
  if v_p.status = 'paid' then
    update public.booking_payments set link_status = 'paid' where id = v_p.id;
    perform public.payment_attention(v_b.id, 'Client paid twice: refund the online payment',
      format('%s was paid online (%s) for “%s”, which was already marked paid. Refund it in Razorpay or record it as another payment.',
             v_amount, p_payment_ref, coalesce(v_p.label, v_p.kind)));
    return 'already_paid';
  end if;
  if p_amount_paise <> round(v_p.amount * 100) then
    update public.booking_payments set link_status = 'paid' where id = v_p.id;
    perform public.payment_attention(v_b.id, 'Check an online payment: the amount differs',
      format('%s was paid online (%s) for “%s”, which is ₹%s. Record it by hand once checked.',
             v_amount, p_payment_ref, coalesce(v_p.label, v_p.kind), to_char(v_p.amount, 'FM99,99,99,990.00')));
    return 'amount_mismatch';
  end if;

  v_method := case p_method when 'upi' then 'upi' when 'card' then 'card' when 'netbanking' then 'bank' else 'online' end;
  begin
    update public.booking_payments set
      status = 'paid', paid_at = coalesce(p_paid_at, now()), method = v_method, reference = p_payment_ref, link_status = 'paid',
      notes = case when v_p.status = 'waived' then concat_ws(' · ', v_p.notes, 'Paid online after it was waived') else v_p.notes end
    where id = v_p.id;
  exception when others then
    perform public.payment_attention(v_b.id, 'Record an online payment by hand',
      format('%s was paid online (%s) for “%s”, but it couldn''t be recorded automatically: %s',
             v_amount, p_payment_ref, coalesce(v_p.label, v_p.kind), sqlerrm));
    update public.booking_payments set link_status = 'paid' where id = v_p.id;
    return 'needs_attention';
  end;
  if v_p.status = 'waived' or v_b.status = 'cancelled' then
    perform public.payment_attention(v_b.id, 'Online payment after cancellation: refund or keep',
      format('%s was paid online (%s) for “%s” after the booking was cancelled or the payment waived.',
             v_amount, p_payment_ref, coalesce(v_p.label, v_p.kind)));
    return 'paid_needs_attention';
  end if;
  return 'paid';
end $$;

-- Entry point for the razorpay-webhook function (after it has checked the signature).
create or replace function public.handle_razorpay_event(p_event_id text, p_type text, p_link_id text,
  p_payment_ref text, p_amount_paise bigint, p_method text, p_paid_at timestamptz) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_row bigint; v_outcome text;
begin
  insert into public.payment_events(provider, event_id, event_type, link_id, payment_ref, amount_paise, method)
  values ('razorpay', p_event_id, p_type, p_link_id, p_payment_ref, p_amount_paise, p_method)
  on conflict (provider, event_id) do nothing
  returning id into v_row;
  if v_row is null then return 'duplicate'; end if;

  v_outcome := case
    when p_link_id is null then 'ignored'
    when p_type = 'payment_link.paid' then public.record_online_payment(p_link_id, p_payment_ref, p_amount_paise, p_method, p_paid_at)
    when p_type = 'payment_link.expired' then case when public.set_payment_link_state(p_link_id, 'expired') then 'expired' else 'ignored' end
    when p_type = 'payment_link.cancelled' then case when public.set_payment_link_state(p_link_id, 'cancelled') then 'cancelled' else 'ignored' end
    else 'ignored' end;
  update public.payment_events set outcome = v_outcome where id = v_row;
  return v_outcome;
end $$;

revoke execute on function public.guard_payment_link() from public, anon, authenticated;
revoke execute on function public.payment_link_request(uuid, text) from public, anon;
grant execute on function public.payment_link_request(uuid, text) to authenticated;
revoke execute on function public.save_payment_link(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.set_payment_link_state(text, text) from public, anon, authenticated;
revoke execute on function public.payment_attention(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.record_online_payment(text, text, bigint, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.handle_razorpay_event(text, text, text, text, bigint, text, timestamptz) from public, anon, authenticated;
grant execute on function public.save_payment_link(uuid, text, text, timestamptz) to service_role;
grant execute on function public.set_payment_link_state(text, text) to service_role;
grant execute on function public.handle_razorpay_event(text, text, text, text, bigint, text, timestamptz) to service_role;
