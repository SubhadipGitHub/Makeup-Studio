# Makeup Studio

A white-label website and admin portal for a makeup artist or studio. Every studio-specific
value — name, wordmark, colours, fonts, phone and WhatsApp numbers, services, looks, packages,
policies — lives in the database, so one codebase serves any studio. The first configured
tenant is **Madhushree's Makeup Artistry** (`supabase/tenants/madhushree.sql`).

- **Frontend:** Vite + React + TypeScript, deployed on Vercel as a static SPA.
- **Backend:** Supabase (Postgres with row-level security, Auth, Storage). There is no custom
  server; business rules live in SQL functions and triggers.

## What it does

Public site: home, looks, services, packages, a package builder with shareable links, portfolio,
behind the scenes, masterclass, about, policy pages, and an enquiry form. An enquiry is saved
with a reference number and then handed off to the studio's WhatsApp (wa.me link, plus Copy and
Call fallbacks). Artists, reviews and the shop stay hidden until real content exists and the
matching switch is on.

Admin (`/admin`): dashboard, enquiries, bookings, calendar and availability, clients, the
catalogue (services, add-ons, package templates, builder options, promotions), content (looks,
portfolio, pages, FAQs, reviews, artists), shop (products, variants, orders), branding,
feature switches, team and roles, and the audit history.

### Feature switches (all off at launch)

| Switch | Off | On |
|---|---|---|
| `online_booking_confirmation` | Enquiries only; “Send enquiry on WhatsApp” | Clients can track their booking at `/track` |
| `price_display` | Every price reads “Price on enquiry”; prices are stripped server-side in `public_catalog()` | Prices and builder estimates shown |
| `shop_products` | Shop hidden; `/shop` and `/products/*` redirect home | Shop visible |

### Booking lifecycle

Enquiry (new → contacted → quoted → waiting → converted / closed) → **Approved** → Confirmed →
Artist assigned ↔ Advance received → Completed. Cancelled is allowed from any active state,
and Rescheduled → Confirmed. A booking's status can only change through
`change_booking_status()`, `record_deposit()` and `assign_artist()`; a trigger blocks direct
updates. Every transition is written to `booking_status_history`, which API roles cannot
update or delete.

### Roles

Super Admin, Business Owner, Studio Manager, Makeup Artist, Inventory Manager and Content
Manager. The matrix is in `role_permissions` (seeded in `0004_seed_platform.sql`) and can be
viewed under Admin → Team & access. RLS policies and RPCs enforce it through `public.can(area, level)`.

### Audit

Triggers on every table write to `audit_log`, recording who did it, the action (insert, update,
delete, status_change, switch_change, permission_change, price_change, publish, artist_assigned)
and the before/after rows. Logins, exports and data-deletion requests go through `log_action()`.

## Repository layout

```
supabase/migrations/   0001 schema · 0002 security, RLS, audit · 0003 functions · 0004 platform seed · 0005 hardening
supabase/tenants/      per-studio branding and catalogue seed (madhushree.sql)
src/lib/               supabase client, site/branding context, auth/permissions, formatting
src/components/        layout, enquiry form, shared UI
src/pages/             public pages
src/admin/             admin portal (generic CRUD engine + operational screens)
```

## Setting up a new studio

1. Create a Supabase project and run `supabase/migrations/*.sql` in order (SQL editor or `supabase db push`).
2. Copy `supabase/tenants/madhushree.sql`, change the values, and run it. Or leave the tenant
   empty and fill everything in from Admin → Branding & settings and the catalogue screens.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`) locally and in Vercel.
4. In Supabase → Authentication → URL configuration, set the Site URL to the deployed domain
   and add `https://<domain>/admin` to the redirect URLs. Otherwise email confirmation and
   magic links point at localhost.
5. Open `/admin`, choose “New team member”, create an account, confirm the email, and sign in.
   While no Super Administrator exists, the first signed-in user is offered
   **Become administrator**. Do this straight after deploying: until someone claims it,
   anyone who can sign up could claim it.
6. Set up a custom SMTP sender before inviting anyone else. Supabase's built-in email only
   delivers to members of your Supabase organisation, a few messages an hour, so staff
   sign-up and password-reset emails would silently not arrive. With Resend:
   - Add a domain you control in Resend (the `vercel.app` domain can't be used) and add the
     DKIM and SPF records it lists. On GoDaddy, Cloudflare and similar, Resend's one-click
     DNS link does this. Sending needs only the DKIM and SPF records to be verified.
   - Create a Resend API key with **Sending access**, restricted to that domain. Paste it
     straight into Supabase; don't commit it or store it in the repo.
   - Supabase → Authentication → Emails → SMTP settings: enable custom SMTP with host
     `smtp.resend.com`, port `465`, username `resend`, the API key as password, a sender
     address on the verified domain (e.g. `no-reply@<domain>`) and the studio's name.
   - Raise the hourly email limit under Authentication → Rate Limits if you invite several
     people at once, then send yourself a password reset from `/admin` to confirm delivery.
7. Invite everyone else the same way and give them roles under Team & access.

## Development

```
npm install
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm run dev
npm run build                # typecheck + production build
```

## Content rules carried over from the brief

- Only authentic photographs: no AI-generated images of people, and the AI-labelled post is
  excluded. Until real photos are uploaded, pages show a typographic monogram.
- Nothing is invented: no qualifications, awards, years, reviews, team details or prices.
  Seeded services, packages, options, FAQs and pages are flagged `needs_review`, and the
  dashboard counts them.
- Second-language (Bengali) copy is stored but stays hidden until it is approved and
  `local_language_enabled` is on.
- Reviews appear only when approved with the client's permission. The Artists page appears
  only once an artist has a public profile and has given permission.

## Known limitations

- WhatsApp handoff uses click-to-chat links. The WhatsApp Business API, SMS and email
  notifications are not connected; the `notifications` table records them as `not_connected`.
- Booking tracking (when switched on) checks the reference plus phone number. There is no
  OTP because SMS isn't connected.
- The public RPCs (`submit_enquiry`, `save_package`, `track_enquiry`, `submit_review`) are
  rate limited per connection, and enquiries also per phone number (`rate_limit()` in
  migration 0006). There is no captcha; if spam gets past the limits, add Vercel/Cloudflare
  WAF rules or a captcha.
- Only Supabase Auth emails (sign-up, magic link, password reset) are sent, through the
  custom SMTP sender. Enquiry and booking notifications are not emailed.
- Payments are recorded manually (amount and method); there is no payment gateway.
