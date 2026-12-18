export type Colors = Partial<{
  bg: string; bg_alt: string; bg_soft: string; text: string; muted: string; line: string;
  primary: string; primary_dark: string; accent: string; accent_dark: string;
}>;

export interface StudioSettings {
  id: number;
  business_name: string;
  wordmark_primary: string;
  wordmark_secondary: string;
  owner_display_name: string;
  tagline: string | null;
  tagline_local: string | null;
  intro_text: string | null;
  intro_text_local: string | null;
  positioning_text: string | null;
  phone_primary: string | null;
  phone_secondary: string | null;
  show_phone_secondary: boolean;
  whatsapp_number: string | null;
  country_dial_code: string;
  email: string | null;
  instagram_handle: string | null;
  threads_handle: string | null;
  facebook_url: string | null;
  youtube_url: string | null;
  google_reviews_url: string | null;
  location_text: string | null;
  service_area: string | null;
  local_language_name: string | null;
  local_language_label: string | null;
  local_language_enabled: boolean;
  hero_image_url: string | null;
  portrait_image_url: string | null;
  portrait_is_illustration?: boolean;
  site_url?: string | null;
  share_image_url?: string | null;
  notification_sender?: string | null;
  send_enquiry_confirmation?: boolean;
  send_booking_status_emails?: boolean;
  online_payments?: boolean;
  logo_url: string | null;
  colors: Colors;
  fonts: Partial<{ display: string; body: string; local: string }>;
  reference_prefix: string;
  daily_booking_capacity: number;
  enquiry_ack_message: string;
  booking_cta_label: string;
  contact_strip_title: string;
  seo_title: string | null;
  seo_description: string | null;
}

export type SwitchKey = 'online_booking_confirmation' | 'price_display' | 'shop_products';

export interface FeatureSwitch {
  key: SwitchKey;
  label: string;
  description_off: string | null;
  description_on: string | null;
  enabled: boolean;
  sort_order: number;
  updated_at: string;
  updated_by: string | null;
}

export interface LookCategory {
  id: string; slug: string; name: string; name_local: string | null;
  description: string | null; description_local: string | null; hero_image_url: string | null;
  sort_order: number; visible: boolean;
}

export interface AddOn { id: string; name: string; name_local: string | null; price: number | null }
export interface FaqItem { q: string; a: string }

export interface Service {
  id: string; slug: string; name: string; name_local: string | null; summary: string | null;
  description: string | null; inclusions: string[]; duration_text: string | null;
  starting_price: number | null; images: string[]; faq: FaqItem[]; look_category_id: string | null;
  add_ons: AddOn[];
}

export interface PackageTemplate {
  id: string; slug: string; name: string; name_local: string | null; description: string | null;
  inclusions: string[]; price: number | null; default_selections: Selections; featured: boolean;
}

export interface BuilderOption {
  id: string; key: string; name: string; name_local: string | null; description: string | null;
  price: number | null; included: boolean; image_url: string | null; rules: { events?: string[] };
}

export interface OptionGroup {
  id: string; key: string; name: string; name_local: string | null; help_text: string | null;
  type: 'single' | 'multi' | 'counter'; options: BuilderOption[];
}

export interface Catalog {
  prices_visible: boolean;
  services: Service[];
  templates: PackageTemplate[];
  groups: OptionGroup[];
}

/** Builder selections: single → option key, multi → keys[], counter → {optionKey: n} */
export type Selections = Record<string, string | string[] | Record<string, number>>;

export interface PortfolioItem {
  id: string; kind: 'portfolio' | 'behind_the_scenes'; image_url: string; alt_text: string | null;
  look_category_id: string | null; caption: string | null; caption_local: string | null; featured: boolean;
  sort_order: number;
}

export interface ContentPage {
  id: string; slug: string; title: string; title_local: string | null; body: string | null;
  body_local: string | null; local_approved: boolean; state: 'draft' | 'published';
  show_in_footer: boolean; seo_title: string | null; seo_description: string | null;
}

export interface Faq { id: string; topic: string; question: string; answer: string; question_local: string | null; answer_local: string | null }

export interface Review { id: string; display_name: string | null; rating: number | null; text: string; photo_url: string | null; created_at: string; source: 'site' | 'google'; source_url: string | null; reviewed_on: string | null }

/** Columns the public site reads for reviews. */
export const REVIEW_COLUMNS = 'id,display_name,rating,text,photo_url,created_at,source,source_url,reviewed_on';

export interface Promotion { id: string; title: string; body: string | null; type: string; code: string | null }

export const BOOKING_STATUSES = ['approved', 'confirmed', 'artist_assigned', 'deposit_received', 'completed', 'cancelled', 'rescheduled'] as const;
export type BookingStatus = typeof BOOKING_STATUSES[number];

export const BOOKING_STATUS_LABEL: Record<string, string> = {
  enquiry: 'Enquiry',
  approved: 'Approved',
  confirmed: 'Confirmed',
  artist_assigned: 'Artist assigned',
  deposit_received: 'Deposit received',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
};

export const BOOKING_STATUS_CUSTOMER: Record<string, string> = {
  enquiry: "We've received your enquiry",
  approved: 'Your date is available — a quote is on its way',
  confirmed: 'Your date is confirmed',
  artist_assigned: 'Your artist has been assigned',
  deposit_received: 'Advance received',
  completed: 'Thank you — your booking is complete',
  cancelled: 'Booking cancelled',
  rescheduled: 'Your booking has a new date',
};

export const ENQUIRY_STATUSES = ['new', 'contacted', 'quoted', 'waiting', 'converted', 'closed'] as const;
export const ENQUIRY_STATUS_LABEL: Record<string, string> = {
  new: 'New', contacted: 'Contacted', quoted: 'Quoted', waiting: 'Waiting on client', converted: 'Converted to booking', closed: 'Declined / Closed',
};

export const ROLES = ['super_admin', 'business_owner', 'studio_manager', 'makeup_artist', 'inventory_manager', 'content_manager'] as const;
export type Role = typeof ROLES[number];
export const ROLE_LABEL: Record<Role, string> = {
  super_admin: 'Super Administrator',
  business_owner: 'Business Owner',
  studio_manager: 'Studio Manager',
  makeup_artist: 'Makeup Artist',
  inventory_manager: 'Inventory Manager',
  content_manager: 'Content Manager',
};

/** The privacy notice, a content page. */
export const PRIVACY_PATH = '/info/privacy-policy';
