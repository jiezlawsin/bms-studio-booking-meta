# Changelog

## [0.18.0] — 2026-12-07

Follow-ups: preferred shoot date + walk-in or reserve (design approved by jiez, 7 Dec 2026). Replaces rereading every "Follow up" tag each morning.

- **Preferred date** is now read as an exact day, a week ("next week"), a month ("sa December"; a month alone only after our date question) or **No date yet** ("no specific date", "wala pa po" after we ask "May preferred date na po ba kayo?"). The day is kept as `prefDate` + `prefDateKind` for filtering. Staff typing a date sets the day too. A vaguer answer never wipes a day still to come. "ngayon" alone no longer means today.
- **Visit** (new lead field): Walk-in / Reserve / Either / Not sure, from the customer's words ("walk in na lang po", "pa reserve po", "pwede walk in or reserve?", "kailangan pa po ba mag reserve?"). Staff messages never set it. Lead panel row: tap to lock, tap again for auto.
- **Follow-ups page** (`/follow-ups`, sidebar badge): count to follow up today, a 7-day strip with possible walk-ins per day, Later and No date yet tiles; lists Shoot date today, Follow-up due, Date passed not booked (2 days), Coming up; Mine and Walk-ins only filters. Followed up = any staff message that day (no tick). Rows open the chat.
- Date and visit chips on inbox and Leads board cards; inbox quick filter **Date today**; Leads "Follow-ups" button now opens the page.
- **Re-read lead details** (Integration health): refills the automatic lead fields of open chats from the last 30 days from stored messages, staff edits kept. Run once after the migration.
- Migration `20261211090000_follow_ups` (run as meta_app from Terminal).

## [0.17.0] — 2026-12-04

Weekly insights digest (design approved by jiez, 4 Dec 2026; page only, no email).

- **Weekly page** (`/weekly`, sidebar "Weekly" with a NEW badge until the latest week is opened): one week, Monday to Sunday Manila time, ‹ › to step through weeks, compare with last week or the 4-week average.
- **Takeaways**: up to 5, picked by fixed rules (`src/lib/weekly/takeaways.ts`, unit tested, no AI cost): best ad by cost per booking, the ad with leads but no booking, an ad whose cost per lead jumped 30%+, Facebook vs Instagram cost per lead and booking rate, first replies slowing (with the slowest 4-hour block), on time under 80%, booked chats with no booking linked, bookings up or down 20%+, repeat vs new booking rate. Each has a short action and links to the page to act on. No money in takeaways without the spend permission.
- **Numbers**: chats, ad chats, first reply, on time, booked (linked + not linked), revenue (linked only), cost per booking, ROAS; leads & replies by day; reply times by staff; bookings linked vs not, new vs repeat, repeat vs new chats that booked, bookings with no chat; Facebook vs Instagram (booked and revenue ≈); best and needs-a-look ads.
- **Saved weeks**: new table `weekly_digests` (numbers and ids only, ~2 KB a week). New `meta-weekly` cron, Mondays 8:05 AM Manila, re-saves the last 5 weeks; older weeks stay as saved, so they outlive 90-day chat retention.
- Migration `20261210090000_weekly_digest` (run as meta_app from Terminal).

## [0.16.1] — 2026-12-04

- **Fix:** the lead panel's stage dropdown (and lost-reason dropdown) showed as a black box with unreadable text in dark mode. They sit on the cream card, so they now use the card colours in both themes, and cards render native controls in light colours.
- Every native dropdown's option list now sets both background and text colour, so no theme/OS combo leaves dark text on a dark list.

## [0.16.0] — 2026-12-04

Link every booked chat to a booking (design approved by jiez, 4 Dec 2026): older chats marked booked in Business Suite come in, the match finder looks for their booking, and two "to match" lists catch the rest.

- **What Meta exposes** (checked 4 Dec 2026): Page labels are readable per person (`/{PSID}/custom_labels`, Page token) but Meta can't list "everyone with label X", so the import reads each chat's labels. The Business Suite lead stage "Converted" and the inbox Order status are not in any public API: add a Booked label to those chats in Business Suite before importing. Meta's chat history has no ad referral, so old chats count as booked but not per ad.
- **Import older chats** (Integration health): 7 / 30 / 60 / 90 days (was up to 30); reads every chat's labels in one Graph batch call per 25 threads; labels become tags ("Copy other labels as tags"), and ticked labels mean booked (Booked and Paid by default, jiez). Older than 30 days, only booked chats are imported. New `GET/PUT /api/meta/labels`. A Page admin must have accepted Meta's Page contact terms for labels to load.
- **Booked marks**: a booked label or staff setting the stage to Booked marks the chat booked (`bookedMark` label / staff). With no booking tied it is "booked, not linked": counted as booked, never given revenue. Removing a booking from a marked chat keeps it booked. "Not booked" clears the mark and stops a re-import from marking it again.
- **Chat-side match finder** (`src/lib/attribution/booked-match.ts`, unit tested): bookings made from 2 days before the chat to 30 days after, by email, phone, reference or name; one strong clue (typed/linked email or phone, typed reference) links automatically, otherwise up to 3 suggestions. Runs at import, in the hourly match-finder cron (≤25 chats) and on "Check now".
- **Booking matches** page: tabs To confirm · **Booked, no booking** · **Bookings, no chat** · Auto-linked, with counts and filters; Link, Find a booking / Find a chat search, Not booked, and "Not from a chat" (walk-in, website, referral, other; with Undo). New table `booking_no_chat`. Sidebar badge with the two counts.
- **Lead panel**: "No booking linked" box on booked chats with no booking (Link booking search, Not booked).
- **Ads page**: "Booked from chats" section: booked = linked + not linked, linked share, revenue from linked bookings only, bookings still missing a chat.
- **Retention**: booked and booking-tied chat rows are no longer purged (their messages still are, at 90 days), so conversions stay counted.
- Migration `20261209090000_booked_chats` (run as meta_app from Terminal).

## [0.15.0] — 2026-12-04

New vs repeat customers on chats, bookings, Ads and Analytics (design approved by jiez, 4 Dec 2026), and the booking link now opens the booking page.

- **Customer type per chat** (`src/lib/customers/customer-type.ts`, unit tested): **Repeat** = a confirmed, completed or no-show booking made before the current inquiry, matched by the linked email/phone, a booking tied to the chat, or an email/phone the customer typed. **New** = known customer with no earlier booking (a first booking from this chat is new). **Repeat?** = the exact two-word name matches a past booking; staff press "Same person" (links that booking's email/phone) or "Not them". Not known yet = no email or phone so far. Staff can mark new / repeat by hand or go back to auto.
- Refreshed by the existing 10-minute `meta-retry` cron (up to 100 chats a customer wrote in since the last check; existing chats backfill on their own) and right away after staff link a customer or tie/untie a booking. New endpoint `POST /api/inbox/conversations/[id]/customer-type`, audited as a `customer_type` event.
- **Inbox**: Repeat / Repeat? chip on list rows (replaces "Past booking"), "Repeat" quick filter, "Repeat" in the team bar (today's new chats who booked before).
- **Lead panel**: customer pill with a menu (Auto · Mark as new · Mark as repeat), past bookings (count, last, lifetime paid) or the name-match prompt.
- **Leads board**: Repeat chip; booked cards also show New.
- **Ads page**: "New vs repeat" section (repeat ad chats, new customers, cost per new customer, repeat revenue, share bars for ad chats / booked / revenue, two insights); campaign tree gets Repeat %, New cust. and Cost / new columns. Follows the All / FB / IG filter.
- **Analytics**: monthly "Ad chats by customer" stacked bars.
- **Booking link** now opens `https://www.aninagstudio.ph/book?c=CODE` (straight to the booking page, jiez). A base URL with its own path is kept. studio-booking already captures `?c=` on every public page, so no change there.
- Migration `20261208090000_customer_type` (run as meta_app from Terminal).

## [0.14.0] — 2026-12-04

Facebook vs Instagram: ad results per placement on the Ads and Analytics pages (design approved by jiez, 4 Dec 2026).

- **Ads sync** also pulls Meta's `publisher_platform` breakdown: per ad per day for the sync window, and per month for the monthly window (2 extra paged Graph calls per run). New tables `ad_insights_platform_daily` and `ad_spend_monthly_platform`.
- **Ads page**: All / FB / IG filter (tiles, campaign tree and funnel follow it); a "Facebook vs Instagram" section with share bars (spend, leads, booked ≈, revenue ≈) and a card per platform (ROAS ≈, CPL, cost per booking ≈, leads → booked ≈); an FB · IG spend-share column in the campaign tree; FB / IG lead-share chips on top creatives.
- Spend, impressions and leads per placement are Meta's numbers. Booked, revenue and ROAS per placement are **estimates**: each ad's bookings and paid revenue are split by its Facebook/Instagram share of Meta leads (spend share when it had no leads), marked "≈". Other = Messenger inbox, Audience Network, Threads.
- **Analytics**: "Spend by platform" monthly stacked bars for spend and Meta leads.
- The Sync button offers the last 90 days until the placement data has loaded, so one press fills the split.
- `InfoTip` moved to `src/components/InfoTip.tsx` (still re-exported from the lead panel).
- Migration `20261207090000_ads_platform_split` (run as meta_app from Terminal).

## [0.13.1] — 2026-12-03

Polish after jiez's review of 0.13.0: smaller type, lead panel rebuilt from the v4 mockup.

- **Type scale 2px smaller**: xs 10, sm 12, base 14, lg 16, xl 18. 18px only for page titles and "waiting for a reply"; headings 16px; chat bubbles and composer 14px; card preview 11.5px; reply placeholder 12px.
- Header assign/status pills use a centered label over an invisible select, so they are centered in Safari too.
- **Lead panel v4**: short reply-clock tags (Waiting / Due soon / Breach / Booked / Paused / Resolved), tags right under the name, compact field rows with an **A** (auto, jumps to the quote) or **✎** (edited, who/when on hover) marker, one "last msg / first contact" line, compact follow-up row, ⓘ tooltips instead of help text, booking link card with code + copy and a 4-step ladder, ad source as a fold. Team card removed from the lead panel.
- **Booking history** redesigned: rows with status chip, current booking highlighted, click to expand (paid, attribution, open in booking app), lifetime / paid / since totals. Customer and Activity are collapsible rows; Activity text 10–11px.
- **Bottom bar is now team stats** (first reply, avg reply, waiting, due soon, breach, on time 7d, leads, links sent, booked). No revenue or ad spend there, and the desk-stats endpoint no longer reads money (fewer queries per refresh).
- No migration.

## [0.13.0] — 2026-12-03

New look and lead CRM: the inbox becomes the main workspace with the lead, reply clock and booking proof beside each chat.

- **Redesign** (original, inspired by a warm-black / cream / amber dashboard style): Plus Jakarta Sans + JetBrains Mono, colour tokens for light and dark (the Auto / Light / Dark switch still works), cream "ticket" cards, pill tags, big numbers, small entrance and live animations (reduced-motion respected). Every page uses the shared tokens.
- **Inbox**: quick filters with counts (Needs reply, Overdue, Due soon, Mine, Unassigned, Hot, Link sent, Waiting on customer, Follow-ups due); cards show where the lead came from and the lead summary; the thread groups bubbles, shows Today / Yesterday separators, status and time under each group, and folds **earlier inquiries** (a gap of 14+ days) into "Previous inquiry · dates · Booked REF / No booking" blocks above the current one. A Today bar along the bottom: leads, from ads, links sent, booked, conversion, revenue, ad spend, cost per lead, on time (7d).
- **Lead panel** follows the selected chat: reply clock (waiting / due soon / breach, or **Paused · waiting on customer** once we replied), stage steps, intents, and editable **lead fields** (package, preferred date, people, budget, pet / special requests). Fields fill themselves from customer messages (English + Tagalog) and show an `auto` label with the quote they came from; clicking the quote jumps to that message. Staff can correct any field (shown as "edited · name", locked from auto-updates) and hand it back to auto.
- **Booking verification**: the booking link card shows a ladder: link sent → booking made → deposit / paid → confirmed, from the booking app's real status and received payments, so a sent link is never mistaken for a paid booking. A dropped booking shows in red.
- **Follow-ups**: set / change / clear per chat; automatic 24h follow-up after we answer a price question or send the link with no reply. Booked or Lost clears it and blocks new ones.
- **Leads** page: board New → Engaged → Asked price → Link sent → Booked (Went quiet and Lost on request); drag a card to change its stage (Booked moves only on a real booking tie).
- **Ads (Meta)**: campaign → ad set → ad tree with creative images, spend, leads, cost per lead, booked, conversion, revenue and ROAS; Top creatives gallery.
- **Analytics** page (new): chats → bookings stage funnel and the ads vs real bookings history (moved from the Ads page).
- **Images kept**: ad creatives and customer profile photos are copied (≤200 KB, compressed) to a private Supabase Storage bucket `meta-images` (created on first use), served through `/api/media/...` with short signed links. Customer photos follow the 90-day retention purge and are removed when a contact is deleted.
- Reply times page: waiting / breach / due soon / paused at the top, on-time bars per type and staff.
- Booking matches shows customer photos. Fix: the "ad spend per new customer" insight no longer shows ₱0 as "Good" when no spend is loaded.
- Migration `20261206090000_lead_fields_images` adds `conversations.leadFields` (JSON), `conversations.followUpAt` (+ index), `contacts.photoPath`, `ads.imagePath`. Run on dev as `meta_app` from Terminal before deploying.
- Usage: inbox list +9 batched counts per load; Today bar ~10 small reads every 2 min while the inbox is open; +1 read and ≤1 write per customer message for lead fields (package names cached 1h); storage ~5 MB for ad images and ~1 MB/day of customer photos (≤~90 MB at the 90-day cap). No new cron.

## [0.12.0] — 2026-12-03

Phase 6 step 3: lead stages and Hot/Warm/Cold.

- Every chat now has a **lead stage**: New → Engaged → Asked price → Booking link sent → Booked, plus Went quiet and Lost. It moves forward by itself: a price/availability question (English + Tagalog keywords) sets Asked price, a customer answer after a staff reply sets Engaged, a reply containing the chat's booking link sets Booking link sent, and a booking tie (link, match finder or staff) sets Booked. The hourly match-finder cron marks a chat Went quiet after 3 days with no answer to the last staff reply; a new customer message brings it back.
- Staff can set the stage by hand in the contact sidebar (Lost needs a reason: price, date full, no reply, other). A staff-set stage never changes by itself, except when a booking is tied; "Back to automatic" hands it back.
- **Hot / Warm / Cold** badge on each chat: Hot = asked price or got the link in the last 48h, or came from an ad in the last 24h; Warm = customer wrote in the last 7 days; Cold = everything else (Booked chats get none). New Stage and Priority filters in the inbox, including "To follow up (Hot + Warm)".
- Marketing page: new "Chats → bookings (lead stages)" funnel for all chats, chats from an ad and the rest, with went-quiet and lost (by reason) counts.
- Every stage change is in the chat's activity log.
- Migration `20261205090000_lead_stages` adds 6 columns to `conversations` and backfills existing chats (booked / link sent / engaged).
- Usage: no new cron; per message 1-2 tiny indexed writes; hourly job adds 2 reads per 500 active chats and writes only changed rows. Marketing page +2 queries.

## [0.11.0] — 2026-12-03

Phase 6 step 2: tie bookings to chats (booking link + match finder).

- **Booking link**: new "Booking link" button in the reply box inserts `www.aninagstudio.ph/?c=CODE` (one code per chat, made on first use, new `conversations.bookingRef`). Quick replies can use `{booking_link}`. Needs studio-booking 1.98.0, which saves the code on the booking.
- The meta-retry cron (every 10 min) ties bookings carrying a chat's code to that chat as verified (`method: booking_link`), with ad ids from the chat's referrals, and fills the contact's email/phone when empty.
- **Match finder** (new Booking matches page, hourly cron `meta-match-finder`, needs `inbox.view_all`): auto-ties a booking only when exactly one chat has the booking's email, phone or reference typed in it (or staff-linked); name and booking-form social-media-answer matches go to a confirm list (This chat / Not this one). "Check older bookings" scans from a month before the first chat. Every automatic tie has Undo; undone or rejected pairs are never re-added (`booking_attribution_dismissals`).
- Theme switch in the sidebar (System → Light → Dark), remembered per browser.
- Contact sidebar lists bookings tied to the chat even under another email; Ads page counts verified vs match-finder ties.
- Migration `20261204090000_booking_link`; `docs/sql/booking-chat-ref-view.sql` (owner, once per environment) adds `chatRef` to `meta.booking_bookings` and a `meta.booking_social_handles` view. Until it's run, booking-link tying quietly does nothing.
- Usage: ~1-1.5k small queries/day for the hourly scan plus one indexed query per 10-minute run.

## [0.10.1] — 2026-12-03

- Fix: Ads, Reply times and Settings pages couldn't scroll when taller than the screen (their scroll container had no height).

## [0.10.0] — 2026-12-03

Phase 6 step 1: ads vs real bookings (blended history).

- Ads sync also stores account-level spend per month (new `ad_spend_monthly` table, kept permanently, ~37 rows). Daily cron refreshes the current and previous month; the Sunday cron and every manual Sync refresh all 37 months Meta keeps. 1-2 extra Graph calls per run.
- Ads page: new "Ads vs real bookings" section (12/24/36 months). Shows monthly ad spend next to the booking app's confirmed/completed/no-show bookings, new vs repeat customers (first booking ever by email, else phone), and received payments minus refunds. Headline numbers: paid revenue per ₱1 of ads, ad spend per new customer (with a "best months" target from the account's own data), average booking value.
- Plain-language insight cards: revenue per peso, spend per new customer vs booking value, whether new customers follow spend (correlation, 6+ months), high- vs low-spend months (cost per extra customer), repeat share. Peso figures need `marketing.view_spend`.
- Migration `20261203210000_ad_spend_monthly`.

## [0.9.0] — 2026-12-03

Phase 5: ads → bookings attribution (internal bookings and payments stay the financial truth).

- Ad source is saved for every chat that starts from an ad (Messenger `referral` on the message, or a standalone referral event), in a new `referrals` table. Existing message referrals are carried over by the migration. The sidebar's Source section shows the ad and campaign names.
- "Found in the chat": emails and PH mobile numbers the customer typed are suggested for linking the customer (one click opens the booking search). Suggestions are never linked automatically.
- On each linked booking, staff can press "Booked from this chat's ad" or "Booked from this chat (manual)". If the chat came from an ad before the booking was made it is saved as **from ad, verified**; otherwise it is **manual** and needs a reason. Only bookings that match the linked customer's email or phone can be attributed. Each attribution or removal is written to the chat's activity.
- Ads page: new "Ads → bookings" table per campaign: ad chats, qualified (tag), bookings, booking rate, paid revenue (received payments minus refunds, from the booking app), cost per booking and ROAS. Peso columns need `marketing.view_spend`. Bookings nobody tied to a chat are counted as unattributed, never guessed.
- Migration `20261203190000_attribution` (`referrals`, `booking_attributions`).

## [0.8.0] — 2026-12-03

Phase 4: ads reports (read-only, Meta's own figures).

- New tables (meta schema): ad account, campaigns, ad sets, ads, daily ad-level insights (spend, impressions, reach, clicks, link clicks, "messaging conversations started", raw actions) and sync runs. Migration `20261203170000_ads_reports`.
- `meta-ads-sync` cron: daily at 04:00 Manila (last 3 days) and Sundays 04:30 (last 28 days). Upserts campaigns/ad sets/ads and replaces the whole insight window in one transaction, so Meta's late corrections overwrite old numbers. Stops if Meta's usage header passes 75%. Each run is logged.
- New "Ads (Meta)" page: spend, chats started from ads, cost per chat, link clicks, CTR, CPM, impressions; campaigns table and top 20 ads with thumbnails; 7/30/90 days. Owner can "Sync" (the first press backfills 90 days).
- New permission keys `marketing.view` (results) and `marketing.view_spend` (peso figures). The owner gets both.
- New env vars `META_AD_ACCOUNT_ID` and `META_ADS_TOKEN` (System User token with ads_read). Without them the sync is off and the page says so.

## [0.7.0] — 2026-12-03

Go-live prep.

- Import recent chats (Integration health): pulls Messenger threads active in the last 7, 14 or 30 days, with the latest 50 messages each, through the Conversations API. One page of 25 threads per request until done. Safe to re-run (messages are keyed by Meta's id). Imported messages carry `metadata.imported`, never create reply timers, and new threads are marked imported (open if the customer spoke last, otherwise resolved).
- New messages on an imported chat do start reply timers (the SLA engine no longer skips imported conversations; history is excluded because the import never creates timers).
- 90-day retention: a daily cron at 03:00 Manila deletes chats inactive for 90 days (with their notes, tags, events and SLA rows), messages and attachments older than 90 days, older audit events and SLA rows, and contacts left with no chat. Batched deletes, meta schema only.
- Migration `20261203150000_retention_index` (index on `messages.sentAt`).

## [0.6.0] — 2026-12-03

Phase 3: SLA monitoring (reply targets).

- A customer's message starts a reply timer; more messages before a reply join the same wait. The first human reply stops it: a reply from the inbox (when Meta accepts it) or from Business Suite. Meta's automatic replies, notes and failed sends don't count.
- First reply and later replies have their own targets (default 5 and 10 minutes, warning at 80%). Timers run only during chat hours (Manila time), set in Settings; 24/7 is an option. Placeholder hours: every day 09:00-21:00.
- Resolving a chat stops a running timer; the next message starts a new cycle with a first-reply target.
- Inbox: countdown chip on each waiting chat (grey, amber when close, red when overdue) and a "Waiting for reply / Overdue" filter. The filters now sit in a two-column grid.
- Alerts: a per-minute cron sends one "reply soon" and one "overdue" alert per wait over Realtime (ids only). Open inboxes show a toast, chime and desktop notification.
- New Reply times page: waiting now, median and average reply times, on-time %, missed targets, by staff (Business Suite listed separately). Today / 7 days / 30 days.
- History is locked: a database trigger blocks changes to a closed wait.
- Migration `20261203120000_sla_engine` (meta schema only).

## [0.5.1] — 2026-12-03

- Connect Facebook Page: when `me/accounts` comes back without the Page (common for Pages owned through a Business portfolio), ask Meta for the configured Page directly with the login token.
- When connecting still fails, Integration health shows the login type (Login for Business or classic scopes) and which permissions Facebook granted, declined or left out. Only permission names are shown.

## [0.5.0] — 2026-12-03

Meta App Review readiness (round 1: Messenger).

- **"Connect Facebook Page"** on Integration health (`inbox.manage_settings`). Facebook Login (for Business when `META_LOGIN_CONFIG_ID` is set; otherwise by scope) requests `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` and `pages_messaging`, finds the configured Page among the ones the owner manages, and subscribes it to the six messaging webhook fields. A state cookie guards the callback. The login and Page tokens are used only inside the callback request and are never stored or logged; the Page token used by the inbox stays in `META_SYSTEM_USER_TOKEN`.
- **Live Page status** on Integration health: the Page's name and whether the app is subscribed to every needed webhook field, read from Meta when the page opens (two small Graph calls; they also count as App Review test calls).
- New optional env var `META_LOGIN_CONFIG_ID`.

## [0.4.0] — 2026-12-03

Phase 2, part 2: quick replies, settings and customer bookings.

- **Quick replies.** Type `/` in the reply box (or press "Quick replies") to pick a saved reply; arrow keys choose, Enter or Tab inserts, Esc closes. `{first_name}` and `{name}` are filled with the customer's name, and the text can be edited before sending.
- **Settings page** (`/settings`, `inbox.manage_settings`): add, edit and delete quick replies; add, rename, recolour and delete tags. The built-in Qualified tag can only be recoloured.
- **Link a chat to a booking customer.** In the customer panel, staff (`inbox.reply`) search bookings by name, email, phone or reference and pick the person, or type the email/phone given in the chat. The panel then lists that customer's bookings (status, session date, paid vs total, link to the booking app). Phones match on the last 10 digits, so +63 and 09 formats are the same. Linking is logged in Activity (which fields changed, not the values). Booking data is only read, never changed.
- **"Booked" marker** in the conversation list for customers with at least one booking. The inbox search also matches a linked email or phone.
- **Migration** `20261203090000_quick_replies`: adds the `quick_replies` table.
- Usage: one small bookings query per list load (skipped when nothing on the page is linked) and a debounced search only while a staff member is linking. Quick replies load once per inbox visit.

## [0.3.0] — 2026-12-03

App Review prerequisites.

- Public **privacy policy** at `/privacy` and **data deletion instructions** at `/data-deletion`. Neither needs a login. They describe what the inbox actually stores and its 90-day retention. A contact email is optional (`PRIVACY_CONTACT_EMAIL`).
- **Meta data deletion callback** `POST /api/meta/data-deletion`. It verifies Meta's `signed_request` with the app secret, deletes a matching contact (cascading to the conversation, messages, notes and tags), and returns the status URL and confirmation code Meta requires.
- **"Delete customer data"** in the contact sidebar (`inbox.manage_settings`) handles requests made in chat or by email. Bookings are not touched.

## [0.2.0] — 2026-12-02

Phase 2, part 1: a working inbox for Messenger.

- **Reply from the inbox.** Text replies go through Meta's Send API with the right messaging type: a normal response within 24 hours of the customer's last message, a Human Agent reply from 24 hours to 7 days (Meta must approve that permission before it works for real customers), and blocked after 7 days. Each reply is saved before it's sent, so nothing is lost. Double-clicking Send doesn't send twice. Network errors and Meta outages retry automatically after 1 and 5 minutes; other errors show on the message with a Retry button.
- **Echo matching.** Meta echoes every reply we send. The echo is matched to the stored reply in either order, so each reply appears once and is credited to the staff member who sent it.
- **Assign and status.** Assign or unassign from the header (`inbox.assign`), or "Assign to me" (`inbox.reply`). An unassigned conversation is assigned to whoever replies first. Status can be open, pending or resolved. Every change is logged in the Activity panel.
- **Internal notes** (yellow, in the timeline). They're stored here only and never sent to Meta.
- **Tags.** There's a built-in **Qualified** tag. Tags can be toggled in the sidebar, appear as chips in the list and header, and can filter the list. New tags are added with `POST /api/inbox/tags` (`inbox.manage_settings`); a settings page comes later.
- **Migration** `20261202140000_phase2_replies_notes_tags`: adds send-queue fields on `messages` and the `conversation_notes`, `tags` and `conversation_tags` tables, and seeds the Qualified tag.
- The retry cron also retries queued replies. When idle, that's one extra indexed query per run.
- `META_GRAPH_BASE_URL` (local testing only) points Graph calls at a mock server.

## [0.1.2] — 2026-12-02

- Pin Vercel functions to Tokyo (`hnd1`), next to the Supabase database, to cut per-query latency.
- Fix: a customer photo whose Meta link had expired was replaced by editing the DOM directly, which could crash React on the next update. It now uses component state.
- Docs: HANDOFF.md records the dev deployment (inbox-dev.aninagstudio.ph, dev DB only), the Meta webhook status and the Vercel lessons.

## [0.1.1] — 2026-12-02

- Fix: the inbox crashed with "destroy is not a function" when a new message arrived in an open conversation (newer browsers return a Promise from `scrollIntoView`).
- Docs: `docs/HANDOFF.md` (decisions, status, routines, next steps) and `docs/architecture-and-plan.md` (approved plan), linked from README and CLAUDE.md.
- README: migration routine via `db execute --url "$DIRECT_URL"` after loading `.env.local`.
- Test fixture `scripts/fixtures/local-test-message.json` for the signed test webhook.

## [0.1.0] — 2026-12-02

Phase 1 foundation (receive-only inbox).

- Separate app on the shared Supabase database: `meta` schema, restricted `meta_app` role, read-only booking views (`docs/database-setup.sql`).
- Meta webhook endpoint: subscription handshake, `X-Hub-Signature-256` verification, every event saved before processing, duplicate deliveries ignored, processing after the 200 response.
- Messenger + Instagram event normaliser: text, photos, video, audio, files, stickers, story mentions, deleted/unsupported messages, echoes, reads, deliveries, postbacks, ad referrals.
- Replies typed in Business Suite / the Instagram app are captured as echoes and labelled; Meta automations can be excluded by app id.
- Retry job with backoff and a dead-letter list; Integration Health page with replay.
- Staff sign-in with existing studio-booking accounts and roles; `inbox.*` permissions.
- Read-only three-column inbox: conversation list with filters and search, message history, customer sidebar with ad source and linked bookings.
- Live updates via Supabase Realtime Broadcast (ids only) with a 2-minute fallback refresh; new-message chime and desktop notification from one tab per browser.
