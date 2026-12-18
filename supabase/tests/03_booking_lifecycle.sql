-- Enquiry → booking → status changes, advance and artist assignment.
do $$
declare v_mgr uuid := tests.new_staff(array['studio_manager']);
  v_c uuid; v_e uuid;
begin
  insert into public.customers(name, phone, consent_contact, consent_at) values ('Lifecycle client', '9830033333', true, now()) returning id into v_c;
  insert into public.enquiries(reference, customer_id, type, event_dates, looks, venue, area)
  values (public.new_reference(), v_c, 'booking', array[public.studio_today() + 45], array['Bride', 'Reception'], 'Hall', 'Howrah')
  returning id into v_e;
  insert into public.artists(name, active) values ('Lifecycle artist', true);
  perform set_config('t.mgr', v_mgr::text, true);
  perform set_config('t.enq', v_e::text, true);
end $$;

select tests.act_as(current_setting('t.mgr')::uuid);
do $$
declare v_b uuid; v_artist uuid; r jsonb; b public.bookings;
begin
  v_b := public.convert_enquiry(current_setting('t.enq')::uuid, null, 30000, 'Agreed on call');
  select * into b from public.bookings where id = v_b;
  perform tests.ok(b.status = 'approved', 'converted enquiry is an approved booking');
  perform tests.ok(b.event_date = public.studio_today() + 45, 'booking takes the enquiry date');
  perform tests.ok(b.location = 'Hall, Howrah', 'booking location joins venue and area');
  perform tests.ok((select status from public.enquiries where id = current_setting('t.enq')::uuid) = 'converted', 'enquiry is marked converted');
  perform tests.throws(format($q$ select public.convert_enquiry(%L) $q$, current_setting('t.enq')), '%already converted%', 'an enquiry converts once');

  -- Status can't be set directly, only through the functions.
  perform tests.throws(format($q$ update public.bookings set status = 'completed' where id = %L $q$, v_b), '%', 'direct status update is blocked');
  perform tests.throws(format($q$ select public.change_booking_status(%L, 'completed') $q$, v_b), '%cannot move from approved to completed%', 'invalid transition is refused');
  perform tests.throws(format($q$ select public.record_deposit(%L, 5000, 'online') $q$, v_b), '%after the booking is confirmed%', 'advance needs a confirmed booking');

  perform public.change_booking_status(v_b, 'confirmed');
  b := public.record_deposit(v_b, 8000, 'online');
  perform tests.ok(b.status = 'deposit_received', 'advance moves the booking to deposit_received');
  perform tests.ok(b.deposit_amount = 8000 and b.deposit_status = 'received', 'advance is recorded on the booking');
  perform tests.ok(exists (select 1 from public.booking_payments where booking_id = v_b and kind = 'advance' and status = 'paid' and amount = 8000),
    'advance is recorded as a paid payment row');

  select id into v_artist from public.artists where name = 'Lifecycle artist';
  r := public.assign_artist(v_b, v_artist);
  perform tests.ok((r ->> 'assigned')::boolean, 'artist is assigned');

  perform tests.throws(format($q$ select public.change_booking_status(%L, 'cancelled') $q$, v_b), '%reason%', 'cancelling needs a reason');
  perform tests.throws(format($q$ select public.change_booking_status(%L, 'rescheduled') $q$, v_b), '%new date%', 'rescheduling needs a date');

  perform public.change_booking_status(v_b, 'completed');
  perform tests.ok((select array_agg(to_status order by changed_at, id) from public.booking_status_history where booking_id = v_b)
    = array['approved', 'confirmed', 'deposit_received', 'completed'], 'every status change is in the history');
end $$;
reset role;
