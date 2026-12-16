-- Platform defaults: settings row, feature switches (all OFF), role matrix, builder option groups, media bucket

insert into public.studio_settings(id) values (1) on conflict (id) do nothing;

insert into public.feature_switches(key, label, description_off, description_on, enabled, sort_order) values
('online_booking_confirmation', 'Online booking confirmation',
 'Enquiries are saved in admin and sent to the studio on WhatsApp. The studio reaches out to the client. Customers do not see statuses on the site.',
 'Enquiries are saved in admin, the studio updates statuses, and customers can check their status on the site with their reference and phone number. Nothing is confirmed automatically.',
 false, 1),
('price_display', 'Price display',
 'Services, packages and builder options show "Price on enquiry".',
 'Published prices are shown. A price left blank still shows "Price on enquiry".',
 false, 2),
('shop_products', 'Shop / products',
 'Shop, cart, checkout, product pages and product links are hidden. Product URLs redirect to the homepage.',
 'The shop is visible and the product order flow applies. Requires payment and delivery setup.',
 false, 3)
on conflict (key) do nothing;

-- Role matrix (F full, E edit, V view, O own items, - none)
insert into public.role_permissions(role, area, level)
select r.role, a.area, a.levels[r.idx]
from (values ('super_admin', 1), ('business_owner', 2), ('studio_manager', 3), ('makeup_artist', 4), ('inventory_manager', 5), ('content_manager', 6)) r(role, idx)
cross join (values
  ('dashboard',    array['F','F','V','O','V','V']),
  ('enquiries',    array['F','F','F','O','-','-']),
  ('bookings',     array['F','F','F','O','-','-']),
  ('availability', array['F','F','F','O','-','-']),
  ('customers',    array['F','F','E','O','-','-']),
  ('services',     array['F','F','E','V','V','E']),
  ('packages',     array['F','F','E','V','V','E']),
  ('prices',       array['F','F','E','-','E','-']),
  ('products',     array['F','F','V','-','F','E']),
  ('orders',       array['F','F','V','-','F','-']),
  ('content',      array['F','F','V','-','-','F']),
  ('reviews',      array['F','F','E','-','-','E']),
  ('promotions',   array['F','F','E','-','V','E']),
  ('reports',      array['F','F','V','-','-','-']),
  ('users',        array['F','E','-','-','-','-']),
  ('settings',     array['F','E','-','-','-','-']),
  ('audit',        array['F','V','-','-','-','-']),
  ('switches',     array['F','F','V','-','-','-']),
  ('artists',      array['F','F','F','O','-','E']),
  ('deposits',     array['F','F','E','-','-','-'])
) a(area, levels)
on conflict (role, area) do nothing;

-- Package builder option groups (generic; options are tenant data)
insert into public.option_groups(key, name, type, sort_order, help_text) values
('events', 'Events', 'multi', 1, 'Choose every event you need us for.'),
('people', 'Number of people', 'counter', 2, 'Who needs makeup?'),
('makeup_style', 'Makeup style', 'single', 3, null),
('hairstyling', 'Hairstyling', 'single', 4, null),
('draping', 'Draping', 'single', 5, null),
('saree_styling', 'Saree styling', 'single', 6, null),
('lashes', 'Lashes', 'single', 7, null),
('consultation', 'Consultation', 'single', 8, null),
('travel', 'Travel', 'single', 9, null)
on conflict (key) do nothing;

-- Media bucket (public read; staff with content rights can write)
insert into storage.buckets(id, name, public) values ('media', 'media', true) on conflict (id) do nothing;

-- No public SELECT policy: files are served by public URL, and listing the bucket stays private.
create policy media_staff_read on storage.objects for select to authenticated using (bucket_id = 'media' and public.is_staff());
create policy media_staff_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (public.can('content', 3) or public.can('artists', 3) or public.can('services', 3)));
create policy media_staff_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.can('content', 3));
create policy media_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.can('content', 3));
