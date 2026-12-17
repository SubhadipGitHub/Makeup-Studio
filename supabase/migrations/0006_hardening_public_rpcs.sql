-- Hardening round 2:
--  * submit_enquiry no longer lets an anonymous caller overwrite a known client's name/email
--  * per-connection and per-phone rate limits on the public RPCs
--  * artists cannot publish themselves or change their own login link / active flag
--  * audit log records the real client IP and skips last_login-only staff updates

-- Real client IP. The first x-forwarded-for entry is client-supplied, so prefer
-- cf-connecting-ip, then the last x-forwarded-for hop (added by Supabase's edge).
create or replace function public.client_ip() returns text
language plpgsql stable set search_path = '' as $$
declare h json;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then return null;
  end;
  if h is null then return null; end if;
  return coalesce(
    nullif(trim(h ->> 'cf-connecting-ip'), ''),
    nullif(trim(reverse(split_part(reverse(coalesce(h ->> 'x-forwarded-for', '')), ',', 1))), '')
  );
end $$;
revoke execute on function public.client_ip() from public, anon, authenticated;

-- Sliding-window rate limiter. Not exposed through the API (RLS on, no policies, no grants).
create table if not exists public.rate_events (
  id bigserial primary key,
  bucket text not null,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_lookup_idx on public.rate_events(bucket, key, at);
alter table public.rate_events enable row level security;
revoke all on public.rate_events from anon, authenticated;

create or replace function public.rate_limit(p_bucket text, p_key text, p_max int, p_window interval) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_count int;
begin
  if p_key is null or p_key = '' then return true; end if;   -- direct SQL / server calls
  select count(*) into v_count from public.rate_events
  where bucket = p_bucket and key = p_key and at > now() - p_window;
  if v_count >= p_max then return false; end if;
  insert into public.rate_events(bucket, key) values (p_bucket, p_key);
  if random() < 0.02 then delete from public.rate_events where at < now() - interval '2 days'; end if;
  return true;
end $$;
revoke execute on function public.rate_limit(text, text, int, interval) from public, anon, authenticated;

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := coalesce(tg_argv[0], 'id');
  v_email text;
  v_headers json;
  v_action text := lower(tg_op);
begin
  -- A login only stamps staff.last_login; log_action('login') already records it.
  if tg_op = 'UPDATE' and tg_table_name = 'staff' and (to_jsonb(new) - 'last_login') = (to_jsonb(old) - 'last_login') then
    return new;
  end if;
  select email into v_email from public.staff where id = auth.uid();
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then v_headers := null;
  end;
  if tg_op = 'UPDATE' then
    if tg_table_name = 'feature_switches' then v_action := 'switch_change';
    elsif tg_table_name = 'bookings' and (to_jsonb(old) ->> 'status') is distinct from (to_jsonb(new) ->> 'status') then v_action := 'status_change';
    elsif tg_table_name = 'staff' and (to_jsonb(old) -> 'roles') is distinct from (to_jsonb(new) -> 'roles') then v_action := 'permission_change';
    elsif tg_table_name in ('services', 'add_ons', 'package_templates', 'options')
      and (to_jsonb(old) -> 'starting_price', to_jsonb(old) -> 'price') is distinct from (to_jsonb(new) -> 'starting_price', to_jsonb(new) -> 'price') then
      v_action := 'price_change';
    elsif tg_table_name in ('content_pages') and (to_jsonb(old) ->> 'state') is distinct from (to_jsonb(new) ->> 'state') then
      v_action := 'publish';
    end if;
  elsif tg_op = 'INSERT' and tg_table_name = 'booking_artists' then v_action := 'artist_assigned';
  end if;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id, before, after, ip, user_agent)
  values (
    auth.uid(), v_email, v_action, tg_table_name,
    case when tg_op = 'DELETE' then to_jsonb(old) ->> v_key else to_jsonb(new) ->> v_key end,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    public.client_ip(),
    v_headers ->> 'user-agent'
  );
  return coalesce(new, old);
end $$;

create or replace function public.submit_enquiry(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_phone text := trim(coalesce(p ->> 'phone', ''));
  v_digits text := regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g');
  v_email text := nullif(trim(coalesce(p ->> 'email', '')), '');
  v_type text := coalesce(nullif(p ->> 'type', ''), 'booking');
  v_source text := coalesce(nullif(p ->> 'source', ''), 'form');
  v_customer uuid;
  v_ref text;
  v_dates date[];
  v_pkg uuid;
  v_id uuid;
  v_note text;
  v_existing public.customers;
begin
  if not public.rate_limit('enquiry_ip', public.client_ip(), 8, interval '1 hour') then
    raise exception 'Too many requests from this connection. Please try again later, or call or WhatsApp the studio.';
  end if;
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Please enter your name'; end if;
  if length(v_digits) < 10 or length(v_digits) > 15 then raise exception 'Please enter a valid phone number'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then raise exception 'Please agree to be contacted about this enquiry'; end if;
  if v_type not in ('booking', 'package', 'masterclass', 'general') then raise exception 'Invalid enquiry type'; end if;
  if v_source not in ('form', 'builder') then v_source := 'form'; end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address'; end if;
  if length(coalesce(p ->> 'message', '')) > 4000 then raise exception 'Message is too long'; end if;

  select coalesce(array_agg(d::date order by d::date), '{}') into v_dates
  from (select jsonb_array_elements_text(coalesce(p -> 'event_dates', '[]'::jsonb)) d limit 10) x
  where d ~ '^\d{4}-\d{2}-\d{2}$';

  if not public.rate_limit('enquiry_phone', right(v_digits, 10), 3, interval '1 hour') then
    raise exception 'We already have your enquiry. The studio will be in touch soon; for anything urgent, please call or WhatsApp.';
  end if;

  -- Find or create the customer by phone (duplicate detection). An anonymous caller
  -- must not be able to overwrite an existing client's details, so for a known
  -- phone number only blank fields are filled; differences are noted on the enquiry.
  select * into v_existing from public.customers
  where phone_norm = right(v_digits, 10) order by created_at desc limit 1;

  if v_existing.id is null then
    insert into public.customers(name, phone, whatsapp_same, whatsapp, email, preferred_language, preferred_contact, consent_contact, consent_at)
    values (v_name, v_phone, coalesce((p ->> 'whatsapp_same')::boolean, true), nullif(p ->> 'whatsapp', ''), v_email,
            nullif(p ->> 'preferred_language', ''), nullif(p ->> 'preferred_contact', ''), true, now())
    returning id into v_customer;
  else
    v_customer := v_existing.id;
    update public.customers set
      email = coalesce(email, v_email),
      whatsapp = coalesce(whatsapp, nullif(p ->> 'whatsapp', '')),
      preferred_contact = coalesce(preferred_contact, nullif(p ->> 'preferred_contact', '')),
      preferred_language = coalesce(preferred_language, nullif(p ->> 'preferred_language', '')),
      consent_contact = true, consent_at = now()
    where id = v_customer;
    if lower(v_existing.name) <> lower(v_name) then
      v_note := concat_ws(E'\n', v_note, 'Name given on this enquiry: ' || v_name);
    end if;
    if v_email is not null and v_existing.email is not null and lower(v_existing.email) <> lower(v_email) then
      v_note := concat_ws(E'\n', v_note, 'Email given on this enquiry: ' || v_email);
    end if;
  end if;

  if nullif(p ->> 'saved_package_token', '') is not null then
    select id into v_pkg from public.saved_packages where share_token = p ->> 'saved_package_token';
    if v_pkg is not null then update public.saved_packages set customer_id = v_customer where id = v_pkg and customer_id is null; end if;
  end if;

  v_ref := public.new_reference();
  insert into public.enquiries(reference, customer_id, source, type, event_dates, date_flexible, looks, venue, area,
    visit_type, people_count, preferred_time, message, saved_package_id, package_summary, utm, internal_notes)
  values (
    v_ref, v_customer, v_source, v_type, v_dates,
    coalesce((p ->> 'date_flexible')::boolean, false),
    coalesce((select array_agg(left(x, 60)) from (select jsonb_array_elements_text(coalesce(p -> 'looks', '[]'::jsonb)) x limit 20) l), '{}'),
    left(nullif(p ->> 'venue', ''), 300),
    left(nullif(p ->> 'area', ''), 200),
    left(nullif(p ->> 'visit_type', ''), 60),
    nullif(p ->> 'people_count', '')::int,
    left(nullif(p ->> 'preferred_time', ''), 60),
    nullif(p ->> 'message', ''),
    v_pkg,
    case when jsonb_typeof(p -> 'package_summary') = 'object' then p -> 'package_summary' end,
    case when jsonb_typeof(p -> 'utm') = 'object' then p -> 'utm' end,
    v_note
  ) returning id into v_id;

  insert into public.notifications(recipient, channel, template, payload, status, enquiry_id)
  values ('studio', 'whatsapp', 'new_enquiry', jsonb_build_object('reference', v_ref), 'not_connected', v_id);

  return jsonb_build_object('reference', v_ref, 'tracking_enabled', public.switch_on('online_booking_confirmation'));
end $$;

create or replace function public.save_package(p_template uuid, p_selections jsonb, p_total numeric default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_token text;
begin
  if not public.rate_limit('package_ip', public.client_ip(), 30, interval '1 hour') then
    raise exception 'Too many requests from this connection. Please try again later, or call or WhatsApp the studio.';
  end if;
  if jsonb_typeof(p_selections) <> 'object' or length(p_selections::text) > 20000 then raise exception 'Invalid package'; end if;
  insert into public.saved_packages(template_id, selections, estimated_total)
  values (p_template, p_selections, case when public.switch_on('price_display') then p_total end)
  returning share_token into v_token;
  return v_token;
end $$;

create or replace function public.track_enquiry(p_reference text, p_phone text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_e public.enquiries;
  v_b public.bookings;
begin
  if not public.rate_limit('track_ip', public.client_ip(), 20, interval '1 hour') then
    raise exception 'Too many requests from this connection. Please try again later, or call or WhatsApp the studio.';
  end if;
  if not public.switch_on('online_booking_confirmation') then
    raise exception 'Online status tracking is not available. Please contact the studio on WhatsApp.';
  end if;
  select e.* into v_e from public.enquiries e join public.customers c on c.id = e.customer_id
  where upper(e.reference) = upper(trim(p_reference))
    and c.phone_norm = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  if not found then return null; end if;
  select * into v_b from public.bookings where enquiry_id = v_e.id order by created_at desc limit 1;
  return jsonb_build_object(
    'reference', v_e.reference,
    'type', v_e.type,
    'created_at', v_e.created_at,
    'event_dates', v_e.event_dates,
    'enquiry_status', v_e.status,
    'booking_status', v_b.status,
    'event_date', v_b.event_date,
    'deposit_status', v_b.deposit_status,
    'artists', coalesce((select jsonb_agg(a.name) from public.booking_artists ba join public.artists a on a.id = ba.artist_id
                         where ba.booking_id = v_b.id and a.public_profile), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.changed_at, 'new_date', h.new_date) order by h.changed_at)
                         from public.booking_status_history h where h.booking_id = v_b.id), '[]'::jsonb)
  );
end $$;

create or replace function public.submit_review(p_reference text, p_phone text, p_name text, p_rating int,
  p_text text, p_permission boolean, p_photo_consent boolean default false) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings;
begin
  if not public.rate_limit('review_ip', public.client_ip(), 10, interval '1 hour') then
    raise exception 'Too many requests from this connection. Please try again later, or call or WhatsApp the studio.';
  end if;
  if length(trim(coalesce(p_text, ''))) < 5 or length(p_text) > 3000 then raise exception 'Please write a short review'; end if;
  select b.* into v_b from public.bookings b join public.customers c on c.id = b.customer_id
  where upper(b.reference) = upper(trim(p_reference))
    and c.phone_norm = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    and b.status = 'completed';
  -- Return false (not an error) so the attempt stays counted by the rate limiter.
  if not found then return false; end if;
  insert into public.reviews(customer_id, booking_id, display_name, rating, text, permission_to_publish, photo_consent)
  values (v_b.customer_id, v_b.id, left(trim(p_name), 80), p_rating, trim(p_text), coalesce(p_permission, false), coalesce(p_photo_consent, false));
  return true;
end $$;

-- Artists may edit their own bio and photo, and give or withdraw their own permission to
-- publish, but only a manager decides whether the profile is public, active or linked.
create or replace function public.guard_artist_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and not public.can('artists', 3) then
    if new.public_profile is distinct from old.public_profile
       or new.active is distinct from old.active
       or new.user_id is distinct from old.user_id then
      raise exception 'Only a manager can change whether an artist is public, active or linked to a login';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_artist on public.artists;
create trigger trg_guard_artist before update on public.artists for each row execute function public.guard_artist_update();
