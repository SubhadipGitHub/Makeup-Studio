-- DPDP: export and erasure of one client's data.
do $$
declare v_owner uuid := tests.new_staff(array['business_owner']); v_b uuid := tests.new_booking('confirmed');
  v_c uuid := (select customer_id from public.bookings where id = v_b);
begin
  update public.bookings set notes = 'Prefers soft glam' where id = v_b;
  insert into public.booking_payments(booking_id, kind, amount, due_date, reference, notes) values (v_b, 'advance', 5000, public.studio_today(), 'UPI 1234', 'Paid by sister');
  insert into public.booking_costs(booking_id, category, description, qty, unit_cost, notes) values (v_b, 'travel', 'Cab', 1, 800, 'Pick up from home');
  insert into public.tasks(booking_id, title, notes) values (v_b, 'Call client', 'Her mother answers');
  perform set_config('t.owner', v_owner::text, true);
  perform set_config('t.b', v_b::text, true);
  perform set_config('t.c', v_c::text, true);
end $$;

select tests.act_as(current_setting('t.owner')::uuid);
do $$
declare x jsonb := public.customer_data_export(current_setting('t.c')::uuid);
begin
  perform tests.ok(x::text like '%Test client%', 'export includes the client');
  perform tests.ok(jsonb_array_length(x -> 'payments') = 1, 'export includes payments');
  perform public.forget_customer(current_setting('t.c')::uuid);
end $$;
reset role;

do $$
declare v_b uuid := current_setting('t.b')::uuid;
begin
  perform tests.ok(not exists (select 1 from public.customers where id = current_setting('t.c')::uuid), 'client is erased');
  perform tests.ok((select notes is null and location is null from public.bookings where id = v_b), 'booking notes and location are cleared');
  perform tests.ok((select reference is null and notes is null from public.booking_payments where booking_id = v_b), 'payment reference and notes are cleared');
  perform tests.ok((select notes is null from public.booking_costs where booking_id = v_b), 'cost notes are cleared');
  perform tests.ok(not exists (select 1 from public.tasks where booking_id = v_b and notes is not null), 'task notes are cleared');
  perform tests.ok((select amount from public.booking_payments where booking_id = v_b) = 5000, 'amounts stay for the accounts');
  perform tests.ok(exists (select 1 from public.audit_log where action = 'delete_request' and entity_id = current_setting('t.c')), 'the erasure request is logged');
end $$;

-- The daily retention job runs and reports what it did.
do $$ begin
  perform tests.ok(jsonb_typeof(public.apply_retention()) = 'object', 'apply_retention returns a summary');
end $$;
