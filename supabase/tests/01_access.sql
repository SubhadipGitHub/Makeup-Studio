-- Row-level security and role permissions.
do $$
declare
  v_owner uuid := tests.new_staff(array['business_owner']);
  v_artist uuid := tests.new_staff(array['makeup_artist']);
  v_content uuid := tests.new_staff(array['content_manager']);
  v_nobody uuid := tests.new_staff(array[]::text[]);
  v_mine uuid := tests.new_booking('confirmed');
  v_other uuid := tests.new_booking('confirmed');
  v_artist_profile uuid;
begin
  insert into public.artists(user_id, name, active) values (v_artist, 'Test artist', true) returning id into v_artist_profile;
  insert into public.booking_artists(booking_id, artist_id) values (v_mine, v_artist_profile);
  insert into public.booking_payments(booking_id, kind, amount, due_date) values (v_mine, 'advance', 5000, public.studio_today());
  perform set_config('t.owner', v_owner::text, true);
  perform set_config('t.artist', v_artist::text, true);
  perform set_config('t.content', v_content::text, true);
  perform set_config('t.nobody', v_nobody::text, true);
  perform set_config('t.mine', v_mine::text, true);
  perform set_config('t.other', v_other::text, true);
end $$;

-- Anonymous visitors see no client data.
select tests.act_as(null);
do $$ begin
  perform tests.ok((select count(*) from public.customers) = 0, 'anon cannot read customers');
  perform tests.ok((select count(*) from public.enquiries) = 0, 'anon cannot read enquiries');
  perform tests.ok((select count(*) from public.bookings) = 0, 'anon cannot read bookings');
  perform tests.ok((select count(*) from public.booking_payments) = 0, 'anon cannot read payments');
  perform tests.ok((select count(*) from public.tasks) = 0, 'anon cannot read tasks');
  perform tests.ok((select count(*) from public.audit_log) = 0, 'anon cannot read the activity log');
end $$;
reset role;

-- A signed-up account with no roles sees nothing.
select tests.act_as(current_setting('t.nobody')::uuid);
do $$ begin
  perform tests.ok((select count(*) from public.customers) = 0, 'no-role staff cannot read customers');
  perform tests.ok((select count(*) from public.bookings) = 0, 'no-role staff cannot read bookings');
  perform tests.throws($q$ update public.staff set roles = array['super_admin'] where id = auth.uid() $q$,
    '%not allowed%', 'staff cannot grant themselves roles');
end $$;
reset role;

-- An artist sees only the bookings they are assigned to, and their own tasks.
select tests.act_as(current_setting('t.artist')::uuid);
do $$ begin
  perform tests.ok(exists (select 1 from public.bookings where id = current_setting('t.mine')::uuid), 'artist sees own booking');
  perform tests.ok(not exists (select 1 from public.bookings where id = current_setting('t.other')::uuid), 'artist does not see other bookings');
  perform tests.ok((select count(*) from public.booking_payments) = 0, 'artist cannot see payments');
  perform tests.ok(not exists (select 1 from public.tasks where assignee is distinct from auth.uid()), 'artist sees only tasks assigned to them');
  perform tests.throws(format($q$ select public.change_booking_status(%L, 'cancelled', 'x') $q$, current_setting('t.mine')),
    '%not allowed%', 'artist cannot cancel a booking');
end $$;
reset role;

-- A content manager can't see payments or clients.
select tests.act_as(current_setting('t.content')::uuid);
do $$ begin
  perform tests.ok((select count(*) from public.booking_payments) = 0, 'content manager cannot see payments');
  perform tests.ok((select count(*) from public.customers) = 0, 'content manager cannot see clients');
end $$;
reset role;

-- The owner sees everything.
select tests.act_as(current_setting('t.owner')::uuid);
do $$ begin
  perform tests.ok((select count(*) from public.bookings where id in (current_setting('t.mine')::uuid, current_setting('t.other')::uuid)) = 2, 'owner sees all bookings');
  perform tests.ok((select count(*) from public.booking_payments where booking_id = current_setting('t.mine')::uuid) = 1, 'owner sees payments');
end $$;
reset role;
