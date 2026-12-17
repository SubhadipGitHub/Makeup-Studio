-- 0010: email the customer when their booking moves to a new status.
--
-- Every status change is written to booking_status_history (by convert_enquiry,
-- change_booking_status, record_deposit and assign_artist). After such a row is inserted, this
-- trigger queues an HTTP call with pg_net (sent after commit) to the `notify-booking` Edge
-- Function, which emails the customer if they have an address and the studio has the setting on.
-- A failure here never blocks the status change.
--
-- Per-deployment setup (values differ per project, so not in this migration):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-booking', 'notify_booking_url');

alter table public.studio_settings
  add column if not exists send_booking_status_emails boolean not null default true;

-- One email per status change: the Edge Function claims this before sending.
alter table public.notifications
  add column if not exists status_history_id bigint references public.booking_status_history(id) on delete set null;
create unique index if not exists notifications_status_email_once
  on public.notifications (status_history_id) where channel = 'email' and status_history_id is not null;

create or replace function public.queue_booking_status_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_booking_url' limit 1;
  if coalesce(v_url, '') = '' then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('history_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  raise warning 'queue_booking_status_email failed for %: %', new.id, sqlerrm;
  return new;
end $$;
revoke all on function public.queue_booking_status_email() from public, anon, authenticated;

drop trigger if exists trg_queue_booking_status_email on public.booking_status_history;
create trigger trg_queue_booking_status_email
  after insert on public.booking_status_history
  for each row execute function public.queue_booking_status_email();
