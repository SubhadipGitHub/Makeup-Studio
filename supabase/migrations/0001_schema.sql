-- Makeup Studio platform: core schema
-- Generic, multi-purpose schema for a makeup studio website + admin portal.
-- Tenant branding/content lives in data (studio_settings etc.), not in code.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Studio settings (singleton) — branding, contact, language, theme
-- ---------------------------------------------------------------------------
create table public.studio_settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default 'Your Studio Name',
  wordmark_primary text not null default 'Your Studio',
  wordmark_secondary text not null default 'Makeup Artistry',
  owner_display_name text not null default 'the studio',
  tagline text,
  tagline_local text,
  intro_text text,
  intro_text_local text,
  positioning_text text,
  phone_primary text,
  phone_secondary text,
  show_phone_secondary boolean not null default false,
  whatsapp_number text,
  country_dial_code text not null default '91',
  email text,
  instagram_handle text,
  threads_handle text,
  facebook_url text,
  youtube_url text,
  location_text text,
  service_area text,
  local_language_name text,
  local_language_label text,
  local_language_enabled boolean not null default false,
  hero_image_url text,
  portrait_image_url text,
  logo_url text,
  colors jsonb not null default '{}'::jsonb,
  fonts jsonb not null default '{}'::jsonb,
  reference_prefix text not null default 'ENQ',
  daily_booking_capacity int not null default 1 check (daily_booking_capacity >= 1),
  enquiry_ack_message text not null default 'Your enquiry has been sent to the studio on WhatsApp. We will reach out to you soon.',
  booking_cta_label text not null default 'Book your date',
  contact_strip_title text not null default 'Get in touch',
  seo_title text,
  seo_description text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------------------------------------------------------------------------
-- Feature switches
-- ---------------------------------------------------------------------------
create table public.feature_switches (
  key text primary key check (key in ('online_booking_confirmation','price_display','shop_products')),
  label text not null,
  description_off text,
  description_on text,
  enabled boolean not null default false,
  sort_order int not null default 0,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Admin users, roles, permissions
-- ---------------------------------------------------------------------------
create table public.staff (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  roles text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login timestamptz,
  constraint staff_roles_valid check (roles <@ array['super_admin','business_owner','studio_manager','makeup_artist','inventory_manager','content_manager']::text[])
);

create table public.role_permissions (
  role text not null,
  area text not null,
  level text not null check (level in ('F','E','V','O','-')),
  primary key (role, area)
);

-- ---------------------------------------------------------------------------
-- Customers & accounts
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  phone_norm text generated always as (right(regexp_replace(phone, '\D', '', 'g'), 10)) stored,
  whatsapp_same boolean not null default true,
  whatsapp text,
  email text,
  preferred_language text,
  preferred_contact text,
  consent_contact boolean not null default false,
  consent_at timestamptz,
  notes text,
  account_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_phone_norm_idx on public.customers(phone_norm);

-- ---------------------------------------------------------------------------
-- Catalogue: looks, services, add-ons, packages, builder options
-- ---------------------------------------------------------------------------
create table public.look_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  name_local text,
  description text,
  description_local text,
  hero_image_url text,
  sort_order int not null default 0,
  visible boolean not null default true
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  name_local text,
  summary text,
  description text,
  inclusions text[] not null default '{}',
  duration_text text,
  starting_price numeric(12,2),
  images text[] not null default '{}',
  faq jsonb not null default '[]'::jsonb,
  look_category_id uuid references public.look_categories(id) on delete set null,
  visible boolean not null default true,
  needs_review boolean not null default false,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.add_ons (
  id uuid primary key default gen_random_uuid(),
  service_id uuid references public.services(id) on delete cascade,
  name text not null,
  name_local text,
  price numeric(12,2),
  visible boolean not null default true,
  needs_review boolean not null default false,
  sort_order int not null default 0
);

create table public.package_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  name_local text,
  description text,
  inclusions text[] not null default '{}',
  price numeric(12,2),
  default_selections jsonb not null default '{}'::jsonb,
  featured boolean not null default false,
  visible boolean not null default true,
  needs_review boolean not null default false,
  sort_order int not null default 0
);

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  name_local text,
  help_text text,
  type text not null check (type in ('single','multi','counter')),
  sort_order int not null default 0,
  visible boolean not null default true
);

create table public.options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.option_groups(id) on delete cascade,
  key text not null,
  name text not null,
  name_local text,
  description text,
  price numeric(12,2),
  included boolean not null default false,
  image_url text,
  rules jsonb not null default '{}'::jsonb,   -- e.g. {"events":["wedding","reception"]}
  visible boolean not null default true,
  needs_review boolean not null default false,
  sort_order int not null default 0,
  unique (group_id, key)
);

create table public.saved_packages (
  id uuid primary key default gen_random_uuid(),
  share_token text not null unique default encode(gen_random_bytes(9), 'hex'),
  customer_id uuid references public.customers(id) on delete set null,
  template_id uuid references public.package_templates(id) on delete set null,
  selections jsonb not null default '{}'::jsonb,
  estimated_total numeric(12,2),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Media, portfolio, content
-- ---------------------------------------------------------------------------
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  path text,
  url text not null,
  alt_text text,
  credit text,
  permission_granted boolean not null default false,
  ai_flag boolean not null default false,
  uploaded_by uuid,
  created_at timestamptz not null default now()
);

create table public.portfolio_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'portfolio' check (kind in ('portfolio','behind_the_scenes')),
  image_url text not null,
  alt_text text,
  look_category_id uuid references public.look_categories(id) on delete set null,
  caption text,
  caption_local text,
  permission_granted boolean not null default false,
  ai_flag boolean not null default false,
  featured boolean not null default false,
  visible boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table public.content_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  title_local text,
  body text,
  body_local text,
  local_approved boolean not null default false,
  state text not null default 'draft' check (state in ('draft','published')),
  show_in_footer boolean not null default false,
  needs_review boolean not null default false,
  seo_title text,
  seo_description text,
  updated_at timestamptz not null default now()
);

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  topic text not null default 'general',
  question text not null,
  answer text not null,
  question_local text,
  answer_local text,
  visible boolean not null default true,
  needs_review boolean not null default false,
  sort_order int not null default 0
);

create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text,
  type text not null default 'banner' check (type in ('banner','code')),
  code text,
  starts_at timestamptz,
  ends_at timestamptz,
  visible boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Enquiries, bookings, lifecycle
-- ---------------------------------------------------------------------------
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  source text not null default 'form' check (source in ('form','builder','whatsapp','call','instagram','other')),
  type text not null default 'booking' check (type in ('booking','package','masterclass','general')),
  event_dates date[] not null default '{}',
  date_flexible boolean not null default false,
  looks text[] not null default '{}',
  venue text,
  area text,
  visit_type text,
  people_count int,
  preferred_time text,
  message text,
  saved_package_id uuid references public.saved_packages(id) on delete set null,
  package_summary jsonb,
  status text not null default 'new' check (status in ('new','contacted','quoted','waiting','converted','closed')),
  close_reason text,
  assigned_to uuid references public.staff(id) on delete set null,
  internal_notes text,
  utm jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index enquiries_status_idx on public.enquiries(status, created_at desc);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  enquiry_id uuid references public.enquiries(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'approved' check (status in ('approved','confirmed','artist_assigned','deposit_received','completed','cancelled','rescheduled')),
  event_date date,
  event_dates date[] not null default '{}',
  location text,
  snapshot jsonb,
  quoted_amount numeric(12,2),
  deposit_status text not null default 'none' check (deposit_status in ('none','received','refunded')),
  deposit_amount numeric(12,2),
  deposit_method text check (deposit_method in ('offline','online')),
  deposit_received_at timestamptz,
  cancellation_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bookings_date_idx on public.bookings(event_date);

create table public.booking_status_history (
  id bigserial primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  from_status text,
  to_status text not null,
  old_date date,
  new_date date,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  note text
);

create table public.artists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.staff(id) on delete set null,
  name text not null,
  speciality text,
  contact text,
  photo_url text,
  bio text,
  bio_local text,
  public_profile boolean not null default false,
  permission_granted boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.booking_artists (
  booking_id uuid not null references public.bookings(id) on delete cascade,
  artist_id uuid not null references public.artists(id) on delete cascade,
  assigned_by uuid,
  assigned_at timestamptz not null default now(),
  primary key (booking_id, artist_id)
);

create table public.availability (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  artist_id uuid references public.artists(id) on delete cascade, -- null = whole studio
  state text not null check (state in ('available','blocked','leave','travel')),
  note text,
  created_at timestamptz not null default now()
);
create index availability_date_idx on public.availability(date);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount numeric(12,2),
  status text not null default 'pending' check (status in ('pending','paid','declined')),
  reason text,
  recorded_by uuid,
  recorded_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  display_name text,
  rating int check (rating between 1 and 5),
  text text not null,
  photo_url text,
  permission_to_publish boolean not null default false,
  photo_consent boolean not null default false,
  state text not null default 'pending' check (state in ('pending','approved','rejected')),
  moderated_by uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Future shop (hidden while shop_products switch is off)
-- ---------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  images text[] not null default '{}',
  gift_options jsonb not null default '[]'::jsonb,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  shade text,
  name text not null,
  price numeric(12,2),
  stock int not null default 0
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  items jsonb not null default '[]'::jsonb,
  gift_options jsonb,
  address jsonb,
  payment_status text not null default 'pending',
  fulfilment_status text not null default 'placed' check (fulfilment_status in ('placed','packed','shipped','delivered','returned','cancelled')),
  tracking text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications & audit
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient text,
  channel text check (channel in ('whatsapp','email','sms')),
  template text,
  payload jsonb,
  status text not null default 'queued',
  enquiry_id uuid references public.enquiries(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigserial primary key,
  user_id uuid,
  user_email text,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log(created_at desc);
create index audit_log_entity_idx on public.audit_log(entity, entity_id);

-- updated_at helper
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger trg_touch_customers before update on public.customers for each row execute function public.touch_updated_at();
create trigger trg_touch_services before update on public.services for each row execute function public.touch_updated_at();
create trigger trg_touch_enquiries before update on public.enquiries for each row execute function public.touch_updated_at();
create trigger trg_touch_bookings before update on public.bookings for each row execute function public.touch_updated_at();
create trigger trg_touch_pages before update on public.content_pages for each row execute function public.touch_updated_at();
create trigger trg_touch_settings before update on public.studio_settings for each row execute function public.touch_updated_at();
create trigger trg_touch_switches before update on public.feature_switches for each row execute function public.touch_updated_at();
