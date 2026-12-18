-- Tasks, payment schedule, supplies, review and closure (migration 0014).
do $$
declare v_mgr uuid := tests.new_staff(array['studio_manager']); v_c uuid; v_e uuid;
begin
  insert into public.customers(name, phone, consent_contact, consent_at) values ('Ops client', '9830044444', true, now()) returning id into v_c;
  insert into public.enquiries(reference, customer_id, type, event_dates, looks)
  values (public.new_reference(), v_c, 'booking', array[public.studio_today() + 20], array['Bride']) returning id into v_e;
  insert into public.artists(name, active) values ('Ops artist', true);
  perform set_config('t.mgr', v_mgr::text, true);
  perform set_config('t.enq', v_e::text, true);
end $$;

select tests.act_as(current_setting('t.mgr')::uuid);
do $$
declare v_b uuid; v_event date := public.studio_today() + 20; v_new date := public.studio_today() + 25; r jsonb;
  v_artist uuid := (select id from public.artists where name = 'Ops artist');
  t text;
begin
  v_b := public.convert_enquiry(current_setting('t.enq')::uuid, null, 30000);

  -- Standard tasks are generated, assigned to whoever created the booking, with due dates from the templates.
  perform tests.ok((select count(*) from public.tasks where booking_id = v_b) = 8, 'eight standard tasks are generated');
  perform tests.ok(not exists (select 1 from public.tasks where booking_id = v_b and assignee is distinct from auth.uid()), 'tasks are assigned to the creator');
  perform tests.ok((select due_date from public.tasks where booking_id = v_b and title = 'Pack the kit') = v_event - 1, 'event-anchored due date');

  -- Advance: blocked before confirmation, then ticks its task.
  perform tests.throws(format($q$ insert into public.booking_payments(booking_id, kind, amount, status, paid_at) values (%L, 'advance', 5000, 'paid', now()) $q$, v_b),
    '%Confirm the booking before recording the advance%', 'paid advance needs a confirmed booking');
  perform public.change_booking_status(v_b, 'confirmed');
  insert into public.booking_payments(booking_id, kind, amount, status, paid_at, method) values (v_b, 'advance', 10000, 'paid', now(), 'upi');
  perform tests.ok((select status from public.bookings where id = v_b) = 'deposit_received', 'paid advance row moves the booking to deposit_received');
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'advance_paid') = 'done', 'advance task ticks itself off');
  perform tests.ok(30000 - (select sum(amount) from public.booking_payments where booking_id = v_b and status = 'paid') = 20000, 'balance is quote minus paid');

  perform public.assign_artist(v_b, v_artist);
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'artist_assigned') = 'done', 'artist task ticks itself off');

  -- Rescheduling moves open event-based tasks.
  perform public.change_booking_status(v_b, 'rescheduled', 'Client moved the date', v_new);
  perform tests.ok((select due_date from public.tasks where booking_id = v_b and title = 'Pack the kit') = v_new - 1, 'reschedule moves event-based due dates');
  perform public.change_booking_status(v_b, 'confirmed');

  -- Supplies: bought with an actual cost ticks the supplies task.
  insert into public.booking_costs(booking_id, category, description, qty, unit_cost, status, needed_by)
  values (v_b, 'makeup_products', 'HD foundation', 2, 1450, 'to_buy', v_new - 3);
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'supplies_ready') = 'open', 'supplies task open while items are to buy');
  update public.booking_costs set status = 'bought', actual_cost = 2800 where booking_id = v_b;
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'supplies_ready') = 'done', 'supplies task ticks itself off');

  -- Closing lists what is still open.
  perform public.change_booking_status(v_b, 'deposit_received', 'Advance already received');
  perform public.change_booking_status(v_b, 'completed');
  r := public.close_booking(v_b, null, false);
  perform tests.ok(not (r ->> 'closed')::boolean, 'close is refused with open items');
  select string_agg(i ->> 'code', ',' order by i ->> 'code') into t from jsonb_array_elements(r -> 'issues') i;
  perform tests.ok(t = 'balance,review,tasks', 'close lists balance, review and open tasks (got ' || t || ')');

  insert into public.booking_payments(booking_id, kind, amount, status, paid_at, method) values (v_b, 'balance', 20000, 'paid', now(), 'cash');
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'paid_in_full') = 'done', 'balance task ticks itself off');
  perform public.mark_review_requested(v_b);
  perform tests.ok((select status from public.tasks where booking_id = v_b and done_when = 'review_requested') = 'done', 'review task ticks itself off');

  r := public.close_booking(v_b, 'Done', true);
  perform tests.ok((r ->> 'closed')::boolean, 'force close succeeds');
  perform tests.ok((select closed_at is not null from public.bookings where id = v_b), 'booking is closed');
  perform tests.ok(not exists (select 1 from public.tasks where booking_id = v_b and status = 'open'), 'force close leaves no open tasks');
  perform public.reopen_booking(v_b);
  perform tests.ok((select closed_at is null from public.bookings where id = v_b), 'booking can be reopened');
end $$;

-- Cancelling skips open tasks and waives what's still due.
reset role;
do $$
declare v_mgr uuid := current_setting('t.mgr')::uuid; v_b uuid := tests.new_booking('confirmed');
begin
  perform public.generate_booking_tasks(v_b);
  insert into public.booking_payments(booking_id, kind, amount, due_date) values (v_b, 'balance', 9000, public.studio_today() + 5);
  perform set_config('t.cancel', v_b::text, true);
end $$;
select tests.act_as(current_setting('t.mgr')::uuid);
do $$
declare v_b uuid := current_setting('t.cancel')::uuid;
begin
  perform public.change_booking_status(v_b, 'cancelled', 'Client cancelled');
  perform tests.ok(not exists (select 1 from public.tasks where booking_id = v_b and status = 'open'), 'cancel skips open tasks');
  perform tests.ok(not exists (select 1 from public.booking_payments where booking_id = v_b and status = 'due'), 'cancel waives due payments');
end $$;
reset role;

-- The morning summary lists due work by person, and only for open bookings.
do $$
declare d jsonb := public.ops_digest();
begin
  perform tests.ok(jsonb_typeof(d) = 'array', 'ops_digest returns a list');
  perform tests.ok(not (d::text like '%Ops client%'), 'the summary never names clients');
end $$;
