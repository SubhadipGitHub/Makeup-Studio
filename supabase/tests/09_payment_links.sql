-- Razorpay payment links: who can ask for one, the guard while a link is live, and the webhook outcomes.
do $$
declare
  v_owner uuid := tests.new_staff(array['business_owner']);
  v_manager uuid := tests.new_staff(array['studio_manager']);
  v_content uuid := tests.new_staff(array['content_manager']);
  v_b uuid := tests.new_booking('confirmed');
  v_held uuid := tests.new_booking('approved');
  v_gone uuid := tests.new_booking('confirmed');
  v_adv uuid; v_bal uuid; v_late uuid; v_exp uuid; v_held_adv uuid; v_gone_pay uuid;
  v_ctx jsonb; v_out text;
begin
  insert into public.booking_payments(booking_id, kind, label, amount, due_date) values (v_b, 'advance', 'Advance', 8000, public.studio_today() + 2) returning id into v_adv;
  insert into public.booking_payments(booking_id, kind, label, amount, due_date) values (v_b, 'balance', 'Balance', 22000, public.studio_today() + 20) returning id into v_bal;
  insert into public.booking_payments(booking_id, kind, label, amount, due_date) values (v_b, 'other', 'Travel', 1500, public.studio_today() + 20) returning id into v_exp;
  insert into public.booking_payments(booking_id, kind, label, amount, due_date) values (v_b, 'other', 'Extra look', 2500, public.studio_today() + 20) returning id into v_late;
  insert into public.booking_payments(booking_id, kind, amount) values (v_held, 'advance', 5000) returning id into v_held_adv;
  insert into public.booking_payments(booking_id, kind, amount) values (v_gone, 'advance', 5000) returning id into v_gone_pay;

  -- Off until the owner turns it on
  perform tests.act_as(v_owner);
  perform tests.throws(format('select public.payment_link_request(%L, %L)', v_adv, 'create'), '%Online payments are off%', 'switch off: no links');
  reset role;
  update public.studio_settings set online_payments = true;

  perform tests.act_as(v_content);
  perform tests.throws(format('select public.payment_link_request(%L, %L)', v_adv, 'create'), '%Not allowed%', 'no payments access: no links');
  perform tests.act_as(v_manager);
  perform tests.throws(format('select public.payment_link_request(%L, %L)', v_held_adv, 'create'), '%Confirm the booking%', 'no advance link before confirmation');
  perform tests.throws(format('select public.payment_link_request(%L, %L)', v_adv, 'cancel'), '%no live payment link%', 'nothing to cancel yet');
  v_ctx := public.payment_link_request(v_adv, 'create');
  perform tests.ok((v_ctx ->> 'amount_paise')::bigint = 800000, 'amount in paise');
  perform tests.ok(v_ctx -> 'customer' ->> 'name' = 'Test client' and v_ctx -> 'existing' = 'null'::jsonb, 'client details for checkout, no live link yet');
  perform tests.throws(format('select public.save_payment_link(%L, %L, %L, now())', v_adv, 'plink_X', 'https://x'), '%permission denied%', 'staff can''t write links directly');
  perform tests.throws($q$select public.handle_razorpay_event('e', 'payment_link.paid', 'plink_X', 'pay', 1, 'upi', now())$q$, '%permission denied%', 'staff can''t fake a payment');
  perform tests.act_as(null);
  perform tests.throws($q$select public.handle_razorpay_event('e', 'payment_link.paid', 'plink_X', 'pay', 1, 'upi', now())$q$, '%permission denied%', 'the public can''t fake a payment');

  -- The function saves the link; asking again reuses it
  perform tests.as_server();
  perform public.save_payment_link(v_adv, 'plink_ADV', 'https://rzp.io/i/adv', now() + interval '7 days');
  perform public.save_payment_link(v_bal, 'plink_BAL', 'https://rzp.io/i/bal', now() + interval '7 days');
  perform public.save_payment_link(v_exp, 'plink_EXP', 'https://rzp.io/i/exp', now() + interval '7 days');
  perform public.save_payment_link(v_late, 'plink_LATE', 'https://rzp.io/i/late', now() + interval '7 days');
  perform public.save_payment_link(v_gone_pay, 'plink_GONE', 'https://rzp.io/i/gone', now() + interval '7 days');
  perform tests.act_as(v_manager);
  perform tests.ok(public.payment_link_request(v_adv, 'create') -> 'existing' ->> 'link_id' = 'plink_ADV', 'a live link is reused');
  perform tests.ok(public.payment_link_request(v_adv, 'cancel') ->> 'link_id' = 'plink_ADV', 'cancel returns the link');

  -- While the link is live, staff can't settle, re-price, delete or touch link fields
  perform tests.throws(format('update public.booking_payments set status = %L, paid_at = now() where id = %L', 'paid', v_adv), '%Cancel the link first%', 'no marking paid while a link is out');
  perform tests.throws(format('update public.booking_payments set status = %L where id = %L', 'waived', v_adv), '%Cancel the link first%', 'no waiving while a link is out');
  perform tests.throws(format('update public.booking_payments set amount = 9000 where id = %L', v_adv), '%Cancel the link first%', 'no re-pricing while a link is out');
  perform tests.throws(format('update public.booking_payments set link_status = %L where id = %L', 'cancelled', v_adv), '%Payment link button%', 'link fields are not editable');
  perform tests.act_as(v_owner);
  perform tests.throws(format('delete from public.booking_payments where id = %L', v_adv), '%Cancel the payment link%', 'no deleting while a link is out');
  perform tests.ok(exists (select 1 from public.booking_payments where id = v_adv and reminded_at is null), 'other edits still work: precondition');
  update public.booking_payments set reminded_at = now() where id = v_adv;

  -- Paid: the row, the booking and the advance task follow
  perform tests.as_server();
  v_out := public.handle_razorpay_event('evt_1', 'payment_link.paid', 'plink_ADV', 'pay_ADV1', 800000, 'upi', now());
  perform tests.ok(v_out = 'paid', 'paid: ' || v_out);
  perform tests.ok((select status = 'paid' and method = 'upi' and reference = 'pay_ADV1' and link_status = 'paid' from public.booking_payments where id = v_adv), 'row marked paid by UPI');
  perform tests.ok((select status = 'deposit_received' and deposit_status = 'received' and deposit_method = 'online' and deposit_amount = 8000 from public.bookings where id = v_b), 'booking moved to advance received');
  perform tests.ok(exists (select 1 from public.booking_status_history where booking_id = v_b and to_status = 'deposit_received' and changed_by is null), 'history records the change');
  perform tests.ok(not exists (select 1 from public.tasks where booking_id = v_b and done_when = 'advance_paid' and status = 'open'), 'advance task ticked');
  perform tests.ok(public.handle_razorpay_event('evt_1', 'payment_link.paid', 'plink_ADV', 'pay_ADV1', 800000, 'upi', now()) = 'duplicate', 'same event twice: no change');
  perform tests.ok(public.handle_razorpay_event('evt_1b', 'payment_link.paid', 'plink_ADV', 'pay_ADV1', 800000, 'upi', now()) = 'duplicate', 'same payment in another event: no change');
  perform tests.ok((select count(*) from public.booking_status_history where booking_id = v_b and to_status = 'deposit_received') = 1, 'one status change only');

  perform tests.act_as(v_owner);
  perform tests.throws(format('update public.booking_payments set status = %L, paid_at = null where id = %L', 'due', v_adv), '%Refund it there%', 'an online payment can''t be undone here');
  perform tests.throws(format('delete from public.booking_payments where id = %L', v_adv), '%received online%', 'an online payment can''t be deleted');
  perform tests.ok((select count(*) from public.payment_events) >= 2, 'owner reads payment events');
  perform tests.act_as(v_manager);
  perform tests.ok((select count(*) from public.payment_events) = 0, 'managers don''t read raw payment events');

  -- Amount differs: left due, flagged for a person
  perform tests.as_server();
  v_out := public.handle_razorpay_event('evt_2', 'payment_link.paid', 'plink_BAL', 'pay_BAL1', 2000000, 'card', now());
  perform tests.ok(v_out = 'amount_mismatch', 'mismatch: ' || v_out);
  perform tests.ok((select status = 'due' and link_status = 'paid' from public.booking_payments where id = v_bal), 'mismatched payment stays due');
  perform tests.ok(exists (select 1 from public.tasks where booking_id = v_b and title like 'Check an online payment%' and status = 'open' and notes like '%₹20,000.00%'), 'a task asks someone to check it');

  -- Expired: staff can settle it by hand again
  perform tests.ok(public.handle_razorpay_event('evt_3', 'payment_link.expired', 'plink_EXP', null, null, null, null) = 'expired', 'expired');
  perform tests.ok(public.handle_razorpay_event('evt_3b', 'payment_link.cancelled', 'plink_EXP', null, null, null, null) = 'ignored', 'a later cancel of an expired link is ignored');
  perform tests.act_as(v_manager);
  update public.booking_payments set status = 'paid', paid_at = now(), method = 'cash' where id = v_exp;
  perform tests.ok((select status from public.booking_payments where id = v_exp) = 'paid', 'expired link: marked paid by hand');

  -- Paid after the row was settled another way: flagged as a double payment
  perform tests.as_server();
  perform public.set_payment_link_state('plink_LATE', 'cancelled');
  perform tests.act_as(v_manager);
  update public.booking_payments set status = 'paid', paid_at = now(), method = 'cash' where id = v_late;
  perform tests.as_server();
  v_out := public.handle_razorpay_event('evt_4', 'payment_link.paid', 'plink_LATE', 'pay_LATE', 250000, 'upi', now());
  perform tests.ok(v_out = 'already_paid', 'double payment: ' || v_out);
  perform tests.ok(exists (select 1 from public.tasks where booking_id = v_b and title like 'Client paid twice%'), 'double payment flagged');

  -- Paid after the booking was cancelled: recorded, and flagged
  reset role;
  update public.bookings set status = 'cancelled', cancellation_reason = 'test' where id = v_gone;
  perform tests.ok((select status from public.booking_payments where id = v_gone_pay) = 'waived', 'cancelling waived the payment');
  perform tests.as_server();
  v_out := public.handle_razorpay_event('evt_5', 'payment_link.paid', 'plink_GONE', 'pay_GONE', 500000, 'netbanking', now());
  perform tests.ok(v_out = 'paid_needs_attention', 'after cancellation: ' || v_out);
  perform tests.ok((select status = 'paid' and method = 'bank' from public.booking_payments where id = v_gone_pay), 'recorded as paid by bank');
  perform tests.ok((select status from public.bookings where id = v_gone) = 'cancelled', 'booking stays cancelled');
  perform tests.ok(exists (select 1 from public.tasks where booking_id = v_gone and title like 'Online payment after cancellation%' and status = 'open'), 'refund-or-keep task');

  -- Anything else is recorded and ignored
  perform tests.ok(public.handle_razorpay_event('evt_6', 'payment_link.paid', 'plink_NOPE', 'pay_X', 100, 'upi', now()) = 'unknown_link', 'unknown link');
  perform tests.ok(public.handle_razorpay_event('evt_7', 'payment.captured', null, 'pay_X', 100, 'upi', now()) = 'ignored', 'other events ignored');
  perform tests.ok((select count(*) from public.payment_events where event_id like 'evt_%') = 9, 'every delivery is logged once');
end $$;
