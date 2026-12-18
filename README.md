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

Admin (`/admin`): dashboard, enquiries, bookings, calendar and availability, clients, invoices, the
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

### Calendar links

Calendar → **Add to your calendar** creates a private link that Google, Apple or Outlook calendar
subscribes to. **My bookings** (for people whose login is linked to an artist profile) lists the
bookings that artist is assigned to; **Whole studio** (needs bookings View) lists every booking.
Both add the person's own open tasks that have a due date. Events are all-day, one per booking
day, from 30 days back to about a year ahead; approved and rescheduled bookings show as tentative,
and cancelled ones drop out.

Events carry the booking reference, looks, area, status, artists and a link to the booking in
admin, never the client's name, phone, email, venue or notes, because calendar apps copy events
to Google, Apple or Microsoft. The link is shown once; only a hash of it is stored. Each fetch
re-checks that the person is still active and allowed to see the feed, so removing the link,
their roles or their artist link empties it at the calendar's next refresh (Google refreshes
every few hours, sometimes up to a day). Each person can have five live links. Deactivating
someone under Team & access empties all of theirs straight away.

### Online payments (Razorpay payment links)

Off until Settings → **Take payments online** is on and the Razorpay keys are saved (setup step 8).
Then each due payment has a **Payment link** button: it creates a Razorpay link for exactly that
amount, which staff copy or send with **Send on WhatsApp** (Razorpay itself sends the client
nothing). The client pays by UPI, card or net banking; Razorpay calls `razorpay-webhook`, and the
payment is marked paid with the method and Razorpay payment id. A paid advance moves a confirmed
booking to "advance received" (emailing the client as usual) and ticks the payment tasks.

While a link is out, the payment can't be marked paid, waived, re-priced or deleted in the admin,
so the client can't pay twice; **Cancel link** first. A link works until a week after the due date
(at least two days, two weeks with no due date). Payments received through Razorpay can't be undone
in the admin; refunds are made in the Razorpay dashboard. When something needs a person (a client
pays a link after the payment was settled another way, pays after a cancellation, or the amount
differs), it is recorded and a task appears on the booking. Every webhook delivery is checked
against Razorpay's signature and recorded once in `payment_events`, without client details.
Razorpay charges a fee on each payment (about 2%, UPI often less); check your plan.

### Invoices

Created from a booking (or from scratch) under Admin → Invoices, edited as a draft with a live
preview, then issued. Issuing assigns the next number in the financial year
(`PREFIX/26-27/0001`: consecutive, at most 16 characters, CGST Rule 46), freezes the business
details and recomputes every total on the server (`issue_invoice()`). Issued invoices can't be
edited or deleted, only cancelled, and a cancelled number is never reused. Print or save as PDF
from the browser.

- **With GST**: titled “Tax Invoice”. CGST + SGST when the service is performed in the studio's
  state, IGST otherwise (place of supply for beauty services is where they're performed, IGST
  Act s.12(4)). Needs a GSTIN under Invoice details. Defaults to 5%, the rate for beauty services
  without input tax credit since 22 Sep 2025, and SAC 9997; confirm both with your accountant.
- **Without GST**: titled “Invoice” for an unregistered business, or “Bill of Supply” when a
  registered business issues one for an exempt supply.
- Business details (legal name, address, GSTIN, payment details) live in `invoice_settings`,
  which only staff with invoice access can read. Super Admin and Business Owner have full
  access, Studio Manager can create and issue, and other roles can't see invoices.
- Invoices keep a snapshot of the client's details, so they survive the client record being
  deleted, as tax law requires.

### Roles

Super Admin, Business Owner, Studio Manager, Makeup Artist, Inventory Manager and Content
Manager. The matrix is in `role_permissions` (seeded in `0004_seed_platform.sql`) and can be
viewed under Admin → Team & access. RLS policies and RPCs enforce it through `public.can(area, level)`.
Migration 0014 adds three areas: `tasks` (owners and managers full, artists and others their own),
`payments` (owners full, managers edit) and `procurement` (owners and inventory managers full,
managers edit, artists see the supplies on their own bookings).

### Audit

Triggers on every table write to `audit_log`, recording who did it, the action (insert, update,
delete, status_change, switch_change, permission_change, price_change, publish, artist_assigned)
and the before/after rows. Logins, exports and data-deletion requests go through `log_action()`.

### Privacy (DPDP Act)

Migration `0013_privacy_retention.sql` and `docs/dpdp-compliance.md` cover the Digital Personal
Data Protection Act, 2023 and the DPDP Rules, 2025. The compliance document has the findings,
data inventory, retention schedule, request procedure, breach runbook and owner actions.

- **Deleting a client:** a client's page has **Delete personal data**, which calls
  `forget_customer()`. It erases their messages, notes, addresses, reviews, sent-email records
  and draft invoices, then deletes the client record. Issued invoices are kept, because GST law
  requires it.
- **Client data download:** **Download their data** calls `customer_data_export()` and returns
  everything held about one client as JSON. The download is logged.
- **Retention:** `apply_retention()` runs daily at 03:17 IST through pg_cron.
  - It clears enquiries that never became a booking after 12 months.
  - It erases clients with no activity for 12 months and no booking or invoice in 8 years.
  - It strips personal data from logs after one year.
- **Forms:** the enquiry and review forms link to the privacy notice (`/info/privacy-policy`).
  Masterclass enquiries require an "18 or older, or parent or guardian" confirmation.

## Repository layout

```
supabase/migrations/   0001 schema · 0002 security, RLS, audit · 0003 functions · 0004 platform seed · 0005 hardening
                       0006 public RPC hardening · 0007 portrait illustration flag · 0008 enquiry email, link previews
                       0009 customer confirmation switch · 0010 booking status emails · 0011 invoices · 0012 Google reviews
                       0013 privacy: erasure, data export, retention job
                       0014 booking operations: tasks, payment schedule, supplies and costs, closure, morning summary
                       0015 Google sign-in: names new accounts from Google profiles
                       0016 calendar links for Google, Apple and Outlook calendars
                       0017 online payments: Razorpay payment links and webhook events
supabase/functions/    notify-enquiry: emails the team, and confirms to the customer, when a website enquiry arrives (Resend)
                       notify-booking: emails the customer when their booking status changes
                       notify-digest: emails each team member a morning summary of tasks, payments and supplies
                       calendar-feed: serves a team member's private calendar link as an iCalendar feed
                       payment-link: creates or cancels a Razorpay payment link for a due payment
                       razorpay-webhook: marks payments paid when Razorpay reports them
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
   - **Google sign-in (optional, team only).** In Google Cloud → APIs & Services → Credentials,
     create an OAuth client of type *Web application*. Add
     `https://<project-ref>.supabase.co/auth/v1/callback` as an authorised redirect URI and the
     deployed domain as an authorised JavaScript origin. On the OAuth consent screen, ask only for
     the default `email`, `profile` and `openid` scopes and publish the app (Testing mode limits
     sign-in to listed test users).
   - Supabase → Authentication → Sign In / Providers → Google: turn it on and paste the client ID
     and client secret there (never in the repo). Then, under the same page's settings, turn on
     **Allow manual linking** so people can link Google from **Your account**.
   - The sign-in page shows **Continue with Google** only once the provider is on. A new Google
     account gets no access until someone grants it a role, exactly like an email sign-up. A
     Google account whose email matches an existing confirmed account is linked to it
     automatically; when the emails differ, the person signs in with their password and uses
     **Your account → Link Google**.
8. Enquiry emails (optional; without them enquiries still arrive in the admin and by WhatsApp):
   - Deploy the function: `supabase functions deploy notify-enquiry --no-verify-jwt`. It only takes
     an enquiry id and sends at most one email per enquiry, so it needs no caller token.
   - Supabase → Edge Functions → Secrets: add `RESEND_API_KEY` (a Resend key with sending access,
     restricted to your domain).
   - Point the database trigger at the function, in the SQL editor:
     `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-enquiry', 'notify_enquiry_url');`
   - Admin → Settings: set **Send new-enquiry emails from** (an address on the Resend domain) and
     **Website address**. Under Team & access, each person's **Email new website enquiries**
     switch decides who gets them; only active people whose role can see enquiries are emailed.
   - Customers who give an email address get a confirmation with their reference, dates, looks
     and the studio's WhatsApp number (Settings → **Email customers a confirmation**). Because the
     address comes from an anonymous form, it never repeats the customer's message, venue or
     package text, and an address gets at most three a day. Replies go to the Contact **Email**
     if set; otherwise the email says replies aren't read and points to WhatsApp.
   - Booking status emails: deploy `notify-booking` the same way and add
     `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-booking', 'notify_booking_url');`.
     Customers with an email address are told when a booking is approved, confirmed, gets an
     artist, has its advance recorded (with the amount), is rescheduled, cancelled or completed
     (with a link to leave a review). Staff notes and cancellation reasons are never sent, and the
     status dialogs in admin say whether the client will be emailed. Settings → **Email customers
     when their booking status changes** turns it off.
   - Morning summary: deploy `notify-digest` the same way (`--no-verify-jwt`; it only reads the
     summary through the service role) and add
     `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-digest', 'notify_digest_url');`.
     Migration 0014 schedules it with pg_cron (job `ops-digest`, 02:17 UTC = 07:47 IST).
   - Calendar links: `supabase functions deploy calendar-feed --no-verify-jwt`. Calendar apps can't
     sign in, so the random token in each link is the credential. It needs no secrets.
   - Online payments (optional): open a Razorpay account and complete KYC. Start with **Test mode**
     keys to try it, then switch to live keys.
     - Deploy `supabase functions deploy payment-link` (with the JWT check: only signed-in staff
       call it) and `supabase functions deploy razorpay-webhook --no-verify-jwt`.
     - Razorpay → Account & Settings → Webhooks → Add: URL
       `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, a secret you make up, and
       the events `payment_link.paid`, `payment_link.expired` and `payment_link.cancelled`.
     - Supabase → Edge Functions → Secrets: add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`
       (Razorpay → API Keys) and `RAZORPAY_WEBHOOK_SECRET` (the webhook secret). Paste them
       straight into Supabase; never into the repo or a chat.
     - Admin → Settings: turn on **Take payments online**. Create a link for a small test
       payment, pay it with Razorpay's test UPI id, and check it turns paid.
   - Each attempt is recorded in `notifications` (channel `email`): `sent`, `failed` with the
     Resend error, or `not_connected` listing what's missing. Failed attempts can be retried by
     calling the function again with the enquiry id.
9. Link previews (WhatsApp, Facebook and others) are written into `index.html` at build time from
   Settings → Search engines & link previews. Set a 1200 × 630 **Link preview image** (the home
   hero photo is used if blank), then redeploy on Vercel for changes to show. Every page shares
   the same preview, and apps cache previews for a while; Facebook's Sharing Debugger refreshes it.

## Development

```
npm install
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm run dev
npm run build                # typecheck + production build
```

### Tests

Every pull request runs `.github/workflows/ci.yml`:

- **Build and browser tests:** typecheck, production build, then Playwright on a desktop and a
  phone screen. The browser tests use a build that points at a fake Supabase host (`.env.e2e`),
  and `tests/e2e/mock.ts` answers every request from fixtures, so they never touch real data.
  They cover the home, looks and packages pages, the enquiry form through to its reference, and
  the admin dashboard, booking page, closing a booking, tasks, payments and the shopping list.
  They fail on any browser console error, and check that prices and the shop stay hidden while
  their switches are off.
- **Migrations and database tests:** starts a blank local Supabase database, applies every
  migration from scratch plus the studio seed, then runs `supabase/tests/*.sql`. Each file runs
  in a transaction that is rolled back. They cover access per role (anonymous visitors, staff
  with no role, artists, content managers, owners), the public enquiry and tracking functions
  and their rate limits, the booking lifecycle, tasks, payments, supplies and closing, invoice
  totals, numbering and deletion, client data export and erasure, Google sign-up names, and
  calendar links (who can create which, what they show, and that losing access empties them),
  and online payments (the guard while a link is out, and every webhook outcome).
- **Unit tests:** `tests/unit/*.test.ts` run under Node: the calendar feed's iCalendar output,
  parsed with ical.js the way a calendar app would read it, and the Razorpay webhook's signature
  check and event parsing.

To run them locally (the database tests need Docker):

```
npx playwright install chromium   # once
npm run test:e2e
npm run test:unit                  # calendar feed output, Razorpay signature checks
npm run db:start                   # local Postgres on port 54322 with all migrations
npm run test:sql
npm run db:reset                   # start again from a blank database after changing a migration
```

`scripts/test-sql.sh` refuses to run against anything but a local database.

**Changing the database:** write the next `supabase/migrations/00NN_*.sql`, add or update tests
in `supabase/tests`, and run `npm run db:reset && npm run test:sql`. Apply the migration to the
live project only after the pull request passes and is merged.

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
- Google reviews are added by hand under Admin → Reviews: copied word for word, with the link to
  the review on Google (required) and its date. They show “Posted on Google” with that link.
  Nothing is fetched from Google automatically, so the site never shows a review the studio
  hasn't checked. A review photo can only be saved when “Client agreed to show this photo” is
  ticked (enforced in the database). Set Settings → Contact → **Google reviews link** to add
  “Read all our reviews on Google” to the reviews page and a “Review us on Google” prompt after
  a client leaves a review.

## Known limitations

- WhatsApp handoff uses click-to-chat links. The WhatsApp Business API and SMS aren't connected;
  the `notifications` table records those as `not_connected`. Customers who give an email get an
  enquiry confirmation and booking status emails; those without one hear only by WhatsApp or phone.
- Booking tracking (when switched on) checks the reference plus phone number. There is no
  OTP because SMS isn't connected.
- The public RPCs (`submit_enquiry`, `save_package`, `track_enquiry`, `submit_review`) are
  rate limited per connection, and enquiries also per phone number (`rate_limit()` in
  migration 0006). There is no captcha; if spam gets past the limits, add Vercel/Cloudflare
  WAF rules or a captcha.
- Emails sent: Supabase Auth (sign-up, magic link, password reset) through the custom SMTP sender,
  and new website enquiries (to the team, and a confirmation to the customer) through the
  `notify-enquiry` function, and booking status changes to the customer through `notify-booking`.
- Payments are recorded by hand unless online payments are on, and even then staff send each
  payment link themselves. Reminders are WhatsApp messages a staff member sends from a prefilled
  link (with the payment link, if one is out); nothing is sent to clients automatically. Refunds
  of online payments are made in the Razorpay dashboard and recorded by hand.
- Invoices are printed or saved as PDF from the browser and sent by hand; they aren't emailed
  automatically. There are no credit notes or receipt vouchers for advances yet, so a
  GST-registered studio taking advances should check with its accountant how to document them.
