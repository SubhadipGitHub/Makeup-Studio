-- 0009: let the studio turn the customer confirmation email on or off.
-- The email itself is sent by the `notify-enquiry` Edge Function (see 0008), to customers who
-- gave an email address on a website enquiry.
alter table public.studio_settings
  add column if not exists send_enquiry_confirmation boolean not null default true;
