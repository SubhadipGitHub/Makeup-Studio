-- Tenant configuration: Madhushree's Makeup Artistry
-- Source: developer handoff (Phases 1–3, 16 Dec 2026).
-- Rules followed: no invented prices, reviews, qualifications, years, awards, team details.
-- Items still to be confirmed by the owner are flagged needs_review = true and show in the admin dashboard.
-- Bengali (local language) lines stay hidden until local_language_enabled is switched on after approval.

update public.studio_settings set
  business_name        = 'Madhushree''s Makeup Artistry',
  wordmark_primary     = 'Madhushree''s',
  wordmark_secondary   = 'Makeup Artistry',
  owner_display_name   = 'Madhushree',
  tagline              = 'A modern look, with a touch of Bengali tradition.',
  positioning_text     = 'Bridal makeup artist from Kolkata',
  intro_text           = 'Bengali bridal makeup for your wedding day, reception and bidai, with saree draping and festive looks. A modern look, with a touch of Bengali tradition.',
  phone_primary        = '6294976979',
  phone_secondary      = '97352 65650',
  show_phone_secondary = false,
  whatsapp_number      = '6294976979',
  country_dial_code    = '91',
  instagram_handle     = 'madhushree_roysingha',
  threads_handle       = 'madhushree_roysingha',
  facebook_url         = 'https://www.facebook.com/roysinghamadhushree',
  youtube_url          = null,
  location_text        = 'Kolkata, West Bengal',
  service_area         = null,
  local_language_name  = 'Bengali',
  local_language_label = 'বাংলা',
  local_language_enabled = false,
  colors = '{
    "bg": "#F6EFE3", "bg_alt": "#FBF7F0", "bg_soft": "#E9D3C4",
    "text": "#1B1416", "muted": "#6B5A55", "line": "#D9CBB8",
    "primary": "#A3122B", "primary_dark": "#5A101E",
    "accent": "#B08D57", "accent_dark": "#8A6A3B"
  }'::jsonb,
  fonts = '{"display": "Cormorant Garamond", "body": "Inter", "local": "Noto Serif Bengali"}'::jsonb,
  reference_prefix     = 'MMA',
  daily_booking_capacity = 1,
  enquiry_ack_message  = 'Your enquiry has been sent to Madhushree on WhatsApp. She will reach out to you soon.',
  booking_cta_label    = 'Book your date',
  contact_strip_title  = 'Ring or Ping',
  seo_title            = 'Madhushree''s Makeup Artistry — Bengali bridal makeup, Kolkata',
  seo_description      = 'Bengali bridal makeup artist from Kolkata. Bride, reception and bidai looks, saree draping and festive looks. Ring or Ping 6294976979.'
where id = 1;

-- Look categories (from published work)
insert into public.look_categories(slug, name, description, sort_order) values
('bride',         'Bride',            'Bengali bridal looks for the wedding day.', 1),
('reception',     'Reception look',   'Looks for the reception evening.', 2),
('bidai',         'Bidai look',       'Looks for the bidai.', 3),
('festive-puja',  'Festive / Puja',   'Festive and Durga Puja looks.', 4),
('saree-draping', 'Saree draping',    'Saree draping for brides.', 5)
on conflict (slug) do nothing;

-- Services seen in her published work. Final list, inclusions and prices: to be confirmed by the owner.
insert into public.services(slug, name, summary, duration_text, look_category_id, needs_review, sort_order)
select v.slug, v.name, v.summary, 'On enquiry', lc.id, true, v.sort_order
from (values
  ('bridal-makeup',   'Bengali bridal makeup', 'Bridal makeup for your wedding day.', 'bride', 1),
  ('reception-look',  'Reception look',        'Makeup for your reception.', 'reception', 2),
  ('bidai-look',      'Bidai look',            'Makeup for your bidai.', 'bidai', 3),
  ('saree-draping',   'Saree draping',         'Saree draping for brides.', 'saree-draping', 4),
  ('festive-looks',   'Festive / Puja looks',  'Festive and Durga Puja looks.', 'festive-puja', 5)
) v(slug, name, summary, look, sort_order)
left join public.look_categories lc on lc.slug = v.look
on conflict (slug) do nothing;

-- Package templates: Phase 2 proposals — owner to confirm or replace
insert into public.package_templates(slug, name, description, default_selections, featured, needs_review, sort_order) values
('wedding-day-bride', 'Wedding Day Bride', 'Bridal makeup for the wedding day.',
  '{"events":["wedding"],"people":{"bride":1}}', true, true, 1),
('bride-reception',   'Bride + Reception', 'Your wedding day and reception looks.',
  '{"events":["wedding","reception"],"people":{"bride":1}}', true, true, 2),
('full-wedding',      'Full Wedding',      'Looks for the wedding, reception and bidai.',
  '{"events":["wedding","reception","bidai"],"people":{"bride":1}}', true, true, 3)
on conflict (slug) do nothing;

-- Builder options
insert into public.options(group_id, key, name, sort_order, needs_review)
select g.id, v.key, v.name, v.sort_order, v.needs_review
from (values
  ('events', 'wedding', 'Wedding', 1, false),
  ('events', 'reception', 'Reception', 2, false),
  ('events', 'bidai', 'Bidai', 3, false),
  ('events', 'festive_puja', 'Festive / Puja', 4, false),
  ('events', 'masterclass', 'Masterclass enquiry', 5, false),
  ('people', 'bride', 'Bride', 1, false),
  ('people', 'family', 'Family members', 2, false),
  ('people', 'bridesmaids', 'Bridesmaids', 3, false),
  ('makeup_style', 'traditional', 'Traditional Bengali bridal', 1, true),
  ('makeup_style', 'modern_traditional', 'Modern, with a touch of tradition', 2, true),
  ('makeup_style', 'discuss', 'Let''s discuss', 3, false),
  ('hairstyling', 'yes', 'Include hairstyling', 1, true),
  ('hairstyling', 'no', 'Not needed', 2, false),
  ('draping', 'yes', 'Include draping', 1, true),
  ('draping', 'no', 'Not needed', 2, false),
  ('saree_styling', 'yes', 'Include saree styling', 1, true),
  ('saree_styling', 'no', 'Not needed', 2, false),
  ('lashes', 'yes', 'Include lashes', 1, true),
  ('lashes', 'no', 'Not needed', 2, false),
  ('consultation', 'yes', 'Consultation before the event', 1, true),
  ('consultation', 'no', 'Not needed', 2, false),
  ('travel', 'studio', 'I will come to the studio', 1, true),
  ('travel', 'visit', 'Home or venue visit', 2, true)
) v(grp, key, name, sort_order, needs_review)
join public.option_groups g on g.key = v.grp
on conflict (group_id, key) do nothing;

update public.options set rules = '{"events":["wedding","reception","bidai","festive_puja"]}'::jsonb
where group_id in (select id from public.option_groups where key in ('makeup_style','hairstyling','draping','saree_styling','lashes','consultation','travel'));

-- FAQs (based on confirmed decisions; wording for owner review)
insert into public.faqs(topic, question, answer, sort_order, needs_review) values
('booking', 'How do I book?', 'Send an enquiry from this site, or Ring or Ping 6294976979 on WhatsApp or call. Madhushree will reach out to you to confirm the details.', 1, true),
('booking', 'How much does it cost?', 'Prices depend on your events and the package you need. Send an enquiry and Madhushree will share the price with you.', 2, true),
('booking', 'Do I need to pay an advance?', 'Yes. Your date is confirmed with an advance. The details are shared with you when you book.', 3, true),
('booking', 'What if I need to cancel?', 'Cancellations are very rare. If one happens, it is handled as a refund of the advance according to the refund terms shared at booking. To change a date, message us on WhatsApp or call 6294976979.', 4, true);

-- Content pages
insert into public.content_pages(slug, title, body, title_local, body_local, local_approved, state, show_in_footer, needs_review) values
('cancellation-policy', 'Cancellation policy',
$md$## Our promise to you
Your wedding dates are precious, and we treat every booking with the same care. Once your date is confirmed with the advance, our team plans around you, so you can relax knowing your day is in good hands.

**Cancellations are very rare.** Our clients book with us because they trust us to be there on their day, and we work hard to keep that trust.

**If a cancellation does happen**, it is handled as a refund of the advance, as set out in the refund terms shared with you when you book.

**Need to change your date?** Please message us on WhatsApp or call 6294976979 as early as you can, and we will do our best to help.

*Questions before you book? Ring or Ping 6294976979.*$md$,
'বাতিলকরণ নীতি',
$md$## আপনার জন্য আমাদের প্রতিশ্রুতি
আপনার বিয়ের দিনগুলি অমূল্য, আর প্রতিটি বুকিং আমরা একই যত্নে নিই। অগ্রিম দিয়ে আপনার তারিখ নিশ্চিত হলে আমাদের দল সেই দিনটিকে ঘিরে পরিকল্পনা করে, যাতে আপনি নিশ্চিন্ত থাকতে পারেন।

**বুকিং বাতিল হওয়া খুবই বিরল।** আমাদের ক্লায়েন্টরা ভরসা করেই আমাদের বুক করেন, আর সেই ভরসা রাখতে আমরা সবসময় চেষ্টা করি।

**যদি কখনও বুকিং বাতিল হয়**, তবে বুকিংয়ের সময় জানানো রিফান্ডের শর্ত অনুযায়ী অগ্রিমের অর্থ ফেরত দেওয়া হয়।

**তারিখ বদলাতে চান?** যত তাড়াতাড়ি সম্ভব WhatsApp-এ বার্তা দিন বা 6294976979 নম্বরে ফোন করুন, আমরা সাহায্য করার চেষ্টা করব।$md$,
false, 'published', true, true),

('privacy-policy', 'Privacy policy',
$md$## What we collect
When you send an enquiry we collect your name, phone number, and anything else you choose to share: email, event dates, location, number of people, the looks you want and your message.

## Why we collect it
We use these details only to reply to your enquiry, plan your booking and contact you about it. You agree to this when you send the form.

## Who sees it
Your details are stored securely and are visible only to the studio team who handle your booking. We do not sell your details.

## Your choices
You can ask us to show you, correct or delete your details at any time. Message us on WhatsApp or call 6294976979.$md$,
null, null, false, 'published', true, true),

('terms', 'Terms', 'To be supplied by the owner.', null, null, false, 'draft', true, true),

('about', 'About the artist',
$md$Madhushree is a bridal makeup artist from Kolkata. Her work centres on Bengali brides: wedding day, reception and bidai looks, saree draping, and festive and Durga Puja looks.

*A modern look, with a touch of Bengali tradition.*$md$,
null, null, false, 'published', false, true),

('masterclass', 'Bridal makeup masterclass',
$md$Madhushree runs bridal makeup training. Send a masterclass enquiry and she will share the upcoming dates, duration and fees with you.$md$,
null, null, false, 'published', false, true)
on conflict (slug) do nothing;
