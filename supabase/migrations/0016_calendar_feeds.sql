-- 0016 Calendar feeds: a private link a team member adds to Google, Apple or Outlook calendar.
--
-- "My bookings" lists the bookings of the artist profile linked to the person's login; "Whole
-- studio" lists every booking (needs bookings View). Both add the person's own open tasks with a
-- due date. The calendar-feed edge function serves the feed; it calls calendar_feed_events() with
-- the token from the link, and that function re-checks, on every fetch, that the person is still
-- active and still allowed to see what the feed shows. Revoking a feed, removing someone's roles
-- or unlinking their artist profile empties it at the next refresh.
--
-- Only a SHA-256 hash of the token is stored: the link is shown once, when it is created.
-- Calendar apps copy events to Google, Apple or Microsoft, so the feed carries no client name,
-- phone, email, venue or notes: the booking reference, looks, area, status and an admin link.

create table public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  scope text not null check (scope in ('mine', 'studio')),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index calendar_feeds_staff_idx on public.calendar_feeds(staff_id);

alter table public.calendar_feeds enable row level security;
revoke all on public.calendar_feeds from anon, authenticated;
grant select on public.calendar_feeds to authenticated;
create policy calendar_feeds_read on public.calendar_feeds for select to authenticated
  using (staff_id = auth.uid() or public.can('users', 3));

-- Created and revoked through the functions below; polling only stamps last_used_at, which isn't audited.
create trigger trg_audit_calendar_feeds after insert or delete or update of revoked_at on public.calendar_feeds
  for each row execute function public.audit_trigger();

create or replace function public.create_calendar_feed(p_scope text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_token text; v_id uuid;
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  if p_scope = 'studio' then
    if not public.can('bookings', 2) then raise exception 'You can''t see every booking, so you can''t subscribe to the whole studio'; end if;
  elsif p_scope = 'mine' then
    if not exists (select 1 from public.artists where user_id = auth.uid()) then
      raise exception 'Your login isn''t linked to an artist profile yet. Ask the owner to link it under Artists.';
    end if;
  else
    raise exception 'Unknown calendar';
  end if;
  if (select count(*) from public.calendar_feeds where staff_id = auth.uid() and revoked_at is null) >= 5 then
    raise exception 'You already have 5 calendar links. Remove one you no longer use first.';
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_');
  insert into public.calendar_feeds(staff_id, scope, token_hash)
  values (auth.uid(), p_scope, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end $$;

create or replace function public.revoke_calendar_feed(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.calendar_feeds set revoked_at = now()
  where id = p_id and revoked_at is null and (staff_id = auth.uid() or public.can('users', 3));
  if not found then raise exception 'Calendar link not found'; end if;
end $$;

-- Service role only. Returns null for an unknown, revoked or no-longer-allowed link.
create or replace function public.calendar_feed_events(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_feed public.calendar_feeds;
  v_staff public.staff;
  v_level int;
  v_from date := public.studio_today() - 30;
  v_to date := public.studio_today() + 400;
  v_bookings jsonb;
  v_tasks jsonb;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 100 then return null; end if;
  select * into v_feed from public.calendar_feeds
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and revoked_at is null;
  if not found then return null; end if;

  select * into v_staff from public.staff where id = v_feed.staff_id and active and cardinality(roles) > 0;
  if not found then return null; end if;

  if v_feed.scope = 'studio' then
    select coalesce(max(case rp.level when 'F' then 4 when 'E' then 3 when 'V' then 2 when 'O' then 1 else 0 end), 0)
      into v_level
    from public.role_permissions rp where rp.role = any(v_staff.roles) and rp.area = 'bookings';
    if v_level < 2 then return null; end if;
  end if;

  update public.calendar_feeds set last_used_at = now()
  where id = v_feed.id and (last_used_at is null or last_used_at < now() - interval '5 minutes');

  select coalesce(jsonb_agg(x order by x ->> 'date', x ->> 'reference'), '[]') into v_bookings
  from (
    select jsonb_build_object(
      'id', b.id,
      'reference', b.reference,
      'date', d.day,
      'days', cardinality(dates.all_days),
      'day_no', array_position(dates.all_days, d.day),
      'status', b.status,
      'updated_at', b.updated_at,
      'looks', coalesce(b.snapshot -> 'looks', '[]'::jsonb),
      'area', nullif(btrim(e.area), ''),
      'artists', (select coalesce(jsonb_agg(a.name order by a.name), '[]') from public.booking_artists ba
                  join public.artists a on a.id = ba.artist_id where ba.booking_id = b.id)
    ) x
    from public.bookings b
    left join public.enquiries e on e.id = b.enquiry_id
    cross join lateral (
      select array(select distinct v from unnest(b.event_dates || b.event_date) v where v is not null order by v) all_days
    ) dates
    cross join lateral unnest(dates.all_days) d(day)
    where b.status <> 'cancelled'
      and d.day between v_from and v_to
      and (v_feed.scope = 'studio' or exists (
        select 1 from public.booking_artists ba join public.artists a on a.id = ba.artist_id
        where ba.booking_id = b.id and a.user_id = v_staff.id))
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'date', t.due_date, 'updated_at', t.updated_at,
      'reference', b.reference, 'booking_id', t.booking_id) order by t.due_date), '[]')
    into v_tasks
  from public.tasks t
  left join public.bookings b on b.id = t.booking_id
  where t.assignee = v_staff.id and t.status = 'open' and t.due_date between v_from and v_to;

  return jsonb_build_object(
    'scope', v_feed.scope,
    'studio', (select coalesce(nullif(btrim(s.business_name), ''), 'Studio') from public.studio_settings s limit 1),
    'site_url', (select nullif(btrim(s.site_url), '') from public.studio_settings s limit 1),
    'bookings', v_bookings,
    'tasks', v_tasks);
end $$;

revoke execute on function public.create_calendar_feed(text) from public, anon;
grant execute on function public.create_calendar_feed(text) to authenticated;
revoke execute on function public.revoke_calendar_feed(uuid) from public, anon;
grant execute on function public.revoke_calendar_feed(uuid) to authenticated;
revoke execute on function public.calendar_feed_events(text) from public, anon, authenticated;
grant execute on function public.calendar_feed_events(text) to service_role;
