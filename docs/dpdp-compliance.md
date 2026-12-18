# DPDP Act compliance

This note reviews the studio site and admin against the Digital Personal Data Protection Act, 2023, and the DPDP Rules, 2025. It covers what was found, what was fixed, and what the owner still has to do. It is a working document, not legal advice. Have a lawyer read it before relying on it.

The studio is a Data Fiduciary: it decides why and how client data is used. It is not a Significant Data Fiduciary, so it doesn't need a Data Protection Officer, data audits or impact assessments. It still has to meet every other duty.

## Key dates

| Date | What applies |
| --- | --- |
| 13 Nov 2025 | Rules notified. The Data Protection Board is set up. |
| 13 Nov 2026 | Consent Manager registration (Rule 4). Doesn't affect the studio. |
| **13 May 2027** | **Everything else:** notice, security, breach reporting, retention, children's data, rights, grievance handling (Rules 3, 5 to 16). |

The highest penalties in the Act's Schedule:

| Failure | Penalty up to |
| --- | --- |
| Reasonable security safeguards | ₹250 crore |
| Reporting a breach | ₹200 crore |
| Children's data duties | ₹200 crore |
| Anything else | ₹50 crore |

The Board sets the amount in proportion to the business. For a small studio the real risks are a complaint and a damaged reputation, but the duties are the same.

## Findings

| # | Area | Finding | Status |
| --- | --- | --- | --- |
| 1 | Notice (s.5, Rule 3) | The privacy page wasn't itemised. It said data is "visible only to the studio team", which is untrue, since several outside services handle it. It gave no retention periods, no way to withdraw consent, no route to the Board and no contact. It didn't mention reviews, photos, invoices or technical logs. | **Fixed.** Rewritten notice in `supabase/tenants/madhushree.sql`, still marked for owner review. |
| 2 | Consent (s.6) | The consent box didn't link to the notice. | **Fixed.** The box links to the notice, and the help text explains how to withdraw. The review form links to it too. |
| 3 | Children (s.9) | The masterclass form had no age check. Students may be under 18. | **Fixed, partly.** Masterclass enquiries require an "18 or older, or parent or guardian" confirmation. This is a declaration, not *verifiable* parental consent. See owner actions. |
| 4 | Erasure (s.12) | "Delete personal data" left behind internal notes, booking locations and notes, status notes, refund reasons, review text, and the recipients and contents of sent emails. | **Fixed** in migration 0013. Issued invoices are kept, because tax law requires it. |
| 5 | Access (s.11) | The only export covered the whole client list. One client's data couldn't be produced. | **Fixed.** "Download their data" on the client page returns everything held about that client, and the download is logged. |
| 6 | Retention (s.8(7), Rule 8) | Nothing was ever deleted. | **Fixed.** A daily job runs at 03:17 IST. See the retention schedule. |
| 7 | Logs (Rule 8(3)) | Logs must be kept at least one year. They held IP addresses, browser details and full before-and-after copies of records, with no end date. | **Fixed.** Kept one year, then stripped. |
| 8 | Security (s.8(5), Rule 6) | Already strong: row-level security on every table, role-based staff access, a log staff can't edit, rate limits on public forms, HTTPS everywhere. | **Gap:** backups. See owner actions. |
| 9 | Breach (s.8(6), Rule 7) | No plan. | **Fixed.** Runbook below. |
| 10 | Grievance (s.8(10), Rule 14) | No named contact or response time. | **Fixed** in the notice: phone and WhatsApp, a 90-day limit, and the route to the Board. |
| 11 | Processors (s.8(2)) | Supabase, Vercel, Resend and Google Fonts handle data. | Disclosed in the notice. **Owner action:** accept each provider's data processing terms. |
| 12 | Portfolio photos | Instagram photos of clients were imported and marked "permission granted" in bulk. | **Owner action:** confirm each client agreed, or hide the photo. |
| 13 | Google reviews | Copied by hand from Google, with a link to each. A reviewer who posts publicly is largely outside the Act (s.3(c)(ii)). | Remove any review promptly if the reviewer asks. |
| 14 | Cookies | No analytics or ad cookies. The package builder and campaign tag use browser storage only. | Disclosed. Nothing else to do. |

## Data inventory

| Data | Where | Who can see it | Why |
| --- | --- | --- | --- |
| Name, phone, WhatsApp, email, contact preference, consent time | `customers` | Staff with client access | Reply and arrange bookings |
| Event dates, venue, area, people, looks, message, package | `enquiries` | Staff with enquiry access | Quote and check availability |
| Booking, location, notes, advance, refunds, status history | `bookings` and related tables | Staff with booking access. Artists see only their own bookings. | Deliver the service, keep accounts |
| Tasks and their notes, payment schedule with method and reference, supplies and costs, closing note | `tasks`, `booking_payments`, `booking_costs`, `bookings` | Staff with task, payment or procurement access. Artists see only their own tasks and the supplies for their bookings. | Plan and deliver the work, keep accounts |
| Name, address, GSTIN on invoices | `invoices` | Owner and manager | Tax law |
| Reviews, photos with consent | `reviews` | Public once approved | Marketing, with permission |
| Emails sent, with recipient and contents | `notifications` | Staff | Record of messages sent. The staff morning summary names bookings by reference only. |
| IP address, browser, record copies | `audit_log` | Owner | Security, Rule 8(3) |
| IP address, last 10 digits of phone | `rate_events` | Nobody through the app | Spam protection |
| Razorpay link, payment id, amount, method | `booking_payments`, `payment_events` | Payments (events: owner) | Recording online payments. Webhook events keep no client name, phone or email. |
| Calendar link hash, when it was last read | `calendar_feeds` | The person and the owner | Calendar subscriptions. The feed itself carries booking references, looks, area and artist names, never client details. |

## Processors

| Service | Role | Data | Location |
| --- | --- | --- | --- |
| Supabase | Database, sign-in, file storage | All of the above | Mumbai (ap-south-1) |
| Vercel | Website hosting | Visitor IP addresses in request logs | Global network |
| Resend | Email | Recipient name, email, message | May be outside India |
| Google Fonts | Fonts | Visitor IP address | Global network |
| Razorpay (if online payments are on) | Payment links and checkout | Client name, phone, email (if given), amount, booking reference; what the client enters at checkout | India |
| Google (sign-in) | Optional staff sign-in; never used for clients | Staff name, email, profile picture link | Outside India |
| WhatsApp (Meta) | Messages the client chooses to send | What the client sends | Outside India |

Transfers abroad are allowed unless the government restricts a country (s.16). None is restricted so far.

## Retention schedule

`public.apply_retention()` runs every day at 03:17 IST (pg_cron job `apply-retention`). It returns counts of what it did.

| Data | Kept for | Then |
| --- | --- | --- |
| Enquiry that never became a booking | 12 months after its last update | Message, venue, area, notes, package and campaign data cleared. Reference, dates and status kept for statistics. |
| Client with no enquiry activity for 12 months, and no booking or invoice in the last 8 years | — | Fully erased with `erase_customer_data` |
| Bookings and issued invoices | 8 years from the event or invoice date | Client erased as above. Issued invoices keep their copy of the billing details, which GST law requires. |
| Free-text notes on tasks, payments, supplies and the closing note | With the client | Cleared when the client is erased. Amounts, dates and statuses stay with the booking for the accounts. |
| Activity log | 1 year | Copies of records about people removed. IP address and browser removed from every row. |
| Rate-limit records | 1 year | Deleted |
| Sent-email records | 1 year | Recipient and contents cleared |

The 8 years cover the CGST Act's record period (s.36: 72 months from the due date of the annual return) with a margin. Ask your CA whether a shorter period is enough.

## Handling a request

**To see their data:**
1. Check the person is the client. Ask from the phone number on record, or check their booking reference.
2. On the client's admin page, choose **Download their data**.
3. Send the file to the client and keep a note of when.

**To correct their data:** edit the client's profile and save. The change is logged.

**To delete their data, or withdraw consent:**
1. Check identity as above.
2. Choose **Delete personal data**. Tell the client that issued invoices are kept by law.
3. Remove any of their photos from the portfolio and any Google review copy on the site.

**Deadline:** reply as soon as you can, and within 90 days at most (Rule 14).

**If the client is unhappy with the answer:** they can complain to the Data Protection Board of India.

## Breach runbook

A breach is any unauthorised access to, or disclosure, change or loss of, personal data. Examples: a staff login used by someone else, a lost phone signed in to admin, a leaked export file, or a provider reporting an incident.

1. **Contain (hour 0).**
   - Change the affected passwords.
   - In admin, remove or downgrade the affected staff account (Team & access).
   - In Supabase, sign out all sessions (Authentication → Users).
   - If any keys were exposed, rotate them: Supabase project API keys and the Resend key.
2. **Find out (hours 0 to 24).**
   - What data was involved, and whose.
   - When the breach happened, and how.
   - The activity log (Audit history in admin) shows staff actions with the time, IP address and browser.
3. **Tell affected clients without delay** (Rule 7(1)). Say:
   - what happened;
   - which of their data was involved;
   - the likely consequences for them;
   - what you have done;
   - what they can do to protect themselves;
   - who to contact.

   WhatsApp or email is fine.
4. **Tell the Data Protection Board without delay** (Rule 7(2)(a)). Then send a full report **within 72 hours** of learning of the breach (Rule 7(2)(b)). The report covers:
   - the facts, cause and extent;
   - the mitigation;
   - the findings about who was responsible;
   - the steps taken to stop it happening again;
   - the notices sent to clients.

   Use the Board's online portal.
5. **Record it.** Keep a note of the breach and every step, with the times.

## Owner actions

1. **Review the privacy notice.** In admin, go to Pages → Privacy policy. Check every statement is true. Then clear "needs review".
2. **Confirm portfolio consent.** For each Instagram-imported photo showing a client, confirm the client agreed to it being on the website, or hide the photo.
3. **Children:**
   - Decide whether the masterclass accepts students under 18.
   - If it does, get a parent's consent you can verify before enrolling, such as a WhatsApp message from the parent's own number plus an ID check, and keep a record.
   - If it doesn't, say "18 and over" on the Masterclass page.
4. **Accept processor terms.** Supabase, Vercel and Resend each publish a data processing addendum. Accept each one in its dashboard or legal pages, and keep a copy.
5. **Backups.** The Supabase project is on the free plan. Check what backups it gives you. If there's no way to restore lost data, consider the Pro plan (daily backups) or a regular export. Losing client data is itself a breach.
6. **Staff.**
   - Give each person their own account with the lowest role that works.
   - Remove accounts when people leave.
   - Don't share passwords.
7. **WhatsApp and phones.** Client data also lives in WhatsApp chats and phone contacts. Apply the same rules there: lock the phone, and delete old chats when the retention periods above end.
8. **Contact.** The notice names the studio's phone and WhatsApp as the contact for privacy questions. Make sure someone answers privacy requests there.
