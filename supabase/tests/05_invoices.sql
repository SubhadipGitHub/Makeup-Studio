-- Invoices: totals, numbering and the delete guard.
do $$
declare v_owner uuid := tests.new_staff(array['business_owner']); v_mgr uuid := tests.new_staff(array['studio_manager']);
begin
  update public.invoice_settings set gst_registered = false, gstin = null where id = 1;
  perform set_config('t.owner', v_owner::text, true);
  perform set_config('t.mgr', v_mgr::text, true);
  perform set_config('t.booking', tests.new_booking('confirmed')::text, true);
end $$;

-- GST maths: intra-state splits CGST/SGST, inter-state charges IGST.
do $$
declare c jsonb;
begin
  c := public.invoice_compute('[{"description":"Bridal","qty":2,"rate":1000}]', 100, true, 18, true, 500, '9997');
  perform tests.ok((c ->> 'taxable')::numeric = 1900 and (c ->> 'cgst')::numeric = 171 and (c ->> 'sgst')::numeric = 171, 'intra-state GST splits into CGST and SGST');
  perform tests.ok((c ->> 'total')::numeric = 2242 and (c ->> 'balance_due')::numeric = 1742, 'total and balance after advance');
  c := public.invoice_compute('[{"description":"Bridal","qty":1,"rate":10000}]', 0, true, 18, false, 0, '9997');
  perform tests.ok((c ->> 'igst')::numeric = 1800 and (c ->> 'cgst')::numeric = 0, 'inter-state GST is IGST');
  c := public.invoice_compute('[{"description":"Bridal","qty":1,"rate":10000}]', 0, false, 18, true, 0, '9997');
  perform tests.ok((c ->> 'total')::numeric = 10000, 'no GST when not applied');
end $$;

select tests.act_as(current_setting('t.mgr')::uuid);
do $$
declare v1 uuid; v2 uuid; n1 text; n2 text;
  body jsonb := jsonb_build_object('booking_id', current_setting('t.booking'), 'recipient', jsonb_build_object('name', 'Test client'),
    'lines', jsonb_build_array(jsonb_build_object('description', 'Bridal makeup', 'qty', 1, 'rate', 25000)));
begin
  perform tests.throws($q$ select public.save_invoice(null, '{"gst_applied":true,"lines":[]}') $q$, '%GSTIN in invoice settings%', 'GST needs a registered studio');
  v1 := public.save_invoice(null, body);
  v2 := public.save_invoice(null, body);
  n1 := public.issue_invoice(v1);
  n2 := public.issue_invoice(v2);
  perform tests.ok(n1 ~ '/0001$' and n2 ~ '/0002$', 'issued invoices are numbered in order (' || n1 || ', ' || n2 || ')');
  perform tests.throws(format($q$ select public.save_invoice(%L, '{}') $q$, v1), '%Only drafts can be edited%', 'an issued invoice cannot be edited');
  delete from public.invoices where id = v1;
  perform tests.ok(exists (select 1 from public.invoices where id = v1), 'a manager cannot delete an issued invoice');
  perform tests.throws(format($q$ select public.cancel_invoice(%L, 'Wrong amount') $q$, v1), '%not allowed%', 'only owners cancel invoices');
  perform set_config('t.inv', v1::text, true);
end $$;
reset role;

select tests.act_as(current_setting('t.owner')::uuid);
do $$ begin
  perform public.cancel_invoice(current_setting('t.inv')::uuid, 'Wrong amount');
  perform tests.ok((select status from public.invoices where id = current_setting('t.inv')::uuid) = 'cancelled', 'owner can cancel an issued invoice');
  delete from public.invoices where id = current_setting('t.inv')::uuid;
  perform tests.ok(exists (select 1 from public.invoices where id = current_setting('t.inv')::uuid), 'an owner cannot delete an invoice through the API');
end $$;
reset role;

-- Behind the API, the trigger still refuses to delete anything but a draft.
do $$ begin
  perform tests.throws(format($q$ delete from public.invoices where id = %L $q$, current_setting('t.inv')), '%can''t be deleted%', 'the database refuses to delete an issued invoice');
end $$;
