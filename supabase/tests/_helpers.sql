-- Test helpers. Loaded by scripts/test-sql.sh into a throwaway local database
-- before the test files run. Never apply this to a real project.

create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Fail the test file with a readable message.
create or replace function tests.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAIL: %', p_msg; end if;
end $$;

-- Run a statement and expect it to raise an error whose message matches p_like.
create or replace function tests.throws(p_sql text, p_like text, p_msg text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not ilike p_like then
      raise exception 'FAIL: % (raised "%", expected like "%")', p_msg, sqlerrm, p_like;
    end if;
    return;
  end;
  raise exception 'FAIL: % (no error raised)', p_msg;
end $$;

-- Create a signed-up staff member with the given roles. Run as postgres.
create or replace function tests.new_staff(p_roles text[], p_name text default 'Test staff') returns uuid
language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users(id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (v_id, 'authenticated', 'authenticated', v_id || '@test.invalid', jsonb_build_object('name', p_name), now(), now());
  update public.staff set roles = p_roles, active = true where id = v_id;
  return v_id;
end $$;

-- Act as a signed-in user (or as an anonymous visitor when p_user is null)
-- until the end of the transaction or `reset role`.
create or replace function tests.act_as(p_user uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{"role":"anon"}'
         else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
  perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
end $$;

-- Act as an edge function using the service role key: no signed-in user.
create or replace function tests.as_server() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

-- A booking for a fresh client, made as postgres. Returns the booking id.
create or replace function tests.new_booking(p_status text default 'approved', p_event date default null,
  p_quote numeric default 30000) returns uuid
language plpgsql as $$
declare v_c uuid; v_e uuid; v_b uuid; v_ref text := public.new_reference();
  v_date date := coalesce(p_event, public.studio_today() + 30);
begin
  insert into public.customers(name, phone, consent_contact, consent_at)
  values ('Test client', '9' || lpad((floor(random() * 1e9))::bigint::text, 9, '0'), true, now()) returning id into v_c;
  insert into public.enquiries(reference, customer_id, type, event_dates, looks)
  values (v_ref, v_c, 'booking', array[v_date], array['Bride']) returning id into v_e;
  insert into public.bookings(reference, enquiry_id, customer_id, status, event_date, event_dates, quoted_amount, location)
  values (v_ref, v_e, v_c, p_status, v_date, array[v_date], p_quote, 'Test venue, Kolkata') returning id into v_b;
  return v_b;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;
