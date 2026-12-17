-- 0008: email the studio when a customer sends an enquiry, and settings for link previews.
--
-- Flow: a website enquiry (source 'form' or 'builder') is inserted -> this trigger queues an
-- HTTP call with pg_net (sent after the transaction commits) -> the `notify-enquiry` Edge
-- Function looks the enquiry up with the service role, emails the team through Resend and
-- records the result in `notifications`. A failure anywhere never blocks the enquiry itself.
--
-- Per-deployment setup (not in this migration, because the values differ per project):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-enquiry', 'notify_enquiry_url');
--   Edge Function secret RESEND_API_KEY, and studio_settings.notification_sender.

create extension if not exists pg_net with schema extensions;

-- Who gets the email: active staff who can see enquiries and haven't opted out.
alter table public.staff
  add column if not exists notify_new_enquiries boolean not null default true;

-- Public-safe settings. studio_settings is readable by anyone, so no private addresses here.
alter table public.studio_settings
  add column if not exists site_url text,
  add column if not exists share_image_url text,
  add column if not exists notification_sender text;

-- One email per enquiry: the Edge Function claims this row before sending.
create unique index if not exists notifications_email_once
  on public.notifications (enquiry_id, template) where channel = 'email';

create or replace function public.enquiry_email_recipients() returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct s.email
  from public.staff s
  join public.role_permissions rp on rp.role = any(s.roles) and rp.area = 'enquiries' and rp.level in ('F', 'E', 'V')
  where s.active and s.notify_new_enquiries and coalesce(s.email, '') <> ''
$$;
revoke all on function public.enquiry_email_recipients() from public, anon, authenticated;
grant execute on function public.enquiry_email_recipients() to service_role;

create or replace function public.queue_enquiry_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
begin
  -- Enquiries staff log themselves (calls, WhatsApp, Instagram) don't need an email.
  if new.source not in ('form', 'builder') then return new; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_enquiry_url' limit 1;
  if coalesce(v_url, '') = '' then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('enquiry_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  raise warning 'queue_enquiry_email failed for %: %', new.id, sqlerrm;
  return new;
end $$;
revoke all on function public.queue_enquiry_email() from public, anon, authenticated;

drop trigger if exists trg_queue_enquiry_email on public.enquiries;
create trigger trg_queue_enquiry_email
  after insert on public.enquiries
  for each row execute function public.queue_enquiry_email();
