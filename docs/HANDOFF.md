# Handoff: ANINAG Meta integration

Everything needed to continue this project from the repo alone (for example, in plain Claude Code).
Last updated: **7 Dec 2026**, at v0.18.0 (on `dev-v2`).

- Full plan and architecture: [architecture-and-plan.md](architecture-and-plan.md). It's a snapshot of
  the approved plan doc. Where the two differ, this file wins.
- One-time DB setup: [database-setup.sql](database-setup.sql)
- Repo rules for Claude: [../CLAUDE.md](../CLAUDE.md)

## 0. Branches during Meta App Review (read first)

On 4 Dec 2026 jiez put `develop` back to **v0.12.0** (the last version before the UI redesign) so
inbox-dev matches the screencast sent with App Review round 1 (submitted 3 Dec 2026 evening, right
after v0.11.0 merged). All later work (v0.13.0 redesign to v0.17.0 weekly digest) lives on
**`dev-v2`**, branched from develop at `382c800`.

- The dev database was **not** rolled back. It keeps every migration up to
  `20261210090000_weekly_digest`. v0.12.0 was tested against that schema (all new columns are
  nullable or defaulted, new tables have no foreign keys): login, every page, webhooks and crons work.
- New feature work: branch off `dev-v2`, PR into `dev-v2`. Only App Review-safe fixes go to `develop`.
- `dev-v2` already contains the restore commit in its history (merged with `-s ours`, so its files
  were not changed). After App Review passes, merge `dev-v2` into `develop` with a normal PR and the
  redesign comes back intact. If more fixes land on `develop` before then, merge `develop` into
  `dev-v2` normally first. Never merge without that `-s ours` step having been done for a restore
  commit, or the redesign is silently dropped.
- Merge the restore PR and the later dev-v2 → develop PR with **Create a merge commit**, never squash
  or rebase, or git loses the link between the branches.
- Vercel (bms-meta) skips preview builds for non-`develop` branches (Ignored Build Step), so `dev-v2`
  has no preview URL; test v2 work locally. Production and crons stay on `develop`.

## 1. What we're building

This is the Meta integration for **ANINAG STUDIO**'s internal booking system (`studio-booking`, which is
a separate repo). Priorities, in order:

1. **Unified inbox** for Facebook Messenger and Instagram DMs. Top priority.
2. **SLA monitoring**: response times per staff member, breaches and alerts. Top priority.
3. **Read-only ads analytics**, using Meta's own numbers and labelled as such.
4. **Attribution**: ad → conversation → booking → payment → revenue, giving our own ROAS.
   Internal bookings and payments are the financial source of truth, never Meta's figures.

## 2. Decisions (all by the owner, jiez, 2 Dec 2026)

| Topic | Decision |
| --- | --- |
| Infrastructure | **No AWS.** Use the existing Vercel + Supabase stack. |
| Deployment | **A separate app**: this repo plus its own Vercel project. It runs on the **same Supabase database** as studio-booking, so a bug here can't break booking. |
| Database isolation | All tables live in a `meta` Postgres schema. The app connects as the restricted `meta_app` role: full rights on `meta`, no access to `public`, booking data readable only through the `meta.booking_*` views. The pooler user is `meta_app.<project-ref>`. |
| Booking writes | Never from here. Anything that changes booking data goes through a booking-app API endpoint. Attribution is stored in `meta.*` tables keyed by booking id. |
| Booking-app touchpoints | Read-only and toggleable: a sound/toast/popup alert widget, an unread badge, dashboard/report cards and a "came from" chip. These are small PRs to studio-booking, and they listen to the same id-only Realtime broadcast. |
| Auth | **Separate sign-in now, single sign-on later.** Staff sign in here with their existing studio-booking email and password; access comes from booking-app roles. SSO via a shared cookie comes later as a small booking-app PR. |
| Media | Supabase Storage, **compressed images only**, kept **90 days**. Message text is also kept 90 days. SLA records, tags, booking links and attribution are kept permanently. |
| Realtime | Supabase Realtime Broadcast, carrying **ids and counts only, never PII** (it uses the public anon key). A 2-minute fallback refresh runs while the tab is visible. |
| Meta access | Single business: one Page, one Instagram account and one ad account, via a System User token. No multi-account OAuth. |
| Scheduling | Vercel Cron (Vercel is on Pro). |

## 3. Answers to the open questions

- **Volume:** about 100+ chats a day, from message-conversion ads. The plan was sized for about 1,000 a day.
- **Logins:** staff currently share one login. Each chat staff member must get a **personal** booking-app login before launch, so every reply is attributed to a person.
- **Where staff reply:** staff will move fully to this inbox. Business Suite echo handling exists for the transition only. AI-suggested replies come later (Phase 7).
- **Meta Business Verification:** not done yet. The Meta developer app was **created on 2 Dec 2026** and is in Development mode. Going live needs verification plus App Review.
- **SLA hours:** a **separate chat schedule**, not studio hours. It will be stored as a weekly schedule plus date overrides in this app's settings.
- **"Qualified" inquiry:** a staff tag only, with no auto-detection.
- **Plans:** Supabase is on **Free** (1 GB storage, 500 MB DB, 5 GB egress). Vercel is on **Pro**. Weigh DB, storage and egress for every per-request or scheduled feature.
- **YouCanBookMe:** fully retired. The booking app is the only booking source.
- **Retention:** 90 days.

## 4. Roadmap and status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Meta setup (owner): Business Verification, developer app, IG Professional and linked to the Page, personal staff logins | Developer app done. Verification, IG link check and staff logins are still to do |
| 1 | Foundation + receive-only inbox | **Done** (v0.1.0, PR #1 merged into `develop`). Tested end to end locally against the dev DB |
| 2 | Working inbox: replies (outbox + Send API), echo matching, assign/status, notes, tags, quick replies, media copy, booking draft from chat, go-live backfill | **Part 1 done (v0.2.0):** replies, echo matching, assign/status, notes, tags. **Part 2 so far (v0.4.0):** quick replies with `/`, Settings page (quick replies, tags), link a chat to a booking customer (search bookings or enter email/phone) with their bookings in the sidebar and a "Booked" marker in the list. **Go-live prep (v0.7.0, branch `feat/backfill-retention`, stacked on v0.6.0):** "Import recent chats" on Integration health and the daily 90-day retention purge. **Still to do:** booking draft from chat (needs a booking-app endpoint), Instagram replies. **On hold (jiez, 3 Dec):** media copy to storage; Meta's own photo links are enough for now |
| 3 | SLA engine: pure engine, locked SLA tables, chat-hours settings, countdown chips, sweep cron + alerts, SLA dashboard | **Built (v0.6.0, branch `feat/sla-engine`):** engine in `src/lib/sla/` (unit tested), `sla_obligations` (closed rows locked by a trigger; DELETE allowed for retention) and `sla_settings` (targets 5/10 min, warn 80%, **placeholder chat hours 09:00-21:00 daily** until jiez gives the real ones), countdown chip + "Waiting for reply / Overdue" filter, per-minute `meta-sla-sweep` cron (Realtime alert, ids only), Reply times page `/sla` (manage_settings). Resolving a chat closes the wait as "resolved" (not a reply). Migration `20261203120000_sla_engine` to apply on dev. **Not done:** owner email on breach, SLA adjustments UI, booking conversion beside speed (needs Phase 5) |
| 4 | Ads analytics: ads sync cron, backfill, marketing pages, `marketing.*` permissions | **Built (v0.8.0, branch `feat/ads-analytics`, stacked on v0.7.0):** ads tables, daily/weekly `meta-ads-sync` cron, 90-day manual backfill, "Ads (Meta)" page, `marketing.view`/`marketing.view_spend`. **Needs from jiez:** `META_AD_ACCOUNT_ID` and a System User token with ads_read as `META_ADS_TOKEN`. **Not done:** audience breakdowns (age/gender/placement), 12-month async backfill |
| 5 | Attribution: referrals, booking links with a conversation token, identity suggestions, manual attribution, ROAS report | **Built (v0.9.0, branch `feat/attribution`, stacked on v0.8.0):** `referrals` saved from webhooks, ad/campaign names in the sidebar, email/phone suggestions from chat text, staff attribution per booking (from ad = verified when the ad chat came before the booking; otherwise manual with a reason), "Ads → bookings" table with paid revenue, cost per booking and ROAS. Migration `20261203190000_attribution`. **Not done:** booking link with a conversation token (needs a studio-booking change), first vs last touch reporting choice (last touch is used) |
| 6 | Hardening and launch: load test, security review, SLA validation week, App Review | — |
| 7 | AI-suggested replies (staff always approve) | Later |
| 5b | Ads → bookings proof + marketing dashboard (jiez, 3 Dec 2026). Plan: https://claude.ai/artifact/5g8dB2FugrcGesFdvFAMTq | **Step 1 (v0.10.0):** monthly spend sync (37 months) + "Ads vs real bookings" section with insights. **Step 2 (v0.11.0, branch `feat/booking-link`, with studio-booking 1.98.0 `feature/chat-booking-link`):** per-chat booking link `aninagstudio.ph/book?c=<code>` (was `/?c=` until v0.15.0; both are captured by studio-booking's public layout) (auto-tied by meta-retry), match finder + Booking matches page (hourly cron; auto only on a typed/linked email, phone or reference in exactly one chat; names/social answer = confirm list; Undo never re-adds). Setup per env: studio-booking migration `20261203000000_booking_chat_ref`, then `docs/sql/booking-chat-ref-view.sql` as owner, then migration `20261204090000_booking_link`. **Step 3 (v0.12.0, branch `feat/lead-stages`, unmerged until App Review):** lead stages (auto forward-only + staff override with Lost reasons, "went quiet" after 3 days via the hourly match-finder cron), Hot/Warm/Cold badge + Stage/Priority filters, stage funnel on Marketing. Migration `20261205090000_lead_stages` (run as meta_app from Terminal). **Next:** staff suggestions, new vs repeat attribution window, dashboard, insight cards, in-app weekly digest, Conversions API for messaging. Targets come from the data (jiez has none). **Step 4 (v0.13.0, PR #20 merged into develop 2026-12-03; v0.13.1 polish on the same branch):** redesign (warm-black/cream/amber tokens, Plus Jakarta Sans + JetBrains Mono, light/dark kept), inbox quick filters + Today KPI bar + past-inquiry folding, lead panel with auto-filled **editable lead fields** (evidence quote → jumps to the message; staff edits lock the field), booking verification ladder (link → made → paid → confirmed), follow-ups (auto 24h, cleared on Booked/Lost), Leads board (drag between stages), Ads campaign → ad set → ad tree with images, new Analytics page, stored ad images + customer photos (private bucket `meta-images`). Migration `20261206090000_lead_fields_images` (run as meta_app from Terminal). Mockup: https://claude.ai/artifact/6B4y4dnqHXQacpU9Qxv8kp; lead panel v4: https://claude.ai/artifact/UfABMdyVWHmJ4s3JoTVfWf. UI rules (jiez): type scale xs 10 / sm 12 / base 14 / lg 16 / xl 18, 18px only for page titles and the waiting number, chat bubbles 14px; ⓘ tooltips instead of help text; design new components in the mockup first. **Step 5 (v0.14.0):** Facebook vs Instagram placement split: sync pulls the `publisher_platform` breakdown (ad/day + monthly, tables `ad_insights_platform_daily`, `ad_spend_monthly_platform`); Ads page All/FB/IG filter, share bars + per-platform cards, FB·IG column, creative chips; Analytics monthly stacked spend/leads. Booked/revenue/ROAS per platform are estimates split by each ad's lead share by placement (marked ≈). Migration `20261207090000_ads_platform_split` (run as meta_app from Terminal), then press Sync (90 days) once. Design: https://claude.ai/artifact/TD5TcavFZvENcDnCAn8AQU. **Step 6 (v0.15.0):** new vs repeat customers. Each chat gets `customerType` new / repeat / maybe / null (rules in `src/lib/customers/customer-type.ts`: repeat = a confirmed/completed/no-show booking before the current inquiry, by linked or typed email/phone; maybe = exact two-word name match, staff confirm "Same person" or "Not them"; staff can override). Refreshed by the 10-minute meta-retry cron (≤100 due chats per run, all chats backfill on their own), and at once after staff link a customer or tie/untie a booking. Inbox Repeat chip + quick filter + KPI, lead panel menu + past bookings, Leads board chip, Ads "New vs repeat" section + Repeat / New cust. / Cost per new columns, Analytics monthly ad chats by customer. Booking link now opens `/book?c=CODE`. Migration `20261208090000_customer_type` (run as meta_app from Terminal). Design: https://claude.ai/artifact/Cf9RD4VMs9UpVBWn4gKqsY. **Step 7 (v0.16.0): link every booked chat to a booking** (jiez: "the whole reason of this app"). Import older chats up to 90 days with their Business Suite labels (Booked + Paid mean booked by default, ticks on the import panel; older than 30 days only booked chats are kept); each booked chat goes through a chat-side match finder (`src/lib/attribution/booked-match.ts`, same scoring as the booking-side one; one strong clue = linked automatically, else suggestions); staff Booked stage = a "staff" mark. Booking matches gets two lists with counts: **Booked, no booking** and **Bookings, no chat** (confirmed/completed/no-show since the first chat; "Not from a chat" = walk-in / website / referral / other), plus a sidebar badge and a "No booking linked" box in the lead panel. Ads page "Booked from chats": booked = linked + not linked; revenue only from linked. Retention keeps booked and booking-tied chat rows (messages still go at 90 days). Migration `20261209090000_booked_chats` (run as meta_app from Terminal). Design: https://claude.ai/artifact/E8YkzD3g29uY8bxcW9u1nG. **Step 8 (v0.17.0): weekly insights digest** (6C). New **Weekly** page (`/weekly`, marketing.view; money only with view_spend) for one week Mon-Sun Manila: up to 5 rule-based takeaways (`src/lib/weekly/takeaways.ts`, no AI: best ad by cost per booking, ad with leads but no booking, cost-per-lead jump, FB vs IG, first-reply slowdown + slowest 4-hour block, on-time under 80%, booked chats not linked, booked up/down, repeat vs new), 8 tiles vs last week or the 4-week average, leads & replies by day, reply times by staff, bookings (linked vs not, revenue only from linked, new vs repeat), FB vs IG (≈), best / needs-a-look ads. Weeks are saved in `meta.weekly_digests` (numbers and ids only); saved weeks are re-saved by the Monday `meta-weekly` cron (8:05 AM Manila) for 5 weeks, then final, so they outlive 90-day chat retention. jiez chose page only, no email (4 Dec 2026). Sidebar NEW badge per browser (localStorage). Migration `20261210090000_weekly_digest` (run as meta_app from Terminal). Design: https://claude.ai/artifact/VAHr3iVV9GWxBGL357X6oL. **Step 9 (v0.18.0, on `dev-v2`): Follow-ups** (jiez, 5 Dec 2026: replaces rereading every "Follow up" tag daily). Rules (`src/lib/leads/fields.ts`, no AI) read the customer's **preferred shoot date** as a day, a week, a month (lead-in or right after our date question) or "No date yet" ("no specific date", "wala pa po" after we asked), and a new **Visit** field: Walk-in / Reserve / Either / Not sure. Customer messages only; staff text never sets them. Copied to `conversations.prefDate/prefDateKind/visitPlan` for filtering. New **Follow-ups** page (`/follow-ups`, sidebar badge): big count, 7-day strip with possible walk-ins, Shoot date today / Follow-up due / Date passed (2 days) / Coming up, Later and No date yet tiles, Mine + Walk-ins only. Followed up = any staff message that day (no tick). Date + visit chips on inbox and Leads cards, "Date today" inbox quick filter, Visit row in the lead panel (tap to lock, tap again for auto). "Re-read lead details" on Integration health refills open chats from the last 30 days (run once after the migration). Migration `20261211090000_follow_ups` (run as meta_app from Terminal). Design: https://claude.ai/artifact/S4VaEskXWNyqcpRSibz22X. **Next:** CAPI for messaging (send linked bookings within 7 days), `inbox_labels` webhook so labels added in Business Suite flow in without a re-import. |

Task-level detail for every phase is in [architecture-and-plan.md](architecture-and-plan.md#implementation-plan).

### Phase 1 contents (what exists in the code)

- Webhook `/api/webhooks/meta`:
  - Handles the subscription handshake and checks `X-Hub-Signature-256`.
  - Every event is saved first, with a unique `dedupKey` per Meta message (`mid`) so duplicate deliveries are ignored.
  - It returns 200, then processes the event via `waitUntil`.
- Normaliser (`src/lib/meta/normalize.ts`) for Messenger and Instagram:
  - Message types: text, media, stickers, story mentions, deleted and unsupported messages.
  - Other events: echoes, reads, deliveries, postbacks and ad referrals.
- Echoes are classified by `app_id`. `META_AUTOMATED_APP_IDS` marks Meta automations, which don't count as human replies.
- Retry cron `/api/cron/meta-retry` (every 10 min): backoff of 1/5/15/60 min, at most 5 attempts, then a dead letter. The Health page has a Replay button.
- Auth: NextAuth credentials checked against the booking views.
- Permissions: `inbox.view`, `inbox.view_all`, `inbox.reply`, `inbox.assign`, `inbox.manage_settings`. Any role with `settings.manage_integrations` gets all of them (owner bootstrap).
- UI: a read-only three-column inbox with filters, search, message history and a contact sidebar.
- Live updates: Realtime with a chime and desktop notification. Only one leader tab per browser (via Web Locks) plays the chime.
- Tests: Vitest unit tests for the normaliser, signature, sender classification, retry and graph-client.

## 5. Environments and setup done so far

**Decision (jiez, 2 Dec 2026): dev only until development is done.** Don't set up the prod Supabase
project or point anything at prod data yet.

| Item | Dev (current) | Prod |
| --- | --- | --- |
| Supabase project | The one in studio-booking's local `.env.local` (`ap-northeast-1`, Tokyo). Setup SQL and migration `20261202000000_init_meta_inbox` are applied | Not set up (on purpose) |
| Local app | `.env.local` copied from studio-booking, with the DB user switched to `meta_app`. End-to-end test passed | n/a |
| Vercel project | `bms-meta`. Production branch is `develop`, function region is Tokyo (`hnd1`, pinned in `vercel.json`), domain **https://inbox-dev.aninagstudio.ph**. It uses the same dev DB as local | Later: production branch `master`, its own domain and the prod DB |
| Meta app | Development mode, so only people with a role on the app reach the webhook. The Messenger webhook is verified at `https://inbox-dev.aninagstudio.ph/api/webhooks/meta`, the Page is subscribed, and a real message was received on 2 Dec 2026. The Page access token is used as `META_SYSTEM_USER_TOKEN` for now | Business Verification, a System User token and App Review are needed before customers' messages arrive |
| Instagram | **Parked** (jiez, 2 Dec 2026). With Instagram login, Meta sends no real DMs while the app is unpublished, not even from testers. The webhook settings can be saved now; it switches on when the app is published at go-live. That route may use a different account id, and replies would go through graph.instagram.com, so check both when it's switched on | — |

### Vercel / Meta lessons
- **Env var changes only apply after a redeploy.** Tick both Production and Preview.
- **Production auto-deploys only from the Production Branch.** Merges into another branch make preview deployments.
- **Deployment Protection (Vercel Authentication) blocks Meta's webhook verification.** Your browser passes because it's signed in to Vercel. Keep it off for this project; the app has its own login and the webhook checks Meta's signature.
- `/health` green checks only mean a value is present, not that it's correct.
- **Table ownership decides who can run later migrations.** Tables created by `meta_app` (the migration run from local) can be altered by `meta_app` later. Tables created in the SQL editor belong to `postgres`, so a later `ALTER TABLE` run as `meta_app` fails with "must be owner". Use one routine per database. On the dev DB, the first migration was run from local, so keep using local.
- **Keep the function region next to the database.** In the default US region, every query crosses the Pacific.

## 5b. Meta App Review plan (jiez, 3 Dec 2026)

1. **Now:** Business Verification (Business Manager → Security Center).
2. **Round 1, messaging** (once the inbox is tested a bit more): `pages_messaging`, `pages_manage_metadata`, the Human Agent feature, and Instagram messaging. Approval also unblocks Instagram, which delivers no real DMs while the app is unpublished.
3. **Round 2, ads** (after Phase 4): `ads_read`.

What Meta asks for, and what's ready (v0.3.0):

| Item | Where |
| --- | --- |
| Privacy policy URL | `https://inbox-dev.aninagstudio.ph/privacy`. Use the prod domain at go-live, and have the owner review the wording |
| Data deletion | Callback `https://<domain>/api/meta/data-deletion` (App settings → Basic → Data deletion request URL); instructions at `/data-deletion` |
| Contact email on those pages | Optional env `PRIVACY_CONTACT_EMAIL` |
| Screencast | Record in the inbox: a message arriving, a reply, and assign/notes/tags |


**Update (jiez, 3 Dec 2026): App Review is now the top priority** so the inbox can be used with real customers as soon as possible. The full guide (permissions to keep or remove, copy-paste answers, screencast script, API test calls, reviewer notes) is the Claude Doc "Meta App Review: ANINAG Inbox" (https://claude.ai/artifact/W44ZzsJM5EBKVv5mXSQo7z). Summary:
- Round 1: `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list` only. Remove `pages_utility_messaging`, `business_management`, `instagram_manage_events`, `instagram_manage_comments`, `instagram_content_publish`, `instagram_manage_insights`, `ads_management`, and leave the Instagram/ads ones for later rounds.
- Round 2: Instagram DMs (`instagram_basic`, `instagram_manage_messages`) + Human Agent (the form says it needs `instagram_business_manage_messages`).
- Round 3: `ads_read` after Phase 4.
- v0.5.0 adds the "Connect Facebook Page" button so the screencast shows the real permission dialog. Meta setup for it: add the **Facebook Login for Business** product, set Valid OAuth Redirect URI `https://<domain>/api/meta/connect/callback`, create a configuration (User access token, the 4 round-1 permissions) and put its id in `META_LOGIN_CONFIG_ID`. `NEXT_PUBLIC_APP_URL` must be the public domain.
### Merge rule (jiez, 3 Dec 2026)
(Superseded 3 Dec 2026: jiez merged #10-#13 and develop went to v0.9.0 via PR #15.) Don't merge feature PRs until Meta App Review is complete, so inbox-dev stays exactly as the reviewer sees it. New branches stack on the previous feature branch; merge them in order afterwards (PR #10 v0.6.0, then v0.7.0, ...), applying each migration on dev.

### Follow-ups usage estimate (v0.18.0)
- Follow-ups page: 6 small indexed queries per open (no polling; Refresh button). Sidebar badge: 1 count, browser-cached 60s.
- Webhook: one extra small read (our last message) only for customer messages that could mean "no date yet" or a month alone.
- Inbox quick filters: one more count in the existing batch.
- Re-read (one-time, staff-run): ~40 chats per request, up to 300 stored messages each, from 30 days of open chats.
- Storage: 3 small columns per chat. No cron, no Meta calls, no AI.

### Weekly digest usage estimate (v0.17.0)
- One week = ~11 small queries (reply-time rows for the week, ~3,000 at 100 chats/day; referrals; chat types; tied bookings + payments; booked-not-linked marks; booking coverage; a week of ad insight rows) + 1 upsert of ~2 KB.
- Weekly page: reads 5 saved rows (this week + 4 before) + 3 tiny lookups. A week is recomputed only when missing or older than 6 hours while under 35 days old, so a normal view is ~8 queries.
- New cron `meta-weekly`, Monday 00:05 UTC: 5 weeks = ~55 queries, once a week. Storage ~0.1 MB a year. No Meta calls, no AI, no email.

### Booked chats usage estimate (v0.16.0)
- Import (one-time, staff-run): per page of 25 threads, 1 Conversations call + **1 Graph batch call** for their labels + ~50 small writes per imported thread. 90 days at ~100 chats/day ≈ 9,000 threads ≈ 360 requests (~720 Graph calls), far inside Page limits. Past 30 days only booked chats are stored, so the DB grows by about 30 days of chat (~3,000 threads, ~30-50 MB) plus the booked ones, not 90 days of everything.
- Per booked chat (import, hourly cron, "Check now"): ~4 small queries + 1 filtered scan of the bookings view (≤50 rows back). Hourly cron: ≤25 due chats; due = never looked at, or marked in the last 45 days and last looked at over a day ago. Nothing due = 1 query.
- Booking matches: +6 queries per view. Sidebar badge: 2 count queries per page navigation (browser-cached 60 s). Ads page: +3 small queries + 1 scan of the bookings view. Retention: booked chat rows are kept (a few hundred bytes each); their messages still go at 90 days.
- No new cron. Meta: labels only during an import.

### New vs repeat usage estimate (v0.15.0)
- meta-retry (every 10 min, existing cron): +1 indexed query when nothing is due. When due (a customer wrote): per batch of ≤100 chats, 2 small reads in `meta`, 1 bookings-view read for tied bookings, 1 counted-bookings scan of the bookings view (a few thousand rows), 1 small update per chat. At ~100 chats/day that is a few batches an hour at peak. First runs backfill every existing chat, 100 per run.
- Storage: 5 small columns per chat, `customerPast` holds at most a few bookings (no email/phone).
- Ads page: +2 small reads (chat types, tied chats) + 1 grouped scan of the bookings view per view. Analytics: +1 grouped query over referrals. Inbox list/KPI: no extra queries (columns on the same rows). No new cron, no Meta calls.

### FB vs IG split usage estimate (v0.14.0)
- Ads sync: +2 paged Graph calls per run (ad/day by placement, month by placement), so daily runs go from ~6 to ~8 calls; far inside Meta's limits.
- Storage: ~3 placement rows per ad per day (~150 bytes each). At ~10 active ads that is ~11k rows (~2 MB) a year; monthly table ≤ 37×5 tiny rows. Not purged (no PII), like `ad_insights_daily`.
- Ads page: +1 indexed date-range query per view (placement rows); the split math runs in memory. Analytics: +1 tiny query (≤ 111 rows). No new cron.

### Redesign + lead fields usage estimate (v0.13.0)
- Inbox list: +9 counts batched in one transaction per load (quick-filter badges) + 1-2 small reads for sources. Today bar: ~10 small reads every 2 minutes while an inbox tab is visible.
- Per customer message: +1 read and at most 1 write for lead fields; package names come from one cached (1h) DISTINCT over the bookings view.
- Images: ad creatives copied by the ads sync (≤25 per run, ≤200 KB each, ~5 MB total); customer photos ~1 MB/day, capped around 90 MB by the 90-day purge. Served via signed URLs with a 50-minute private browser cache, so repeat views don't re-download.
- No new cron. Storage bucket `meta-images` is private and created on first upload with the service role key.

### Lead stages usage estimate (v0.12.0)
- Per customer message: 1 read + at most 1 update + 1 event row when the stage changes. Per staff reply with the booking link: same.
- Hourly (existing match-finder cron, no new cron): chats active in the last 30 days, 2 reads per 500 chats, writes only changed rows (~100 chats/day → a few hundred rows scanned, a few dozen writes).
- Marketing page: +2 queries per view. Storage: ~60 bytes per chat plus one small event row per stage change.

### Ads vs bookings history usage estimate (v0.10.0)
- Ads sync: +1 Graph call on daily runs, +1-2 on Sunday/manual runs. Storage: ~37 tiny rows.
- Ads page: +4 queries per view (monthly spend, one grouped scan of the bookings view, one grouped payments query, first-spend month). The bookings scan covers all non-archived bookings once (a few thousand rows), fine for a page staff open a few times a day.

### Attribution usage estimate (v0.9.0)
- Per ad message: 1 extra small insert. Per attribution click: ~3 queries. Nothing scheduled.
- Ads page: +4 queries per view (referral counts, attributions, payments for attributed bookings, bookings created in the range). Storage: a few hundred bytes per ad chat and per attribution.

### Ads usage estimate (v0.8.0)
- 2 cron invocations a day plus 1 on Sundays, about 5-10 Graph calls each (paged), far below Meta's limits.
- ~50 ads × 90 days ≈ 4,500 insight rows (~1.5 MB). The page reads only these tables: one indexed date-range query plus three tiny lookups per view.

### Import + retention usage estimate (v0.7.0)
- Import: one-time, ~1 Graph call and ~50 small writes per thread; a few hundred threads stay far inside limits.
- Retention cron: 1 invocation a day, five batched DELETEs that remove nothing on most days. Keeps the DB at roughly 90 days of chat (estimate in architecture-and-plan.md).

### SLA usage estimate (v0.6.0)
- Per customer message: +2 small queries (open obligation lookup, settings) and 2 writes when a wait opens. Per reply: +3 queries/writes. At ~100 chats/day that is well under 1,000 extra queries a day.
- `meta-sla-sweep` runs every minute: 1,440 Vercel invocations/day (Pro allows it), each two indexed queries on `sla_obligations` that return nothing when idle. Countdowns run in the browser, no polling.
- Storage: one ~200-byte row per wait, ~300 a day, ~2 MB for 90 days.

## 6. Routines

**Local dev**
```bash
npm install
npx prisma generate
npm run dev                                   # http://localhost:3100
npm test
```

**Send a signed fake webhook.** The app ignores a `mid` it has already seen, so change it for each send:
```bash
set -a; source .env.local; set +a
sed "s/m_local_test_1/m_local_$(date +%s)/" scripts/fixtures/local-test-message.json > /tmp/msg.json
node scripts/send-test-webhook.mjs /tmp/msg.json
```
The fixture's page id is `local-test-page`, which must match `META_PAGE_ID` in `.env.local`.

**Migrations** (hand-written SQL, never `prisma migrate dev` or `db push`):
```bash
npm run db:sql                                # draft SQL from schema.prisma, then hand-edit
# new file: prisma/migrations/<timestamp>_<name>/migration.sql, first line: SET search_path TO meta;
set -a; source .env.local; set +a             # the Prisma CLI only reads .env, not .env.local
npx prisma db execute --url "$DIRECT_URL" --file prisma/migrations/<name>/migration.sql
npx prisma migrate resolve --applied <name>
```
Apply on dev first, then prod. Alternatively, paste the SQL into the Supabase SQL editor (as `postgres`)
and run only `migrate resolve` locally.

**Git:** feature branches off `develop`. `master` and `develop` are protected by `.githooks`
(`git config core.hooksPath .githooks`). Every commit bumps `package.json` (patch for fixes, minor for
features) and adds a `CHANGELOG.md` entry. Ask the owner before committing and pushing.

## 7. Next steps

1. ~~Deploy to Vercel~~ (done for dev, see section 5). For prod later: create a new project from this repo and add every variable in `.env.example` with
   production values:
   - Use the `meta_app` URLs for the prod project.
   - Generate a new `NEXTAUTH_SECRET` and `CRON_SECRET`.
   - Use the real `META_APP_SECRET` from the Meta app's Basic settings.
   - Set a random `META_WEBHOOK_VERIFY_TOKEN`.
   - Set the real `META_PAGE_ID` and `META_IG_ACCOUNT_ID`.
   - Set the System User token, `NEXTAUTH_URL` and `NEXT_PUBLIC_APP_URL`, using the Vercel domain or a subdomain such as `inbox.<domain>`.

   Run the setup SQL and the migration on prod before the first real webhook.
2. **Meta webhook:** done for Messenger on dev. Next is **Instagram**: add the "Manage messaging & content on Instagram" use case, link the IG professional account, subscribe its messaging fields, allow message access in the IG app, and set `META_IG_ACCOUNT_ID`. For reference, the Messenger steps were: in the Meta app, under Webhooks, set the callback to `https://<domain>/api/webhooks/meta` with the
   verify token. Subscribe the Page to `messages`, `message_echoes`, `message_reads`,
   `message_deliveries`, `messaging_postbacks` and `messaging_referrals`, and subscribe the Instagram account to its messaging fields.
   In Development mode, only app-role users' messages arrive.
3. **Booking-app PR** (studio-booking): add the `inbox.*` keys to its `permissions.ts` so they show on
   the Roles page. Create personal staff logins.
4. **Phase 2, part 2 (rest):** "Create booking draft" from a chat (needs a small secret-protected endpoint in studio-booking). The go-live import shipped in v0.7.0. Quick replies, the Settings page and customer linking shipped in v0.4.0 (migration `20261203090000_quick_replies`). Media copy is on hold by jiez's choice.
5. Later: booking-app touchpoints (alert widget, badge, cards) and the SSO PR.

## 8. Gotchas learned

- **Duplicate `mid` is silently ignored.** This is by design, because Meta redelivers. A resent test needs a new id.
- **The Prisma CLI reads `.env`, not `.env.local`.** Source it first (see above).
- **Supabase pooler usernames are `<role>.<project-ref>`**, so the app uses `meta_app.<project-ref>`. Use port 6543 with
  `pgbouncer=true` for the app and port 5432 for `DIRECT_URL`.
- **Never return a value from a `useEffect` arrow without braces.** Newer browsers return a Promise from
  `scrollIntoView`, and React then calls it as a cleanup ("destroy is not a function"). This was fixed in v0.1.1.
- **npm install** needs `legacy-peer-deps` (already set in `.npmrc`).
- **Views are owned by `postgres`**, so `meta_app` can read booking data through them despite RLS on `public`.
