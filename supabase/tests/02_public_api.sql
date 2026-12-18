-- The public RPCs anonymous visitors can call.
select tests.act_as(null);
select set_config('request.headers', '{"x-forwarded-for": "203.0.113.7"}', true);
do $$
declare r jsonb; v_ref text;
begin
  r := public.submit_enquiry(jsonb_build_object('name', 'Asha Test', 'phone', '98300 11111', 'consent', true,
    'type', 'booking', 'event_dates', jsonb_build_array((public.studio_today() + 40)::text), 'looks', jsonb_build_array('Bride'),
    'email', 'asha@example.com'));
  v_ref := r ->> 'reference';
  perform tests.ok(v_ref ~ '^[A-Z]+-\d{4}-[A-Z0-9]{5}$', 'submit_enquiry returns a reference');
  perform set_config('t.ref', v_ref, true);

  perform tests.throws($q$ select public.submit_enquiry('{"name":"A","phone":"9830011111","consent":true}') $q$, '%your name%', 'name is required');
  perform tests.throws($q$ select public.submit_enquiry('{"name":"Asha","phone":"123","consent":true}') $q$, '%valid phone%', 'phone is validated');
  perform tests.throws($q$ select public.submit_enquiry('{"name":"Asha","phone":"9830011112"}') $q$, '%agree to be contacted%', 'consent is required');
  perform tests.throws($q$ select public.submit_enquiry('{"name":"Asha","phone":"9830011113","consent":true,"email":"nope"}') $q$, '%valid email%', 'email is validated');

  -- The same phone may enquire 3 times an hour.
  perform public.submit_enquiry('{"name":"Asha Test","phone":"9830011111","consent":true}');
  perform public.submit_enquiry('{"name":"Asha Test","phone":"9830011111","consent":true}');
  perform tests.throws($q$ select public.submit_enquiry('{"name":"Asha Test","phone":"9830011111","consent":true}') $q$,
    '%already have your enquiry%', 'phone rate limit');
end $$;

-- An anonymous caller cannot overwrite an existing client's name.
do $$ begin
  perform public.submit_enquiry('{"name":"Someone Else","phone":"9830022222","consent":true}');
  perform public.submit_enquiry('{"name":"Mallory","phone":"9830022222","consent":true}');
end $$;
reset role;
do $$ begin
  perform tests.ok((select name from public.customers where phone_norm = '9830022222') = 'Someone Else', 'existing client name is kept');
  perform tests.ok(exists (select 1 from public.enquiries e join public.customers c on c.id = e.customer_id
    where c.phone_norm = '9830022222' and e.internal_notes like '%Mallory%'), 'differing name is noted on the enquiry');
  perform tests.ok(exists (select 1 from public.enquiry_status_history h join public.enquiries e on e.id = h.enquiry_id
    where e.reference = current_setting('t.ref') and h.to_status = 'new'), 'enquiry status history starts at new');
end $$;

-- Tracking is off while the online confirmation switch is off.
select tests.act_as(null);
do $$ begin
  perform tests.throws(format($q$ select public.track_enquiry(%L, '9830011111') $q$, current_setting('t.ref')),
    '%not available%', 'tracking is off by default');
end $$;
reset role;
update public.feature_switches set enabled = true where key = 'online_booking_confirmation';
select tests.act_as(null);
do $$ begin
  perform tests.ok((public.track_enquiry(current_setting('t.ref'), '+91 98300 11111') ->> 'enquiry_status') = 'new', 'tracking finds the enquiry by reference and phone');
  perform tests.ok(public.track_enquiry(current_setting('t.ref'), '9000000000') is null, 'tracking needs the matching phone');
end $$;
reset role;
