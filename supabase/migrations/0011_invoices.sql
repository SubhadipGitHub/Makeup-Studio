-- Invoices, with or without GST.
--
-- * Staff only. Nothing here is publicly readable (studio_settings is public, so the
--   business's legal and tax details live in their own table).
-- * Drafts are edited freely. Issuing assigns the next number in the financial year
--   (CGST Rule 46: consecutive, unique per year, at most 16 characters), freezes the
--   supplier details and recomputes the totals on the server. Issued invoices can't be
--   edited or deleted, only cancelled, and a cancelled number is never reused.
-- * Document title: "Tax Invoice" when GST is charged; "Bill of Supply" when a
--   registered business issues one without GST (exempt supplies); "Invoice" when the
--   business is not registered.
-- * CGST + SGST when the place of supply is in the supplier's state, otherwise IGST.
--   For beauty services the place of supply is where the service is performed
--   (IGST Act s.12(4)), so staff choose it per invoice.

insert into public.role_permissions(role, area, level) values
  ('super_admin', 'invoices', 'F'), ('business_owner', 'invoices', 'F'), ('studio_manager', 'invoices', 'E'),
  ('makeup_artist', 'invoices', '-'), ('inventory_manager', 'invoices', '-'), ('content_manager', 'invoices', '-')
on conflict (role, area) do nothing;

-- ---------------------------------------------------------------------------
-- Business details printed on invoices
-- ---------------------------------------------------------------------------
create table public.invoice_settings (
  id int primary key default 1 check (id = 1),
  legal_name text,
  address text,
  state_name text not null default 'West Bengal',
  state_code text not null default '19' check (state_code ~ '^[0-9]{2}$'),
  gst_registered boolean not null default false,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  sac_code text not null default '9997' check (sac_code ~ '^[0-9]{4,8}$'),
  -- Beauty and physical well-being services: 5% without input tax credit from 22 Sep 2025.
  gst_rate numeric(5,2) not null default 5 check (gst_rate >= 0 and gst_rate <= 40),
  number_prefix text not null default 'INV' check (number_prefix ~ '^[A-Z0-9]{1,5}$'),
  payment_details text,
  terms text,
  updated_at timestamptz not null default now(),
  constraint invoice_settings_gstin_state check (gstin is null or left(gstin, 2) = state_code),
  constraint invoice_settings_registered check (not gst_registered or gstin is not null)
);
insert into public.invoice_settings(id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text unique check (number is null or length(number) <= 16),
  fy text,
  seq int,
  booking_id uuid references public.bookings(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'issued', 'cancelled')),
  gst_applied boolean not null default false,
  doc_type text not null default 'invoice' check (doc_type in ('tax_invoice', 'bill_of_supply', 'invoice')),
  issue_date date,
  supplier jsonb,
  recipient jsonb not null default '{}'::jsonb,
  pos_state text,
  pos_code text check (pos_code is null or pos_code ~ '^[0-9]{2}$'),
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0 check (discount >= 0),
  taxable numeric(12,2) not null default 0,
  gst_rate numeric(5,2) not null default 0,
  cgst numeric(12,2) not null default 0,
  sgst numeric(12,2) not null default 0,
  igst numeric(12,2) not null default 0,
  round_off numeric(6,2) not null default 0,
  total numeric(12,2) not null default 0,
  advance_paid numeric(12,2) not null default 0 check (advance_paid >= 0),
  balance_due numeric(12,2) not null default 0,
  notes text,
  terms text,
  cancel_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  issued_by uuid,
  issued_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  constraint invoices_issued_complete check (status = 'draft' or (number is not null and issue_date is not null and supplier is not null))
);
create index invoices_booking_idx on public.invoices(booking_id);
create index invoices_customer_idx on public.invoices(customer_id);
create index invoices_issue_date_idx on public.invoices(issue_date desc);
create unique index invoices_fy_seq on public.invoices(fy, seq) where seq is not null;

create table public.invoice_counters (
  fy text primary key,
  last_seq int not null default 0
);

alter table public.invoice_settings enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_settings, public.invoices, public.invoice_counters from anon;
revoke all on public.invoice_counters from authenticated;

create policy invoice_settings_read on public.invoice_settings for select to authenticated using (public.can('invoices', 2));
create policy invoice_settings_write on public.invoice_settings for update to authenticated
  using (public.can('invoices', 4)) with check (public.can('invoices', 4));
-- Invoices are written only through the functions below.
create policy invoices_read on public.invoices for select to authenticated using (public.can('invoices', 2));

create trigger trg_touch_invoice_settings before update on public.invoice_settings for each row execute function public.touch_updated_at();
create trigger trg_touch_invoices before update on public.invoices for each row execute function public.touch_updated_at();
create trigger trg_audit_invoice_settings after insert or update or delete on public.invoice_settings for each row execute function public.audit_trigger();
create trigger trg_audit_invoices after insert or update or delete on public.invoices for each row execute function public.audit_trigger();

-- Issued invoices are frozen. Allowed: cancelling, and links going null when a booking
-- or client record is deleted (the recipient snapshot stays, as tax law requires).
create or replace function public.invoices_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_skip text[] := array['customer_id', 'booking_id', 'updated_at'];
  v_cancel text[] := array['customer_id', 'booking_id', 'updated_at', 'status', 'cancel_reason', 'cancelled_by', 'cancelled_at'];
  o jsonb; n jsonb; k text;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Issued invoices can''t be deleted. Cancel it instead.'; end if;
    return old;
  end if;
  if old.status = 'draft' then return new; end if;
  o := to_jsonb(old); n := to_jsonb(new);
  if old.status = 'issued' and new.status = 'cancelled' then
    foreach k in array v_cancel loop o := o - k; n := n - k; end loop;
  else
    foreach k in array v_skip loop o := o - k; n := n - k; end loop;
  end if;
  if o is distinct from n then raise exception 'Issued invoices can''t be changed.'; end if;
  return new;
end $$;
create trigger trg_invoices_guard before update or delete on public.invoices for each row execute function public.invoices_guard();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.fy_of(p_date date) returns text
language sql immutable set search_path = '' as $$
  select case when extract(month from p_date) >= 4
    then extract(year from p_date)::int || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
    else (extract(year from p_date)::int - 1) || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0') end
$$;

create or replace function public.today_ist() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Clean the lines and compute every total. Raises on bad input.
create or replace function public.invoice_compute(p_lines jsonb, p_discount numeric, p_gst boolean, p_rate numeric,
  p_intra boolean, p_advance numeric, p_sac text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  l jsonb; v_lines jsonb := '[]'::jsonb; v_desc text; v_qty numeric; v_rate numeric; v_amt numeric; v_sac text;
  v_sub numeric := 0; v_disc numeric := round(coalesce(p_discount, 0), 2); v_tax numeric;
  v_cgst numeric := 0; v_sgst numeric := 0; v_igst numeric := 0; v_gross numeric; v_total numeric;
  v_adv numeric := round(coalesce(p_advance, 0), 2);
begin
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Lines must be a list'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) > 50 then raise exception 'An invoice can have at most 50 lines'; end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_desc := left(btrim(coalesce(l ->> 'description', '')), 300);
    if v_desc = '' then continue; end if;
    begin
      v_qty := coalesce(nullif(l ->> 'qty', '')::numeric, 1);
      v_rate := coalesce(nullif(l ->> 'rate', '')::numeric, 0);
    exception when others then raise exception 'Quantity and rate must be numbers';
    end;
    if v_qty <= 0 or v_qty > 10000 then raise exception 'Quantity must be more than 0'; end if;
    if v_rate < 0 or v_rate > 100000000 then raise exception 'Rate can''t be negative'; end if;
    v_sac := nullif(btrim(coalesce(l ->> 'sac', '')), '');
    if v_sac is not null and v_sac !~ '^[0-9]{4,8}$' then raise exception 'SAC codes are 4 to 8 digits'; end if;
    v_amt := round(v_qty * v_rate, 2);
    v_sub := v_sub + v_amt;
    v_lines := v_lines || jsonb_build_object('description', v_desc, 'sac', coalesce(v_sac, p_sac), 'qty', v_qty, 'rate', round(v_rate, 2), 'amount', v_amt);
  end loop;
  if v_disc < 0 then raise exception 'Discount can''t be negative'; end if;
  if v_disc > v_sub then raise exception 'Discount can''t be more than the subtotal'; end if;
  v_tax := v_sub - v_disc;
  if p_gst then
    if p_intra then
      v_cgst := round(v_tax * p_rate / 200, 2); v_sgst := v_cgst;
    else
      v_igst := round(v_tax * p_rate / 100, 2);
    end if;
  end if;
  v_gross := v_tax + v_cgst + v_sgst + v_igst;
  v_total := round(v_gross, 0);
  if v_adv < 0 then raise exception 'Advance can''t be negative'; end if;
  if v_adv > v_total then raise exception 'Advance received can''t be more than the invoice total'; end if;
  return jsonb_build_object('lines', v_lines, 'subtotal', v_sub, 'discount', v_disc, 'taxable', v_tax,
    'gst_rate', case when p_gst then p_rate else 0 end, 'cgst', v_cgst, 'sgst', v_sgst, 'igst', v_igst,
    'round_off', v_total - v_gross, 'total', v_total, 'advance_paid', v_adv, 'balance_due', v_total - v_adv);
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: create or update a draft. p_id null creates one. Returns the id.
-- ---------------------------------------------------------------------------
create or replace function public.save_invoice(p_id uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.invoice_settings;
  v_id uuid := p_id;
  v_gst boolean := coalesce((p ->> 'gst_applied')::boolean, false);
  v_pos_code text := nullif(p ->> 'pos_code', '');
  v_pos_state text := nullif(btrim(coalesce(p ->> 'pos_state', '')), '');
  v_rec jsonb := coalesce(p -> 'recipient', '{}'::jsonb);
  v_gstin text := upper(nullif(btrim(coalesce(v_rec ->> 'gstin', '')), ''));
  v_rec_state_code text := nullif(btrim(coalesce(v_rec ->> 'state_code', '')), '');
  v_booking uuid := nullif(p ->> 'booking_id', '')::uuid;
  v_customer uuid := nullif(p ->> 'customer_id', '')::uuid;
  c jsonb;
begin
  if not public.can('invoices', 3) then raise exception 'Not allowed'; end if;
  select * into s from public.invoice_settings where id = 1;
  if v_gst and not s.gst_registered then raise exception 'Add the GSTIN in invoice settings before charging GST'; end if;
  v_pos_code := coalesce(v_pos_code, s.state_code);
  if v_pos_code !~ '^[0-9]{2}$' then raise exception 'Choose the place of supply'; end if;
  if v_pos_code = s.state_code then v_pos_state := s.state_name;
  elsif v_pos_state is null then raise exception 'Choose the state where the service is performed';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'The client''s GSTIN doesn''t look right. It is 15 characters, like 19ABCDE1234F1Z5';
  end if;
  if v_rec_state_code is not null and v_rec_state_code !~ '^[0-9]{2}$' then raise exception 'Choose the client''s state'; end if;
  v_rec := jsonb_strip_nulls(jsonb_build_object(
    'name', nullif(left(btrim(coalesce(v_rec ->> 'name', '')), 120), ''),
    'address', nullif(left(btrim(coalesce(v_rec ->> 'address', '')), 400), ''),
    'phone', nullif(left(btrim(coalesce(v_rec ->> 'phone', '')), 30), ''),
    'email', nullif(left(btrim(coalesce(v_rec ->> 'email', '')), 160), ''),
    'gstin', v_gstin,
    'state_name', nullif(left(btrim(coalesce(v_rec ->> 'state_name', '')), 60), ''),
    'state_code', v_rec_state_code));
  if v_booking is not null and not exists (select 1 from public.bookings where id = v_booking) then raise exception 'Booking not found'; end if;
  if v_customer is not null and not exists (select 1 from public.customers where id = v_customer) then raise exception 'Client not found'; end if;

  c := public.invoice_compute(p -> 'lines', nullif(p ->> 'discount', '')::numeric, v_gst, s.gst_rate,
    v_pos_code = s.state_code, nullif(p ->> 'advance_paid', '')::numeric, s.sac_code);

  if v_id is null then
    insert into public.invoices(created_by) values (auth.uid()) returning id into v_id;
  elsif not exists (select 1 from public.invoices where id = v_id and status = 'draft') then
    raise exception 'Only drafts can be edited';
  end if;

  update public.invoices set
    booking_id = v_booking, customer_id = v_customer,
    gst_applied = v_gst,
    doc_type = case when v_gst then 'tax_invoice' when s.gst_registered then 'bill_of_supply' else 'invoice' end,
    recipient = v_rec, pos_state = v_pos_state, pos_code = v_pos_code,
    lines = c -> 'lines', subtotal = (c ->> 'subtotal')::numeric, discount = (c ->> 'discount')::numeric,
    taxable = (c ->> 'taxable')::numeric, gst_rate = (c ->> 'gst_rate')::numeric,
    cgst = (c ->> 'cgst')::numeric, sgst = (c ->> 'sgst')::numeric, igst = (c ->> 'igst')::numeric,
    round_off = (c ->> 'round_off')::numeric, total = (c ->> 'total')::numeric,
    advance_paid = (c ->> 'advance_paid')::numeric, balance_due = (c ->> 'balance_due')::numeric,
    notes = nullif(left(btrim(coalesce(p ->> 'notes', '')), 1000), ''),
    terms = nullif(left(btrim(coalesce(p ->> 'terms', '')), 2000), '')
  where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- ADMIN: issue a draft. Assigns the number and freezes it. Returns the number.
-- ---------------------------------------------------------------------------
create or replace function public.issue_invoice(p_id uuid, p_date date default null) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.invoice_settings;
  st public.studio_settings;
  i public.invoices;
  v_date date := coalesce(p_date, public.today_ist());
  v_fy text; v_seq int; v_number text; v_last date; c jsonb;
begin
  if not public.can('invoices', 3) then raise exception 'Not allowed'; end if;
  select * into i from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.status <> 'draft' then raise exception 'This invoice has already been issued'; end if;
  select * into s from public.invoice_settings where id = 1;
  select * into st from public.studio_settings where id = 1;

  if coalesce(i.recipient ->> 'name', '') = '' then raise exception 'Add the client''s name'; end if;
  if jsonb_array_length(i.lines) = 0 then raise exception 'Add at least one line'; end if;
  if i.gst_applied and not s.gst_registered then raise exception 'Add the GSTIN in invoice settings before charging GST'; end if;
  if v_date > public.today_ist() then raise exception 'The invoice date can''t be in the future'; end if;
  if v_date < public.today_ist() - 30 then raise exception 'The invoice date can be at most 30 days ago'; end if;
  v_fy := public.fy_of(v_date);
  select max(issue_date) into v_last from public.invoices where fy = v_fy and status <> 'draft';
  if v_last is not null and v_date < v_last then
    raise exception 'Invoice numbers run in date order. The last invoice this year is dated %, so use that date or later', to_char(v_last, 'DD Mon YYYY');
  end if;

  -- Recompute with the current rate and registration, in case either changed since the draft was saved.
  c := public.invoice_compute(i.lines, i.discount, i.gst_applied, s.gst_rate, i.pos_code = s.state_code, i.advance_paid, s.sac_code);
  if (c ->> 'total')::numeric <= 0 then raise exception 'The invoice total must be more than zero'; end if;
  if i.gst_applied and (c ->> 'taxable')::numeric >= 50000 and (i.recipient ->> 'gstin') is null and coalesce(i.recipient ->> 'address', '') = '' then
    raise exception 'Add the client''s address. Tax invoices of ₹50,000 or more to unregistered clients need it';
  end if;

  insert into public.invoice_counters(fy, last_seq) values (v_fy, 1)
  on conflict (fy) do update set last_seq = public.invoice_counters.last_seq + 1
  returning last_seq into v_seq;
  v_number := s.number_prefix || '/' || right(v_fy, 5) || '/' || lpad(v_seq::text, 4, '0');
  if length(v_number) > 16 then raise exception 'Invoice number % is longer than 16 characters. Shorten the prefix', v_number; end if;

  update public.invoices set
    status = 'issued', number = v_number, fy = v_fy, seq = v_seq, issue_date = v_date,
    doc_type = case when i.gst_applied then 'tax_invoice' when s.gst_registered then 'bill_of_supply' else 'invoice' end,
    supplier = jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(nullif(btrim(s.legal_name), ''), st.business_name),
      'trade_name', st.business_name,
      'address', s.address, 'state_name', s.state_name, 'state_code', s.state_code,
      'gstin', case when s.gst_registered then s.gstin end,
      'phone', st.phone_primary, 'email', st.email,
      'payment_details', s.payment_details)),
    lines = c -> 'lines', subtotal = (c ->> 'subtotal')::numeric, discount = (c ->> 'discount')::numeric,
    taxable = (c ->> 'taxable')::numeric, gst_rate = (c ->> 'gst_rate')::numeric,
    cgst = (c ->> 'cgst')::numeric, sgst = (c ->> 'sgst')::numeric, igst = (c ->> 'igst')::numeric,
    round_off = (c ->> 'round_off')::numeric, total = (c ->> 'total')::numeric,
    advance_paid = (c ->> 'advance_paid')::numeric, balance_due = (c ->> 'balance_due')::numeric,
    terms = coalesce(i.terms, s.terms),
    issued_by = auth.uid(), issued_at = now()
  where id = p_id;
  return v_number;
end $$;

-- ADMIN: cancel an issued invoice (issued in error). The number stays used.
create or replace function public.cancel_invoice(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('invoices', 4) then raise exception 'Not allowed'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for cancelling'; end if;
  update public.invoices set status = 'cancelled', cancel_reason = left(btrim(p_reason), 500),
    cancelled_by = auth.uid(), cancelled_at = now()
  where id = p_id and status = 'issued';
  if not found then raise exception 'Only issued invoices can be cancelled'; end if;
end $$;

-- ADMIN: delete a draft.
create or replace function public.delete_invoice_draft(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('invoices', 3) then raise exception 'Not allowed'; end if;
  delete from public.invoices where id = p_id and status = 'draft';
  if not found then raise exception 'Only drafts can be deleted'; end if;
end $$;

revoke execute on function public.invoice_compute(jsonb, numeric, boolean, numeric, boolean, numeric, text) from public, anon;
revoke execute on function public.save_invoice(uuid, jsonb) from public, anon;
grant execute on function public.save_invoice(uuid, jsonb) to authenticated;
revoke execute on function public.issue_invoice(uuid, date) from public, anon;
grant execute on function public.issue_invoice(uuid, date) to authenticated;
revoke execute on function public.cancel_invoice(uuid, text) from public, anon;
grant execute on function public.cancel_invoice(uuid, text) to authenticated;
revoke execute on function public.delete_invoice_draft(uuid) from public, anon;
grant execute on function public.delete_invoice_draft(uuid) to authenticated;
