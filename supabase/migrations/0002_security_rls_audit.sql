-- Permission helpers, audit triggers and row level security

-- ---------------------------------------------------------------------------
-- Permission helpers
-- Levels: F (full)=4, E (edit)=3, V (view)=2, O (own items only)=1, - (none)=0
-- ---------------------------------------------------------------------------
create or replace function public.perm_level(p_area text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(max(case rp.level when 'F' then 4 when 'E' then 3 when 'V' then 2 when 'O' then 1 else 0 end), 0)
  from public.staff s
  join public.role_permissions rp on rp.role = any(s.roles) and rp.area = p_area
  where s.id = auth.uid() and s.active
$$;

create or replace function public.can(p_area text, p_min int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.perm_level(p_area) >= p_min
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = auth.uid() and active and cardinality(roles) > 0)
$$;

create or replace function public.my_artist_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.artists a where a.user_id = auth.uid()
$$;

create or replace function public.is_assigned_artist(p_booking uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.booking_artists ba
    join public.artists a on a.id = ba.artist_id
    where ba.booking_id = p_booking and a.user_id = auth.uid()
  )
$$;

create or replace function public.switch_on(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from public.feature_switches where key = p_key), false)
$$;

-- ---------------------------------------------------------------------------
-- Audit trigger (append-only log)
-- tg_argv[0] = name of the key column (default 'id')
-- ---------------------------------------------------------------------------
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := coalesce(tg_argv[0], 'id');
  v_email text;
  v_headers json;
  v_action text := lower(tg_op);
begin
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
    v_headers ->> 'x-forwarded-for',
    v_headers ->> 'user-agent'
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['studio_settings','customers','look_categories','services','add_ons','package_templates',
    'option_groups','options','media_assets','portfolio_items','content_pages','faqs','promotions','enquiries',
    'bookings','artists','availability','refunds','reviews','products','product_variants','orders','role_permissions']
  loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;
create trigger trg_audit_feature_switches after insert or update or delete on public.feature_switches for each row execute function public.audit_trigger('key');
create trigger trg_audit_booking_artists after insert or update or delete on public.booking_artists for each row execute function public.audit_trigger('booking_id');
create trigger trg_audit_staff after update or delete on public.staff for each row execute function public.audit_trigger();

-- Explicit audit entries (login, export, ...) for staff
create or replace function public.log_action(p_action text, p_entity text, p_entity_id text default null, p_after jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  if p_action not in ('login','export','delete_request','view_sensitive') then raise exception 'Unknown action'; end if;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id, after)
  select auth.uid(), s.email, p_action, p_entity, p_entity_id, p_after from public.staff s where s.id = auth.uid();
  if p_action = 'login' then update public.staff set last_login = now() where id = auth.uid(); end if;
end $$;

-- ---------------------------------------------------------------------------
-- Staff profile auto-creation on sign up (no roles = no access until granted)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff(id, email, name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- The first signed-in user may claim Super Administrator once, while none exists.
create or replace function public.claim_first_admin() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(4242);
  if exists (select 1 from public.staff where 'super_admin' = any(roles)) then
    return false;
  end if;
  update public.staff set roles = array['super_admin'], active = true where id = auth.uid();
  insert into public.audit_log(user_id, user_email, action, entity, entity_id, after)
  select auth.uid(), email, 'permission_change', 'staff', auth.uid()::text, jsonb_build_object('roles', array['super_admin'], 'via', 'claim_first_admin')
  from public.staff where id = auth.uid();
  return true;
end $$;

create or replace function public.admin_bootstrap_needed() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.staff where 'super_admin' = any(roles))
$$;

-- Guard: only super admins can grant super_admin; owners can manage other roles.
create or replace function public.guard_staff_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- Trusted SECURITY DEFINER functions run as the owner role, not as an API role.
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.roles is distinct from old.roles or new.active is distinct from old.active then
    if not public.can('users', 3) then raise exception 'Not allowed to change roles'; end if;
    if not public.can('users', 4) and (('super_admin' = any(new.roles)) <> ('super_admin' = any(old.roles))) then
      raise exception 'Only a Super Administrator can grant or remove Super Administrator';
    end if;
    if not public.can('users', 4) and 'super_admin' = any(old.roles) then
      raise exception 'Only a Super Administrator can change another Super Administrator';
    end if;
  end if;
  if new.id = auth.uid() and new.roles is distinct from old.roles and not public.can('users', 4) then
    raise exception 'You cannot change your own roles';
  end if;
  return new;
end $$;
create trigger trg_guard_staff before update on public.staff for each row execute function public.guard_staff_update();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.studio_settings enable row level security;
alter table public.feature_switches enable row level security;
alter table public.staff enable row level security;
alter table public.role_permissions enable row level security;
alter table public.customers enable row level security;
alter table public.look_categories enable row level security;
alter table public.services enable row level security;
alter table public.add_ons enable row level security;
alter table public.package_templates enable row level security;
alter table public.option_groups enable row level security;
alter table public.options enable row level security;
alter table public.saved_packages enable row level security;
alter table public.media_assets enable row level security;
alter table public.portfolio_items enable row level security;
alter table public.content_pages enable row level security;
alter table public.faqs enable row level security;
alter table public.promotions enable row level security;
alter table public.enquiries enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_status_history enable row level security;
alter table public.artists enable row level security;
alter table public.booking_artists enable row level security;
alter table public.availability enable row level security;
alter table public.refunds enable row level security;
alter table public.reviews enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.orders enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;

-- Settings & switches: public read, restricted write
create policy settings_read on public.studio_settings for select using (true);
create policy settings_write on public.studio_settings for update to authenticated using (public.can('settings', 3)) with check (public.can('settings', 3));

create policy switches_read on public.feature_switches for select using (true);
create policy switches_write on public.feature_switches for update to authenticated using (public.can('switches', 4)) with check (public.can('switches', 4));

-- Staff & permissions
create policy staff_read on public.staff for select to authenticated using (id = auth.uid() or public.can('users', 3));
create policy staff_update on public.staff for update to authenticated using (public.can('users', 3) or id = auth.uid()) with check (public.can('users', 3) or id = auth.uid());
create policy role_perm_read on public.role_permissions for select to authenticated using (true);
create policy role_perm_write on public.role_permissions for all to authenticated using (public.can('users', 4)) with check (public.can('users', 4));

-- Customers
create policy customers_read on public.customers for select to authenticated using (
  public.can('customers', 2)
  or (public.can('customers', 1) and exists (
    select 1 from public.bookings b where b.customer_id = customers.id and public.is_assigned_artist(b.id)))
);
create policy customers_write on public.customers for update to authenticated using (public.can('customers', 3)) with check (public.can('customers', 3));
create policy customers_insert on public.customers for insert to authenticated with check (public.can('customers', 3));
create policy customers_delete on public.customers for delete to authenticated using (public.can('customers', 4));

-- Catalogue tables: public may read visible rows of non-priced tables; priced tables go through RPCs.
create policy looks_public on public.look_categories for select using (visible or public.is_staff());
create policy looks_write on public.look_categories for all to authenticated using (public.can('content', 3)) with check (public.can('content', 3));

create policy services_staff on public.services for select to authenticated using (public.is_staff());
create policy services_write on public.services for all to authenticated using (public.can('services', 3)) with check (public.can('services', 3));
create policy addons_staff on public.add_ons for select to authenticated using (public.is_staff());
create policy addons_write on public.add_ons for all to authenticated using (public.can('services', 3)) with check (public.can('services', 3));
create policy templates_staff on public.package_templates for select to authenticated using (public.is_staff());
create policy templates_write on public.package_templates for all to authenticated using (public.can('packages', 3)) with check (public.can('packages', 3));
create policy groups_staff on public.option_groups for select to authenticated using (public.is_staff());
create policy groups_write on public.option_groups for all to authenticated using (public.can('packages', 3)) with check (public.can('packages', 3));
create policy options_staff on public.options for select to authenticated using (public.is_staff());
create policy options_write on public.options for all to authenticated using (public.can('packages', 3)) with check (public.can('packages', 3));
create policy saved_packages_staff on public.saved_packages for select to authenticated using (public.can('enquiries', 2));

-- Media & portfolio: only items with permission and not AI-flagged are public
create policy media_staff on public.media_assets for select to authenticated using (public.is_staff());
create policy media_write on public.media_assets for all to authenticated using (public.can('content', 3)) with check (public.can('content', 3));
create policy portfolio_public on public.portfolio_items for select using (
  (visible and permission_granted and not ai_flag) or public.is_staff()
);
create policy portfolio_write on public.portfolio_items for all to authenticated using (public.can('content', 3)) with check (public.can('content', 3));

create policy pages_public on public.content_pages for select using (state = 'published' or public.is_staff());
create policy pages_write on public.content_pages for all to authenticated using (public.can('content', 3)) with check (public.can('content', 3));
create policy faqs_public on public.faqs for select using (visible or public.is_staff());
create policy faqs_write on public.faqs for all to authenticated using (public.can('content', 3)) with check (public.can('content', 3));
create policy promos_public on public.promotions for select using (
  (visible and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now())) or public.is_staff()
);
create policy promos_write on public.promotions for all to authenticated using (public.can('promotions', 3)) with check (public.can('promotions', 3));

-- Enquiries (inserted only via submit_enquiry RPC)
create policy enquiries_read on public.enquiries for select to authenticated using (public.can('enquiries', 2));
create policy enquiries_update on public.enquiries for update to authenticated using (public.can('enquiries', 3)) with check (public.can('enquiries', 3));
create policy enquiries_delete on public.enquiries for delete to authenticated using (public.can('enquiries', 4));

-- Bookings: status changes only via RPC (enforced by trigger)
create policy bookings_read on public.bookings for select to authenticated using (
  public.can('bookings', 2) or (public.can('bookings', 1) and public.is_assigned_artist(id))
);
create policy bookings_update on public.bookings for update to authenticated using (public.can('bookings', 3)) with check (public.can('bookings', 3));
create policy bsh_read on public.booking_status_history for select to authenticated using (
  public.can('bookings', 2) or public.is_assigned_artist(booking_id)
);

-- Artists
create policy artists_read on public.artists for select to authenticated using (public.is_staff());
create policy artists_write on public.artists for all to authenticated using (public.can('artists', 3)) with check (public.can('artists', 3));
create policy artists_self on public.artists for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ba_read on public.booking_artists for select to authenticated using (
  public.can('bookings', 2) or artist_id in (select public.my_artist_ids())
);
create policy ba_delete on public.booking_artists for delete to authenticated using (public.can('artists', 3));

create policy avail_read on public.availability for select to authenticated using (public.is_staff());
create policy avail_write on public.availability for all to authenticated using (
  public.can('availability', 3) or artist_id in (select public.my_artist_ids())
) with check (
  public.can('availability', 3) or artist_id in (select public.my_artist_ids())
);

create policy refunds_read on public.refunds for select to authenticated using (public.can('deposits', 3));

-- Reviews
create policy reviews_public on public.reviews for select using (
  (state = 'approved' and permission_to_publish) or public.can('reviews', 3)
);
create policy reviews_write on public.reviews for update to authenticated using (public.can('reviews', 3)) with check (public.can('reviews', 3));
create policy reviews_delete on public.reviews for delete to authenticated using (public.can('reviews', 4));

-- Shop (future): public only when the switch is on
create policy products_public on public.products for select using (
  (published and public.switch_on('shop_products')) or public.can('products', 2)
);
create policy products_write on public.products for all to authenticated using (public.can('products', 3)) with check (public.can('products', 3));
create policy variants_public on public.product_variants for select using (
  public.switch_on('shop_products') or public.can('products', 2)
);
create policy variants_write on public.product_variants for all to authenticated using (public.can('products', 3)) with check (public.can('products', 3));
create policy orders_staff on public.orders for select to authenticated using (public.can('orders', 2));
create policy orders_write on public.orders for update to authenticated using (public.can('orders', 3)) with check (public.can('orders', 3));

create policy notifications_staff on public.notifications for select to authenticated using (public.can('enquiries', 3));

-- Audit: read-only for permitted roles; nobody can update/delete
create policy audit_read on public.audit_log for select to authenticated using (public.can('audit', 2));
revoke update, delete, truncate on public.audit_log from anon, authenticated;
revoke update, delete, truncate on public.booking_status_history from anon, authenticated;
