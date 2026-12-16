-- Advisor follow-ups: function exposure, FK indexes, RLS initplan.

-- Trigger functions are never meant to be called over the API.
revoke execute on function public.audit_trigger() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- Only a signed-in user needs to know whether an administrator exists yet.
revoke execute on function public.admin_bootstrap_needed() from public, anon;
grant execute on function public.admin_bootstrap_needed() to authenticated;
-- Note: can(), perm_level(), is_staff(), my_artist_ids(), is_assigned_artist() and switch_on()
-- stay executable by anon because RLS policies evaluated for anonymous visitors call them;
-- they only ever return the caller's own (empty) permissions. The public_* / submit_* /
-- check_date / save_package / get_saved_package / track_enquiry RPCs are the intended public API.

-- Per-row auth.uid() re-evaluation
drop policy staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated using (id = (select auth.uid()) or public.can('users', 3));
drop policy staff_update on public.staff;
create policy staff_update on public.staff for update to authenticated
  using (public.can('users', 3) or id = (select auth.uid())) with check (public.can('users', 3) or id = (select auth.uid()));
drop policy artists_self on public.artists;
create policy artists_self on public.artists for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Covering indexes for foreign keys
create index if not exists add_ons_service_idx on public.add_ons(service_id);
create index if not exists artists_user_idx on public.artists(user_id);
create index if not exists availability_artist_date_idx on public.availability(artist_id, date);
create index if not exists availability_date_idx on public.availability(date);
create index if not exists booking_artists_artist_idx on public.booking_artists(artist_id);
create index if not exists booking_history_booking_idx on public.booking_status_history(booking_id);
create index if not exists bookings_customer_idx on public.bookings(customer_id);
create index if not exists bookings_enquiry_idx on public.bookings(enquiry_id);
create index if not exists bookings_event_date_idx on public.bookings(event_date);
create index if not exists enquiries_assigned_idx on public.enquiries(assigned_to);
create index if not exists enquiries_customer_idx on public.enquiries(customer_id);
create index if not exists enquiries_saved_package_idx on public.enquiries(saved_package_id);
create index if not exists notifications_booking_idx on public.notifications(booking_id);
create index if not exists notifications_enquiry_idx on public.notifications(enquiry_id);
create index if not exists orders_customer_idx on public.orders(customer_id);
create index if not exists portfolio_look_idx on public.portfolio_items(look_category_id);
create index if not exists variants_product_idx on public.product_variants(product_id);
create index if not exists refunds_booking_idx on public.refunds(booking_id);
create index if not exists reviews_booking_idx on public.reviews(booking_id);
create index if not exists reviews_customer_idx on public.reviews(customer_id);
create index if not exists saved_packages_customer_idx on public.saved_packages(customer_id);
create index if not exists saved_packages_template_idx on public.saved_packages(template_id);
create index if not exists services_look_idx on public.services(look_category_id);
