-- Business logic: public RPCs (enquiries, catalogue, tracking) and admin RPCs (lifecycle)

-- ---------------------------------------------------------------------------
-- Booking status guard: status may only change through change_booking_status()
-- (runs as invoker so current_user reflects the API role)
-- ---------------------------------------------------------------------------
create or replace function public.guard_booking_status() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and new.status is distinct from old.status then
    raise exception 'Use change_booking_status() to change a booking status';
  end if;
  if current_user in ('authenticated', 'anon') and (new.deposit_status is distinct from old.deposit_status) then
    raise exception 'Use record_deposit() / record_refund() to change deposit status';
  end if;
  return new;
end $$;
create trigger trg_guard_booking_status before update on public.bookings for each row execute function public.guard_booking_status();

-- ---------------------------------------------------------------------------
-- References
-- ---------------------------------------------------------------------------
create or replace function public.new_reference() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prefix text;
  v_ref text;
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select coalesce(nullif(trim(reference_prefix), ''), 'ENQ') into v_prefix from public.studio_settings where id = 1;
  loop
    v_ref := upper(coalesce(v_prefix, 'ENQ')) || '-' || to_char(now(), 'YYMM') || '-' ||
      (select string_agg(substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1), '') from generate_series(1, 5));
    exit when not exists (select 1 from public.enquiries where reference = v_ref);
  end loop;
  return v_ref;
end $$;
revoke execute on function public.new_reference() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: submit an enquiry (booking form, package builder, masterclass)
-- ---------------------------------------------------------------------------
create or replace function public.submit_enquiry(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_phone text := trim(coalesce(p ->> 'phone', ''));
  v_digits text := regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g');
  v_email text := nullif(trim(coalesce(p ->> 'email', '')), '');
  v_type text := coalesce(nullif(p ->> 'type', ''), 'booking');
  v_source text := coalesce(nullif(p ->> 'source', ''), 'form');
  v_customer uuid;
  v_ref text;
  v_dates date[];
  v_pkg uuid;
  v_id uuid;
begin
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Please enter your name'; end if;
  if length(v_digits) < 10 or length(v_digits) > 15 then raise exception 'Please enter a valid phone number'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Please agree to be contacted about this enquiry'; end if;
  if v_type not in ('booking', 'package', 'masterclass', 'general') then raise exception 'Invalid enquiry type'; end if;
  if v_source not in ('form', 'builder') then v_source := 'form'; end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address'; end if;
  if length(coalesce(p ->> 'message', '')) > 4000 then raise exception 'Message is too long'; end if;

  select coalesce(array_agg(d::date order by d::date), '{}') into v_dates
  from (select jsonb_array_elements_text(coalesce(p -> 'event_dates', '[]'::jsonb)) d limit 10) x
  where d ~ '^\d{4}-\d{2}-\d{2}$';

  -- Find or create the customer by phone (duplicate detection)
  select id into v_customer from public.customers
  where phone_norm = right(v_digits, 10) order by created_at desc limit 1;

  if v_customer is null then
    insert into public.customers(name, phone, whatsapp_same, whatsapp, email, preferred_language, preferred_contact, consent_contact, consent_at)
    values (v_name, v_phone, coalesce((p ->> 'whatsapp_same')::boolean, true), nullif(p ->> 'whatsapp', ''), v_email,
            nullif(p ->> 'preferred_language', ''), nullif(p ->> 'preferred_contact', ''), true, now())
    returning id into v_customer;
  else
    update public.customers set
      name = v_name,
      email = coalesce(v_email, email),
      whatsapp_same = coalesce((p ->> 'whatsapp_same')::boolean, whatsapp_same),
      whatsapp = coalesce(nullif(p ->> 'whatsapp', ''), whatsapp),
      preferred_contact = coalesce(nullif(p ->> 'preferred_contact', ''), preferred_contact),
      preferred_language = coalesce(nullif(p ->> 'preferred_language', ''), preferred_language),
      consent_contact = true, consent_at = now()
    where id = v_customer;
  end if;

  if nullif(p ->> 'saved_package_token', '') is not null then
    select id into v_pkg from public.saved_packages where share_token = p ->> 'saved_package_token';
    if v_pkg is not null then update public.saved_packages set customer_id = v_customer where id = v_pkg and customer_id is null; end if;
  end if;

  v_ref := public.new_reference();
  insert into public.enquiries(reference, customer_id, source, type, event_dates, date_flexible, looks, venue, area,
    visit_type, people_count, preferred_time, message, saved_package_id, package_summary, utm)
  values (
    v_ref, v_customer, v_source, v_type, v_dates,
    coalesce((p ->> 'date_flexible')::boolean, false),
    coalesce((select array_agg(left(x, 60)) from (select jsonb_array_elements_text(coalesce(p -> 'looks', '[]'::jsonb)) x limit 20) l), '{}'),
    left(nullif(p ->> 'venue', ''), 300),
    left(nullif(p ->> 'area', ''), 200),
    left(nullif(p ->> 'visit_type', ''), 60),
    nullif(p ->> 'people_count', '')::int,
    left(nullif(p ->> 'preferred_time', ''), 60),
    nullif(p ->> 'message', ''),
    v_pkg,
    case when jsonb_typeof(p -> 'package_summary') = 'object' then p -> 'package_summary' end,
    case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' end
  ) returning id into v_id;

  insert into public.notifications(recipient, channel, template, payload, status, enquiry_id)
  values ('studio', 'whatsapp', 'new_enquiry', jsonb_build_object('reference', v_ref), 'not_connected', v_id);

  return jsonb_build_object('reference', v_ref, 'tracking_enabled', public.switch_on('online_booking_confirmation'));
end $$;
grant execute on function public.submit_enquiry(jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: catalogue with prices masked when price display is off
-- ---------------------------------------------------------------------------
create or replace function public.public_catalog() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_show boolean := public.switch_on('price_display');
begin
  return jsonb_build_object(
    'prices_visible', v_show,
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'name', s.name, 'name_local', s.name_local, 'summary', s.summary,
        'description', s.description, 'inclusions', s.inclusions, 'duration_text', s.duration_text,
        'starting_price', case when v_show then s.starting_price end,
        'images', s.images, 'faq', s.faq, 'look_category_id', s.look_category_id,
        'add_ons', coalesce((
          select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'name_local', a.name_local,
                   'price', case when v_show then a.price end) order by a.sort_order)
          from public.add_ons a where a.service_id = s.id and a.visible), '[]'::jsonb)
      ) order by s.sort_order)
      from public.services s where s.visible), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'slug', t.slug, 'name', t.name, 'name_local', t.name_local, 'description', t.description,
        'inclusions', t.inclusions, 'price', case when v_show then t.price end,
        'default_selections', t.default_selections, 'featured', t.featured
      ) order by t.sort_order)
      from public.package_templates t where t.visible), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'key', g.key, 'name', g.name, 'name_local', g.name_local, 'help_text', g.help_text, 'type', g.type,
        'options', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', o.id, 'key', o.key, 'name', o.name, 'name_local', o.name_local, 'description', o.description,
            'price', case when v_show then o.price end, 'included', o.included, 'image_url', o.image_url, 'rules', o.rules
          ) order by o.sort_order)
          from public.options o where o.group_id = g.id and o.visible), '[]'::jsonb)
      ) order by g.sort_order)
      from public.option_groups g where g.visible), '[]'::jsonb)
  );
end $$;
grant execute on function public.public_catalog() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: saved / shared packages
-- ---------------------------------------------------------------------------
create or replace function public.save_package(p_template uuid, p_selections jsonb, p_total numeric default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_token text;
begin
  if jsonb_typeof(p_selections) <> 'object' or length(p_selections::text) > 20000 then raise exception 'Invalid package'; end if;
  insert into public.saved_packages(template_id, selections, estimated_total)
  values (p_template, p_selections, case when public.switch_on('price_display') then p_total end)
  returning share_token into v_token;
  return v_token;
end $$;
grant execute on function public.save_package(uuid, jsonb, numeric) to anon, authenticated;

create or replace function public.get_saved_package(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('token', share_token, 'template_id', template_id, 'selections', selections, 'created_at', created_at)
  from public.saved_packages where share_token = p_token
$$;
grant execute on function public.get_saved_package(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: date availability guidance (never confirms anything)
-- ---------------------------------------------------------------------------
create or replace function public.check_date(p_date date) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_cap int; v_count int;
begin
  if p_date is null then return 'please_ask'; end if;
  if p_date < current_date then return 'past'; end if;
  if exists (select 1 from public.availability where date = p_date and artist_id is null and state in ('blocked', 'leave')) then
    return 'please_ask';
  end if;
  select daily_booking_capacity into v_cap from public.studio_settings where id = 1;
  select count(*) into v_count from public.bookings
  where status not in ('cancelled', 'completed') and (event_date = p_date or p_date = any(event_dates));
  if v_count >= coalesce(v_cap, 1) then return 'please_ask'; end if;
  return 'looks_available';
end $$;
grant execute on function public.check_date(date) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: track an enquiry (only when online booking confirmation is ON)
-- Verification = reference + phone on file. Replace with OTP once SMS/WhatsApp is connected.
-- ---------------------------------------------------------------------------
create or replace function public.track_enquiry(p_reference text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_e public.enquiries;
  v_b public.bookings;
begin
  if not public.switch_on('online_booking_confirmation') then
    raise exception 'Online status tracking is not available. Please contact the studio on WhatsApp.';
  end if;
  select e.* into v_e from public.enquiries e join public.customers c on c.id = e.customer_id
  where upper(e.reference) = upper(trim(p_reference))
    and c.phone_norm = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  if not found then return null; end if;
  select * into v_b from public.bookings where enquiry_id = v_e.id order by created_at desc limit 1;
  return jsonb_build_object(
    'reference', v_e.reference,
    'type', v_e.type,
    'created_at', v_e.created_at,
    'event_dates', v_e.event_dates,
    'enquiry_status', v_e.status,
    'booking_status', v_b.status,
    'event_date', v_b.event_date,
    'deposit_status', v_b.deposit_status,
    'artists', coalesce((select jsonb_agg(a.name) from public.booking_artists ba join public.artists a on a.id = ba.artist_id
                         where ba.booking_id = v_b.id and a.public_profile), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.changed_at, 'new_date', h.new_date) order by h.changed_at)
                         from public.booking_status_history h where h.booking_id = v_b.id), '[]'::jsonb)
  );
end $$;
grant execute on function public.track_enquiry(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: artists with public profiles only (no contact details)
-- ---------------------------------------------------------------------------
create or replace function public.public_artists() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'speciality', speciality, 'photo_url', photo_url,
           'bio', bio, 'bio_local', bio_local) order by created_at), '[]'::jsonb)
  from public.artists where public_profile and permission_granted and active
$$;
grant execute on function public.public_artists() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- PUBLIC: leave a review for a completed booking (moderated before publishing)
-- ---------------------------------------------------------------------------
create or replace function public.submit_review(p_reference text, p_phone text, p_name text, p_rating int,
  p_text text, p_permission boolean, p_photo_consent boolean default false) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings;
begin
  if length(trim(coalesce(p_text, ''))) < 5 or length(p_text) > 3000 then raise exception 'Please write a short review'; end if;
  select b.* into v_b from public.bookings b join public.customers c on c.id = b.customer_id
  where upper(b.reference) = upper(trim(p_reference))
    and c.phone_norm = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    and b.status = 'completed';
  if not found then raise exception 'We could not find a completed booking with these details'; end if;
  insert into public.reviews(customer_id, booking_id, display_name, rating, text, permission_to_publish, photo_consent)
  values (v_b.customer_id, v_b.id, left(trim(p_name), 80), p_rating, trim(p_text), coalesce(p_permission, false), coalesce(p_photo_consent, false));
  return true;
end $$;
grant execute on function public.submit_review(text, text, text, int, text, boolean, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- ADMIN: convert an enquiry into a booking (status Approved)
-- ---------------------------------------------------------------------------
create or replace function public.convert_enquiry(p_enquiry uuid, p_event_date date default null,
  p_quoted numeric default null, p_note text default null) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_e public.enquiries; v_id uuid;
begin
  if not (public.can('enquiries', 3) and public.can('bookings', 3)) then raise exception 'Not allowed'; end if;
  select * into v_e from public.enquiries where id = p_enquiry for update;
  if not found then raise exception 'Enquiry not found'; end if;
  if v_e.status in ('converted', 'closed') then raise exception 'This enquiry is already %', v_e.status; end if;

  insert into public.bookings(reference, enquiry_id, customer_id, status, event_date, event_dates, location, snapshot, quoted_amount, notes)
  values (v_e.reference, v_e.id, v_e.customer_id, 'approved',
          coalesce(p_event_date, v_e.event_dates[1]), v_e.event_dates,
          nullif(concat_ws(', ', v_e.venue, v_e.area), ''),
          jsonb_build_object('looks', v_e.looks, 'people_count', v_e.people_count, 'visit_type', v_e.visit_type,
                             'package', v_e.package_summary, 'message', v_e.message, 'type', v_e.type),
          p_quoted, p_note)
  returning id into v_id;

  insert into public.booking_status_history(booking_id, from_status, to_status, changed_by, note, new_date)
  values (v_id, 'enquiry', 'approved', auth.uid(), p_note, coalesce(p_event_date, v_e.event_dates[1]));

  update public.enquiries set status = 'converted' where id = v_e.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: booking lifecycle transitions
-- Enquiry -> Approved -> Confirmed -> Artist assigned <-> Deposit received -> Completed
-- Any active -> Cancelled; Confirmed/Artist assigned/Deposit -> Rescheduled -> Confirmed
-- ---------------------------------------------------------------------------
create or replace function public.allowed_booking_transitions(p_from text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_from
    when 'approved' then array['confirmed', 'cancelled']
    when 'confirmed' then array['artist_assigned', 'deposit_received', 'rescheduled', 'cancelled']
    when 'artist_assigned' then array['deposit_received', 'completed', 'rescheduled', 'cancelled']
    when 'deposit_received' then array['artist_assigned', 'completed', 'rescheduled', 'cancelled']
    when 'rescheduled' then array['confirmed', 'cancelled']
    else array[]::text[] end
$$;

create or replace function public.change_booking_status(p_booking uuid, p_to text, p_note text default null,
  p_new_date date default null) returns public.bookings
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if not (public.can('bookings', 3) or (p_to = 'completed' and public.is_assigned_artist(p_booking))) then
    raise exception 'Not allowed';
  end if;
  if not (p_to = any(public.allowed_booking_transitions(v_b.status))) then
    raise exception 'A booking cannot move from % to %', v_b.status, p_to;
  end if;
  if p_to = 'cancelled' and coalesce(trim(p_note), '') = '' then raise exception 'Please give a reason for the cancellation'; end if;
  if p_to = 'rescheduled' and p_new_date is null then raise exception 'Please choose the new date'; end if;
  if p_to = 'rescheduled' and p_new_date = v_b.event_date then raise exception 'The new date is the same as the current date'; end if;

  insert into public.booking_status_history(booking_id, from_status, to_status, changed_by, note, old_date, new_date)
  values (p_booking, v_b.status, p_to, auth.uid(), p_note,
          case when p_to = 'rescheduled' then v_b.event_date end,
          case when p_to = 'rescheduled' then p_new_date end);

  update public.bookings set
    status = p_to,
    event_date = case when p_to = 'rescheduled' then p_new_date else event_date end,
    event_dates = case when p_to = 'rescheduled' then array[p_new_date] else event_dates end,
    cancellation_reason = case when p_to = 'cancelled' then p_note else cancellation_reason end
  where id = p_booking returning * into v_b;
  return v_b;
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: advance (deposit) and refunds — amounts are never hard-coded
-- ---------------------------------------------------------------------------
create or replace function public.record_deposit(p_booking uuid, p_amount numeric, p_method text, p_note text default null)
returns public.bookings
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings;
begin
  if not public.can('deposits', 3) then raise exception 'Not allowed'; end if;
  if p_method is not null and p_method not in ('offline', 'online') then raise exception 'Invalid method'; end if;
  select * into v_b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_b.status not in ('confirmed', 'artist_assigned', 'deposit_received', 'rescheduled') then
    raise exception 'Record the advance after the booking is confirmed';
  end if;
  update public.bookings set deposit_status = 'received', deposit_amount = p_amount, deposit_method = p_method,
    deposit_received_at = now() where id = p_booking;
  if v_b.status in ('confirmed', 'artist_assigned') and not exists (
       select 1 from public.booking_status_history where booking_id = p_booking and to_status = 'deposit_received') then
    perform public.change_booking_status(p_booking, 'deposit_received', coalesce(p_note, 'Advance received'));
  end if;
  select * into v_b from public.bookings where id = p_booking;
  return v_b;
end $$;

create or replace function public.record_refund(p_booking uuid, p_amount numeric, p_status text, p_reason text)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings; v_id uuid;
begin
  if not public.can('deposits', 3) then raise exception 'Not allowed'; end if;
  if p_status not in ('pending', 'paid', 'declined') then raise exception 'Invalid refund status'; end if;
  select * into v_b from public.bookings where id = p_booking;
  if not found then raise exception 'Booking not found'; end if;
  if v_b.status <> 'cancelled' then raise exception 'Refunds can only be recorded against a cancelled booking'; end if;
  insert into public.refunds(booking_id, amount, status, reason, recorded_by)
  values (p_booking, p_amount, p_status, p_reason, auth.uid()) returning id into v_id;
  if p_status = 'paid' then update public.bookings set deposit_status = 'refunded' where id = p_booking; end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: assign artists with conflict warnings
-- ---------------------------------------------------------------------------
create or replace function public.assign_artist(p_booking uuid, p_artist uuid, p_force boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings; v_conflicts jsonb;
begin
  if not (public.can('artists', 3) and public.can('bookings', 3)) then raise exception 'Not allowed'; end if;
  select * into v_b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_b.status in ('cancelled', 'completed') then raise exception 'This booking is %', v_b.status; end if;
  if not exists (select 1 from public.artists where id = p_artist and active) then raise exception 'Artist not found or inactive'; end if;

  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_conflicts from (
    select jsonb_build_object('type', 'booking', 'reference', b.reference, 'date', b.event_date) c
    from public.booking_artists ba join public.bookings b on b.id = ba.booking_id
    where ba.artist_id = p_artist and b.id <> p_booking and b.status not in ('cancelled', 'completed')
      and b.event_date is not null and b.event_date = v_b.event_date
    union all
    select jsonb_build_object('type', a.state, 'date', a.date, 'note', a.note)
    from public.availability a
    where (a.artist_id = p_artist or a.artist_id is null) and a.state in ('blocked', 'leave') and a.date = v_b.event_date
  ) x;

  if jsonb_array_length(v_conflicts) > 0 and not p_force then
    return jsonb_build_object('assigned', false, 'conflicts', v_conflicts);
  end if;

  insert into public.booking_artists(booking_id, artist_id, assigned_by) values (p_booking, p_artist, auth.uid())
  on conflict do nothing;

  if v_b.status = 'confirmed' then
    perform public.change_booking_status(p_booking, 'artist_assigned', 'Artist assigned');
  end if;
  insert into public.notifications(recipient, channel, template, payload, status, booking_id)
  values (p_artist::text, null, 'artist_assigned', jsonb_build_object('reference', v_b.reference, 'date', v_b.event_date), 'internal', p_booking);
  return jsonb_build_object('assigned', true, 'conflicts', v_conflicts);
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: dashboard summary
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  v := jsonb_build_object(
    'new_enquiries', (select count(*) from public.enquiries where status = 'new'),
    'open_enquiries', (select count(*) from public.enquiries where status in ('new', 'contacted', 'quoted', 'waiting')),
    'enquiries_30d', (select count(*) from public.enquiries where created_at > now() - interval '30 days'),
    'upcoming_bookings', (select count(*) from public.bookings where status not in ('cancelled', 'completed') and event_date >= current_date),
    'awaiting_advance', (select count(*) from public.bookings where status in ('confirmed', 'artist_assigned') and deposit_status = 'none'),
    'unassigned', (select count(*) from public.bookings b where status in ('confirmed', 'deposit_received')
                    and not exists (select 1 from public.booking_artists ba where ba.booking_id = b.id)),
    'pending_reviews', (select count(*) from public.reviews where state = 'pending'),
    'items_needing_review', (select (select count(*) from public.services where needs_review)
                                  + (select count(*) from public.package_templates where needs_review)
                                  + (select count(*) from public.options where needs_review)
                                  + (select count(*) from public.faqs where needs_review)
                                  + (select count(*) from public.content_pages where needs_review))
  );
  if public.can('reports', 2) then
    v := v || jsonb_build_object(
      'advance_received_month', (select coalesce(sum(deposit_amount), 0) from public.bookings
                                  where deposit_received_at >= date_trunc('month', now())),
      'quoted_by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'amount', amt) order by m) from (
          select to_char(date_trunc('month', event_date), 'YYYY-MM') m, sum(coalesce(quoted_amount, 0)) amt
          from public.bookings where status not in ('cancelled') and event_date >= date_trunc('month', now()) - interval '5 months'
            and event_date < date_trunc('month', now()) + interval '7 months'
          group by 1) q), '[]'::jsonb)
    );
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: privacy — forget a customer (anonymise enquiries, delete record)
-- ---------------------------------------------------------------------------
create or replace function public.forget_customer(p_customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('customers', 4) then raise exception 'Not allowed'; end if;
  update public.enquiries set message = null, venue = null, area = null, package_summary = null, utm = null
  where customer_id = p_customer;
  update public.reviews set display_name = null, photo_url = null where customer_id = p_customer;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id)
  select auth.uid(), email, 'delete_request', 'customers', p_customer::text from public.staff where id = auth.uid();
  delete from public.customers where id = p_customer;
end $$;

-- Admin RPCs are callable only by signed-in users (they check permissions themselves)
revoke execute on function public.convert_enquiry(uuid, date, numeric, text) from public, anon;
grant execute on function public.convert_enquiry(uuid, date, numeric, text) to authenticated;
revoke execute on function public.change_booking_status(uuid, text, text, date) from public, anon;
grant execute on function public.change_booking_status(uuid, text, text, date) to authenticated;
revoke execute on function public.record_deposit(uuid, numeric, text, text) from public, anon;
grant execute on function public.record_deposit(uuid, numeric, text, text) to authenticated;
revoke execute on function public.record_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.record_refund(uuid, numeric, text, text) to authenticated;
revoke execute on function public.assign_artist(uuid, uuid, boolean) from public, anon;
grant execute on function public.assign_artist(uuid, uuid, boolean) to authenticated;
revoke execute on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
revoke execute on function public.forget_customer(uuid) from public, anon;
grant execute on function public.forget_customer(uuid) to authenticated;
revoke execute on function public.log_action(text, text, text, jsonb) from public, anon;
grant execute on function public.log_action(text, text, text, jsonb) to authenticated;
revoke execute on function public.claim_first_admin() from public, anon;
grant execute on function public.claim_first_admin() to authenticated;
