-- Calendar feeds: who can create them, what they show, and that revoking or losing access empties them.
do $$
declare
  v_owner uuid := tests.new_staff(array['business_owner']);
  v_artist uuid := tests.new_staff(array['makeup_artist']);
  v_unlinked uuid := tests.new_staff(array['makeup_artist']);
  v_content uuid := tests.new_staff(array['content_manager']);
  v_nobody uuid := tests.new_staff(array[]::text[]);
  v_mine uuid := tests.new_booking('confirmed', public.studio_today() + 10);
  v_other uuid := tests.new_booking('approved', public.studio_today() + 12);
  v_gone uuid := tests.new_booking('confirmed', public.studio_today() + 14);
  v_profile uuid;
  v_feed jsonb; v_studio jsonb; v_out jsonb; v_text text;
  v_ref text;
begin
  insert into public.artists(user_id, name, active) values (v_artist, 'Test artist', true) returning id into v_profile;
  insert into public.booking_artists(booking_id, artist_id) values (v_mine, v_profile), (v_gone, v_profile);
  update public.bookings set event_dates = array[event_date, event_date + 1], snapshot = '{"looks": ["Bride", "Reception look"]}'
  where id = v_mine returning reference into v_ref;
  update public.bookings set status = 'cancelled', cancellation_reason = 'test' where id = v_gone;
  insert into public.tasks(booking_id, title, assignee, due_date) values
    (v_mine, 'Confirm trial time', v_artist, public.studio_today() + 3),
    (v_mine, 'Somebody else''s job', v_owner, public.studio_today() + 3),
    (v_mine, 'No date yet', v_artist, null);

  -- Who may create which feed
  perform tests.act_as(v_nobody);
  perform tests.throws($q$select public.create_calendar_feed('mine')$q$, '%Not allowed%', 'a person with no role gets no feed');
  perform tests.act_as(v_unlinked);
  perform tests.throws($q$select public.create_calendar_feed('mine')$q$, '%linked to an artist profile%', '"My bookings" needs a linked artist profile');
  perform tests.act_as(v_content);
  perform tests.throws($q$select public.create_calendar_feed('studio')$q$, '%whole studio%', 'whole studio needs bookings View');
  perform tests.throws($q$select public.create_calendar_feed('everything')$q$, '%Unknown calendar%', 'unknown scope refused');

  perform tests.act_as(v_artist);
  v_feed := public.create_calendar_feed('mine');
  perform tests.ok(length(v_feed ->> 'token') >= 30, 'a long token is returned once');
  perform tests.ok((select count(*) from public.calendar_feeds where token_hash = v_feed ->> 'token') = 0, 'the token itself is not stored');
  perform tests.ok((select count(*) from public.calendar_feeds) = 1, 'the artist sees their own feed');
  perform tests.throws($q$select public.calendar_feed_events('x')$q$, '%permission denied%', 'the feed reader is not callable by staff');

  perform tests.act_as(v_content);
  perform tests.ok((select count(*) from public.calendar_feeds) = 0, 'others can''t see someone''s feeds');
  perform tests.throws(format('select public.revoke_calendar_feed(%L)', v_feed ->> 'id'), '%not found%', 'others can''t revoke someone''s feed');

  perform tests.act_as(v_owner);
  v_studio := public.create_calendar_feed('studio');

  perform tests.act_as(null);
  perform tests.throws($q$select public.calendar_feed_events('x')$q$, '%permission denied%', 'the feed reader is not public');

  -- What the artist's feed shows (read as the server does)
  reset role;
  v_out := public.calendar_feed_events(v_feed ->> 'token');
  perform tests.ok(v_out ->> 'scope' = 'mine', 'feed scope');
  perform tests.ok(jsonb_array_length(v_out -> 'bookings') = 2, 'one event per day of the two-day booking');
  perform tests.ok((select bool_and(b ->> 'reference' = v_ref) from jsonb_array_elements(v_out -> 'bookings') b), 'only the artist''s booking');
  perform tests.ok((v_out -> 'bookings' -> 0 ->> 'day_no') = '1' and (v_out -> 'bookings' -> 1 ->> 'day_no') = '2', 'days are numbered');
  perform tests.ok(v_out -> 'bookings' -> 0 -> 'looks' = '["Bride", "Reception look"]', 'looks are listed');
  perform tests.ok(v_out -> 'bookings' -> 0 -> 'artists' = '["Test artist"]', 'artists are listed');
  perform tests.ok(jsonb_array_length(v_out -> 'tasks') = 1 and v_out -> 'tasks' -> 0 ->> 'title' = 'Confirm trial time', 'only the person''s dated open tasks');
  v_text := v_out::text;
  perform tests.ok(v_text not like '%Test client%' and v_text not like '%Test venue%', 'no client name or venue in the feed');
  perform tests.ok(not exists (select 1 from public.customers c, public.bookings b where b.id = v_mine and c.id = b.customer_id and v_text like '%' || c.phone || '%'), 'no client phone in the feed');
  perform tests.ok((select last_used_at is not null from public.calendar_feeds where id = (v_feed ->> 'id')::uuid), 'last use is recorded');

  -- The studio feed shows every booking that isn't cancelled
  v_out := public.calendar_feed_events(v_studio ->> 'token');
  perform tests.ok((select count(distinct b ->> 'id') from jsonb_array_elements(v_out -> 'bookings') b
                    where (b ->> 'id')::uuid in (v_mine, v_other, v_gone)) = 2, 'studio feed: both live bookings, not the cancelled one');

  -- Losing access empties the feed
  perform tests.ok(public.calendar_feed_events('not-a-real-token-but-long-enough') is null, 'unknown token');
  delete from public.booking_artists where booking_id = v_mine;
  perform tests.ok(jsonb_array_length(public.calendar_feed_events(v_feed ->> 'token') -> 'bookings') = 0, 'unassigned booking leaves the artist''s feed');
  update public.staff set active = false where id = v_artist;
  perform tests.ok(public.calendar_feed_events(v_feed ->> 'token') is null, 'a deactivated person''s feed is empty');
  update public.staff set roles = array['content_manager'] where id = v_owner;
  perform tests.ok(public.calendar_feed_events(v_studio ->> 'token') is null, 'losing bookings access empties the studio feed');
  update public.staff set roles = array['business_owner'] where id = v_owner;

  -- Revoking, by the person or by the owner
  perform tests.act_as(v_owner);
  perform public.revoke_calendar_feed((v_studio ->> 'id')::uuid);
  perform public.revoke_calendar_feed((v_feed ->> 'id')::uuid);
  reset role;
  perform tests.ok(public.calendar_feed_events(v_studio ->> 'token') is null, 'a revoked feed is empty');

  -- At most five live links each
  perform tests.act_as(v_owner);
  for i in 1..5 loop perform public.create_calendar_feed('studio'); end loop;
  perform tests.throws($q$select public.create_calendar_feed('studio')$q$, '%already have 5%', 'five live links at most');
  reset role;
end $$;
