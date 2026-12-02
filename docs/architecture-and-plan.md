# ANINAG Meta Integration — Architecture & Plan

> Snapshot of the approved plan (Claude Doc, 2 Dec 2026), exported so work can continue from this
> repo alone. Some early sections were written before the "separate app" decision and still say
> "inside the existing app" or mention Vercel Hobby. **Where anything here conflicts with
> [HANDOFF.md](HANDOFF.md), HANDOFF.md wins.** Actual facts: separate app (this repo) on the same
> Supabase DB, `meta` schema, `meta_app` role; Vercel **Pro**; Supabase **Free**.

Dec 2, 2026 · @jiez

## Summary

Build the Meta integration inside the existing Next.js app, on the Vercel + Supabase Postgres + Upstash stack it already runs on, with no AWS. The spec's AWS stack (Lambda, SQS, DynamoDB, EventBridge, Secrets Manager, S3, CloudWatch) doesn't match the repo: studio-booking has no AWS resources at all, and every AWS piece has a working equivalent already in use. Adding AWS would mean a second cloud account, a second deploy pipeline and a second set of secrets for a studio-sized workload.

Order of work: inbox ingest → reply and assign → SLA engine → ads sync → attribution. Meta's Business Verification and App Review run in parallel from day one, because they gate going live with real customers.

Decisions needed from you before coding starts:

1. **Dropping AWS**: approved by jiez on 2 Dec 2026. Pending: build it as a separate app on the same database (see "Deployment: a separate app").
2. **Media storage**: keep customer photos and videos in Supabase Storage with a retention limit, or text-only history plus links that expire (section 7).
3. **Realtime**: use Supabase Realtime Broadcast (currently unused, free) for live inbox updates instead of polling (section 4).
4. **Single-business setup**: connect the one Page, one Instagram account and one ad account with a Meta System User token, and skip the multi-account OAuth "Connect" flow for now (section 6).
5. **Answers to the open questions** in section 9, especially message volume and whether staff keep replying from Business Suite.

## What exists today

studio-booking (v1.97.0) is one Next.js 14 App Router app on Vercel Hobby, with Prisma on Supabase Postgres. It already has most of the plumbing the integration needs.

| Area | What's there | Reuse for Meta |
| --- | --- | --- |
| Framework | Next.js 14.2 App Router, TypeScript, React 18, Tailwind + shadcn/ui, TanStack Query/Table, Recharts, zod | Inbox, SLA and marketing pages as new `/admin/*` routes; API as `/api/admin/meta/*` route handlers |
| Database | Prisma 5 → Supabase Postgres via pooler (\~105 migrations, many hand-written and applied with `db execute` + `migrate resolve`). RLS enabled on public tables | New tables in the same schema. No DynamoDB |
| Auth & roles | NextAuth v4 credentials, `User` → `Role` → `RolePermission` string keys (`src/lib/permissions.ts`), `requirePermission()` guard | Add `inbox.*`, `sla.*`, `marketing.*` permission keys; assign conversations to `User` |
| Staff | `User` (login) linked 1:1 to `StaffMember` (payroll, schedules, attendance) | Staff performance joins `User` to shifts, so SLA can be judged against who was on duty |
| Customers | No customer table. Clients page groups bookings by `clientEmail` | New `MetaContact` per platform identity; link to bookings by verified email/phone, never by guess |
| Bookings & money | `Booking`, `PaymentRecord` (`isReceived`, `isRefund`), `amountPaid` kept in sync. `Booking.referralSource` is free text | Financial source of truth for attribution and ROAS |
| Booking drafts | Staff prepare a booking, client reviews and pays via a link (1.96.0) | Best attribution hook: "Create booking draft" from a conversation links the booking to that chat automatically |
| Meta today | `src/lib/meta-capi.ts`: Pixel + Conversions API `Purchase` events, deduped by `referenceCode` | Keep as-is; reuse the hashing helpers. CAPI is "Meta-reported", separate from internal revenue |
| Scheduling | 1 Vercel cron/day (`sync-calendar`); everything else via cron-job.org hitting `/api/cron/*` with `CRON_SECRET` | SLA sweep, ads sync and retries become new `/api/cron/meta-*` jobs |
| Background work | `@vercel/functions` installed (`waitUntil`); no queue | Postgres tables as the queue/outbox; `waitUntil` processes right after the webhook returns 200 |
| Cache & rate limits | Upstash Redis (`getSetting` cache, per-IP limiters with own prefixes) | Optional webhook dedup fast-path; a new limiter prefix for the webhook route |
| Files | Supabase Storage: `images` (public), `proofs` and `photo-deliveries` (private, signed URLs) | New private `meta-media` bucket if you approve storing media |
| Logging & audit | `logError/logWarn` → `SystemLog`; per-domain history tables (`BookingEditLog`, `UserAuditLog`, `SocialMediaTaskHistory`) | `SystemLog` for integration errors; new append-only `ConversationEvent` for the staff audit trail |
| Alerts | New-booking alert: one leader tab per browser, Web Audio tones, desktop notifications; `sendOwnerNotification` email via Resend | Same pattern for new messages and SLA warnings; email the owner on breaches |
| Hours | Availability settings + `special-hours.ts` (date-range operating hours), Manila timezone helpers | Business-hours SLA calendar reads the same operating hours |
| Tests | Vitest unit tests for pure logic, Playwright e2e per feature | SLA math as pure, heavily unit-tested functions; e2e for inbox flows with a stubbed Meta API |

Not found in the repo: any AWS resource, WebSocket or realtime layer, a job queue, or YouCanBookMe. YCBM shows up only as an expense line, so the app's own booking flow seems to have replaced it (please confirm).

## AWS proposal vs what already exists

Recommendation: no AWS. Each proposed AWS service maps to something already running, and the remaining gaps (a queue, retries, a dead-letter store) are a few Postgres tables.

| Proposed | Replace with | Why |
| --- | --- | --- |
| API Gateway + Lambda (webhooks) | Next.js route `/api/webhooks/meta` on Vercel | Same runtime as the rest of the app; Meta only needs a fast 200 |
| SQS queues + DLQ | `meta_webhook_events` and `meta_outbound_messages` tables with `status`, `attempts`, `nextAttemptAt`; `failed` rows are the dead-letter queue | Volume is hundreds of events a day, not thousands a second. Rows are visible and replayable from an admin page |
| DynamoDB | Existing Supabase Postgres via Prisma | Inbox, SLA and attribution are relational and need joins to `Booking`, `PaymentRecord`, `User` |
| EventBridge | cron-job.org → `/api/cron/meta-*` (existing pattern) | Hobby allows 1 Vercel cron/day; cron-job.org is already the scheduler for 9 jobs |
| S3 | Supabase Storage, private `meta-media` bucket | Same signed-URL helpers as `proofs` |
| Secrets Manager | Vercel environment variables (app secret, System User token, verify token) | Matches every other secret in the app. One business, one token |
| CloudWatch | `SystemLog` + an Integration Health card | Errors already land in System Logs; add sync and webhook health |
| WebSocket layer | Supabase Realtime Broadcast | Free tier, unused today, no server to run |

What AWS would have given that this doesn't: very high webhook throughput and managed retries. Neither matters at studio volume, and Meta itself retries failed webhook deliveries.

Update 2 Dec 2026: Vercel is on Pro (the repo notes still say Hobby), so CPU budget and the one-cron-a-day limit no longer constrain this work.

## Deployment: a separate app

Approved by jiez on 2 Dec 2026: the integration ships as its own app, so a bug or bad deploy there can't break booking. It still shares the same Supabase database and staff accounts.

| Concern | How it's handled |
| --- | --- |
| Code and deploys | New repo `bms-studio-booking-meta`, same stack and conventions (Next.js 14, Prisma, shadcn, Vitest, Playwright), own Vercel project on a subdomain such as `inbox.<domain>` |
| Database | Same Supabase Postgres, but every new table lives in a `meta` Postgres schema. The booking app's Prisma manages only `public`, so neither app's migrations can see or drop the other's tables |
| Blast radius | A dedicated Postgres login for the new app: full rights on `meta`, `SELECT` only on the booking tables it needs (`bookings`, `payment_records`, `users`, `roles`, `role_permissions`, `staff_members`, `settings`). It can't change a booking or payment even with a bug |
| Login | Its own login page checking the existing `users` password hashes and role permissions, so staff use the same accounts and the booking app needs no change. A shared single sign-on can come later |
| Booking-side writes | None directly. Creating a booking draft from a chat calls a small, secret-protected endpoint added to the booking app (Phase 2). Attribution is stored in `meta.booking_attribution` keyed by booking id, not as a new column on `bookings` |
| Connections | Small Prisma pool (`connection_limit=3`) so it can't starve booking of pooler connections |
| Usage | On Hobby, Vercel limits are per account, so both projects share the 4 CPU-hour budget; the estimate below is unchanged. cron-job.org jobs point at the new domain |
| Secrets | Meta tokens live only in the new project's env vars; the booking app never sees them |

Trade-off: a second repo, Vercel project and set of env vars to maintain, and shared types (e.g. booking status) are copied rather than imported.

### Touchpoints inside the booking app

The booking app can still show inbox alerts and reports, as long as it only reads from the Meta side and anything that fails just hides itself.

| Touchpoint | How it works | Cost |
| --- | --- | --- |
| Sound, toast and desktop alert for new messages and SLA warnings | A small widget in the admin layout listens to the same Realtime Broadcast channel. Events carry only type, platform, conversation id and counts, never names or text. Plays the existing tone engine (leader tab only) and links to the conversation in the inbox app | No Vercel or DB calls; browser websocket only |
| Inbox badge in the sidebar (unanswered / overdue) | Counts arrive in the same broadcast events; refreshed once on page load from a read-only summary | 1 small query per admin page load |
| Dashboard cards (SLA today, inquiries, ad spend, cost per booking) | Its own route reads precomputed `meta.daily_summary` rows, kept out of the heavy `/api/admin/dashboard` call (same approach as the Supabase usage card) | 1 indexed query per dashboard load |
| "Came from" chip on a booking | Booking page reads `meta.booking_attribution` for that booking | 1 query per booking view |
| Full reports | Linked to the Marketing and SLA pages in the inbox app | None |

Safety rules: the booking app never writes to `meta`; each touchpoint is behind a Settings toggle and wrapped so a missing table or error hides the card instead of breaking the page. These go in as one small booking-app PR at the end of Phase 1 (alerts) and Phase 4 (cards).

## Architecture

Every Meta event is saved first, answered with a 200, then processed after the response; nothing in the browser ever calls Meta.

```
 Facebook Page / Instagram account
        │  webhook POST (X-Hub-Signature-256)
        ▼
 bms-studio-booking-meta (Vercel)
   /api/webhooks/meta ── verify ─▶ INSERT meta.webhook_events (unique dedup key) ─▶ 200
        │ waitUntil(processEvent)
        ▼
   normalise ─▶ upsert contact / conversation / message (meta schema)
        │                         │
        │                         └─▶ Supabase Realtime Broadcast {conversationId} (ids only)
        │                                   │                       │
        │                                   ▼                       ▼
        │                         inbox UI refetches        booking app alert widget (later)
        ▼
   failures ─▶ /api/cron/meta-retry (Vercel Cron, 10 min) ─▶ dead letter ─▶ Health page Replay

 Booking data (public schema) ──read-only views meta.booking_*──▶ login, roles, linked bookings
 Outbound (Phase 2): staff reply ─▶ outbox row ─▶ Meta Send API
```

Events enter through one route, land in Postgres first, and reach open inboxes as id-only broadcasts; replies and scheduled jobs go back out to Meta.

### Modules

The spec's modules become folders under `src/lib/meta/`, each with pure logic separated from I/O (the repo's testing convention):

| Module | Responsibility |
| --- | --- |
| `graph-client` | Typed Graph API wrapper: pinned API version, timeouts, retry with backoff, reads `X-Business-Use-Case-Usage` throttle headers |
| `webhooks` | Signature check (`X-Hub-Signature-256`, HMAC with the app secret), parse, idempotent insert into `meta_webhook_events` |
| `messaging` | Normalise Messenger and Instagram events into one `Message` shape; send replies; outbox worker |
| `media` | Copy attachments from Meta's short-lived URLs into the private bucket (if approved) |
| `conversations` | Assign, status, tags, notes, unread, audit events |
| `sla` | Pure engine: obligations, business-hours clock, breach detection. No I/O |
| `ads-sync` | Campaign / ad set / ad metadata and daily insights into snapshot tables |
| `attribution` | Referral capture, booking links, identity suggestions, manual attribution |

### Inbound message flow

1. Meta POSTs to `/api/webhooks/meta`. The route checks the signature and inserts each entry into `meta_webhook_events`, unique on Meta's message id (`mid`) so retries are ignored.
2. It returns 200 at once and calls `waitUntil(processEvent(id))`.
3. Processing upserts the contact and conversation, writes the message, opens or extends the SLA obligation, records any ad referral, and reopens a resolved conversation.
4. It sends a Realtime Broadcast `{conversationId}` so open inboxes refetch that one conversation.
5. If processing throws, the row stays `pending` with `nextAttemptAt` set. The `meta-retry` cron picks it up; after 5 attempts it becomes `failed` and shows on the Integration Health page with a Replay button.

### Outbound reply flow (transactional outbox)

1. Staff press Send. One DB transaction writes the `Message` (status `queued`) and its `meta_outbound_messages` row.
2. The same request then calls the Send API. On success it stores Meta's `message_id` and marks the message `sent`; on failure it records the error and schedules a retry.
3. The SLA clock stops only when Meta confirms delivery, using the send time, so a failed send never counts as a response.
4. Meta also sends an echo of our own message. It matches the stored `message_id`, so it isn't saved twice.

### Replies sent from Business Suite

If staff keep replying in Business Suite or the Instagram app, those replies arrive as `message_echoes`. They count as human responses for SLA, attributed to "Business Suite (unknown staff)". Echoes from Meta's automated tools (instant replies, away messages) are tagged automated and don't stop the SLA clock. During rollout this lets SLA work before everyone has moved to the new inbox.

### Realtime

Supabase Realtime Broadcast carries only ids (`conversation updated`), never message text or names, because the browser connects with the public anon key. The inbox then fetches the content through the permission-checked API. If the socket drops, the inbox falls back to a visibility-aware poll every 2 minutes. The leader-tab pattern from the new-booking alert plays the sound and desktop notification once per browser.

### SLA engine

- An obligation opens on the first customer message after the last staff reply. Further customer messages join it until a staff reply closes it (spec rule 4).
- First response = first obligation in a conversation cycle; subsequent responses = later ones. A resolved conversation that gets a new customer message starts a new cycle and is counted as reopened.
- Each obligation stores both wall-clock and business-hours durations. Business hours come from the existing operating hours and special hours.
- Notes, automated echoes and failed sends never close an obligation.
- Obligations are written to `sla_obligations`. Closed rows are locked by a Postgres trigger that blocks UPDATE and DELETE. Corrections go in as new adjustment rows with a reason and the user who made them.
- The inbox shows each conversation's countdown in the browser from timestamps it already has, so no polling is needed for that. The `meta-sla-sweep` cron only sends the "approaching" and "breached" notifications.

### Security

- Webhook: HMAC signature required, verify token for the GET handshake, its own rate-limit prefix, raw payload kept 30 days for replay.
- Tokens: System User token and app secret in Vercel env vars, never in the database or the client bundle.
- Access: new permission keys checked with `requirePermission()` on every route. Staff without `inbox.view_all` see only conversations assigned to them or unassigned.
- Media: private bucket, signed URLs that expire after 1 hour, served through the existing proof-style redirect route.
- Privacy (Data Privacy Act): add Messenger and Instagram to the privacy page, a retention setting for messages and media, and a "delete customer data" action that also covers Meta's data-deletion callback.

## Database schema

About 20 new Prisma models in the existing schema, all additive, with hand-written migrations following the repo's `db execute` + `migrate resolve` routine. `All new tables go in the separate meta schema; no booking table changes.`

### Messaging

| Model | Key fields | Main access pattern (index) |
| --- | --- | --- |
| `MetaContact` | `platform` (messenger / instagram), `psid` or `igsid`, name, profile pic URL, `customerEmail?`, `customerPhone?` (set only by staff) | Unique `(platform, platformUserId)`. FB and IG identities are never merged automatically |
| `Conversation` | `contactId`, `platform`, `status` (open / pending / resolved), `assignedUserId?`, `lastCustomerMessageAt`, `lastStaffReplyAt`, `unreadCount`, `openObligationDueAt?`, `firstReferralId?`, `lastReferralId?` | Inbox list: `(status, lastMessageAt desc)`, `(assignedUserId, status)`, `(openObligationDueAt)` for the SLA sweep |
| `Message` | `conversationId`, `mid` (unique), `direction`, `sender` (customer / staff / business\_suite / automated), `sentByUserId?`, `text`, `sentAt`, `deliveryStatus`, `error?` | `(conversationId, sentAt)` for history |
| `MessageAttachment` | `messageId`, `type`, `metaUrl`, `storagePath?`, `size`, `expiresAt?` | By message |
| `ConversationNote` | `conversationId`, `authorUserId`, `body` | By conversation; never sent to Meta |
| `ConversationTag` + `ConversationTagLink` | name, colour (managed list, like Social Media labels) | By tag for reports |
| `ConversationEvent` | `conversationId`, `type` (assigned, status\_changed, tagged, note\_added, attributed…), `actorUserId`, `before`, `after` | Append-only audit trail |
| `QuickReply` | title, body, shortcut, `isActive` | Small list, cached |
| `MetaWebhookEvent` | `dedupKey` (unique), `object`, `payload` JSON, `status`, `attempts`, `nextAttemptAt`, `error` | `(status, nextAttemptAt)` for retries; purged after 30 days |
| `MetaOutboundMessage` | `messageId`, `status`, `attempts`, `nextAttemptAt`, `lastError` | Outbox; `(status, nextAttemptAt)` |

### SLA

| Model | Key fields | Notes |
| --- | --- | --- |
| `SlaObligation` | `conversationId`, `kind` (first / subsequent), `cycle`, `openedAt`, `dueAt`, `closedAt?`, `closedByMessageId?`, `respondingUserId?`, `assignedUserIdAtOpen`, `wallSeconds`, `businessSeconds`, `breached` | Locked when closed (DB trigger). Assignee captured at open and close, so reassignment keeps history |
| `SlaResolution` | `conversationId`, `cycle`, `openedAt`, `resolvedAt`, `reopened` | Resolution time per cycle |
| `SlaAdjustment` | `obligationId`, `reason`, `byUserId` | The only way to correct history |
| `SlaAlertSent` | `obligationId`, `level` (warning / breach) | Dedup for notifications, like `NotificationSent` |
| SLA targets | `Settings` key `meta_sla_config` (first 5 min, next 10 min, resolution same day, warn at 80%) | Reuses the existing settings store |

### Marketing

| Model | Key fields | Notes |
| --- | --- | --- |
| `MetaAdAccount` | `actId`, name, currency, timezone | Usually one row |
| `MetaCampaign`, `MetaAdSet`, `MetaAd` | Meta id, name, status, objective, budget, `creativeId`, thumbnail URL, `updatedTime` | Upserted by the sync |
| `MetaAdInsightDaily` | `level`, `objectId`, `date`, spend, impressions, reach, frequency, clicks, link clicks, CTR, CPC, CPM, video plays, messaging conversations started, `actions` JSON, `attributionSetting`, `syncedAt` | Unique `(level, objectId, date)`; dashboards read only this |
| `MetaSyncRun` | job, range, status, rows, API calls, throttle %, error | Feeds Integration Health |

### Attribution

| Model | Key fields | Notes |
| --- | --- | --- |
| `MetaReferral` | `conversationId`, `source` (ADS, SHORTLINK, …), `adId?`, `ref?`, `receivedAt`, raw JSON | Captured from webhooks only; never inferred |
| `BookingAttribution` | `bookingId`, `conversationId?`, `method` (meta\_referral, booking\_link, verified\_identity, manual), `firstTouchAdId?`, `lastTouchAdId?`, `confidence` (verified / staff\_asserted), `byUserId?` | One row per booking. No row = unattributed |
| `Booking.metaConversationId` | nullable column | Dropped under the separate-app plan: links are stored in meta.booking\_attribution, so bookings stays unchanged |

Storage estimate: about 1 KB per text message. 1,000 messages a day is roughly 30 MB a month, inside Supabase Free's 500 MB database for over a year with a retention policy.

## Meta API contracts and app review

Meta's App Review and Business Verification are the longest-lead items, so they start in week 1 alongside coding. The details below are from working knowledge of the Graph API and will be re-checked against Meta's current docs and the pinned API version at build time.

### Setup (your actions in Meta)

- [ ] Confirm Business Verification status in Business Manager (the existing Pixel and CAPI token show a Business Manager already exists).
- [ ] Create or reuse a Meta app of type Business, linked to that Business Manager.
- [ ] Create a System User with access to the Page, the Instagram account and the ad account; generate a long-lived token.
- [ ] Instagram: account must be Professional and linked to the Facebook Page, with "Allow access to messages" turned on.
- [ ] Submit App Review for Advanced Access with a screencast of the inbox (needs the inbox built on a test Page first).

### Permissions

| Permission | Used for |
| --- | --- |
| `pages_messaging`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` | Messenger receive and send, webhook subscription |
| `instagram_basic`, `instagram_manage_messages` | Instagram DMs |
| `business_management` | System User access to Business assets |
| `ads_read` | Read-only ads and insights |
| Human Agent feature (optional) | Replying up to 7 days after the customer's last message instead of 24 hours |

### Webhooks

- `GET /api/webhooks/meta`: `hub.mode`, `hub.verify_token`, `hub.challenge` handshake.
- `POST /api/webhooks/meta`: objects `page` and `instagram`. Fields: `messages`, `message_echoes`, `messaging_postbacks`, `messaging_referrals`, `message_reads`, `message_deliveries` (Messenger) and the Instagram equivalents, including `messaging_seen` and `messaging_referral`.
- Dedup key: `mid` for messages, `(sender, watermark)` for reads and deliveries, a hash of the body for anything else.

### Send API

- `POST /{page-id}/messages` with `recipient.id`, `messaging_type: RESPONSE` and `message` (text or attachment). The same endpoint serves Instagram through the linked Page.
- 24-hour standard messaging window from the customer's last message. The composer shows the time left and blocks sending once it closes, unless the Human Agent tag is approved.
- Errors stored per message: window closed, user unavailable, throttled, token invalid.

### Ads insights

- Metadata: `/act_{id}/campaigns`, `/adsets`, `/ads` with `updated_since` filtering.
- Insights: `/act_{id}/insights` at `level=ad` with `time_increment=1`, spend, impressions, reach, frequency, clicks, inline link clicks, CTR, CPC, CPM, video metrics and `actions` / `cost_per_action_type` (messaging conversations started). Campaign and ad set totals are rolled up from ad rows, except reach, which doesn't add up and is fetched per level.
- Breakdowns for the Audience view (age, gender, placement) are fetched weekly, not daily.
- Throttling: read the `X-Business-Use-Case-Usage` header and back off above 75%. Large backfills use async report jobs.

### History backfill

The Conversations API can import recent existing threads once at go-live, so the inbox doesn't start empty. Anything before go-live is labelled "imported" and excluded from SLA statistics.

## Vercel and Supabase usage estimate

The integration adds roughly 140K function invocations and under 1 CPU-hour a month on Vercel. Text history fits Supabase Free comfortably; storing full photos and videos does not.

Assumptions (please correct in section 9): 150 conversations and 1,000 messages a day across FB and IG, about 200 customer images a day, 2 browsers with the inbox open during opening hours, 13 operating hours a day, about 50 active ads.

| Work | Trigger | Invocations / month | Active CPU / month | Supabase impact |
| --- | --- | --- | --- | --- |
| Webhook receive + process | Meta, about 1,500 events/day incl. reads and echoes | 45K | \~25 min | \~8 statements per event |
| Inbox refetch after a broadcast | 1 per message per open browser | 60K | \~20 min | Indexed reads of one conversation |
| Inbox fallback poll | Only while the socket is down, every 2 min, visible tab only | \~0 | \~0 | — |
| Send reply | Staff action, about 500/day | 15K | \~8 min | 1 transaction per send |
| `meta-sla-sweep` | cron-job.org every 2 min, opening hours only | 12K | \~3 min | 1 indexed query, exits early when nothing is due |
| `meta-retry` | cron-job.org every 10 min | 4K | \~1 min | 1 indexed query |
| `meta-ads-sync` | cron-job.org daily (last 3 days) + weekly (last 28 days) | \~40 | \~5 min | \~1K upserts per run |
| Media copy | Per attachment | 6K | \~5 min | Storage, see below |
| **Total** |  | **\~140K** (current \~380K of 1M) | **\~1 CPU-hour** (limit 4) |  |

Supabase:

- **Database**: about 35 MB a month (messages, events purged after 30 days, insights). Fine on Free's 500 MB for a year, with message retention as a setting.
- **Storage**: full media at 200 images a day × \~300 KB is about 1.8 GB a month, which passes Free's 1 GB in about two weeks. Options: compressed copies (\~40 KB) with 90-day retention (\~0.7 GB steady state), text-only with Meta's links (which expire), or Supabase Pro (US$25/month, 100 GB).
- **Realtime**: about 2 concurrent connections and 60K messages a month, against Free's 200 connections and 2M messages.
- **Egress**: staff viewing media through 1-hour signed URLs, a few hundred MB a month.

Upstash: no Redis call on the webhook path; the HMAC check rejects forged requests before any I/O. Meta API: tens of calls a day, far below the throttle.

The biggest uncertainty is Vercel Active CPU. The October audit projected about 5 CPU-hours before the fixes shipped; the current monthly figure from the Vercel dashboard would confirm the headroom.

Media plan after the answers (Supabase Free, 90-day retention, 100+ conversations a day): images are resized to 1280 px and compressed to about 100 KB before storing, roughly 0.3 GB at steady state. Videos, audio and files are not copied; they show while Meta's link is valid, then as "expired". This keeps total storage well under the 1 GB Free limit.

## Implementation plan

Six phases, each shipped as its own feature branch off `develop` with a minor version bump, CHANGELOG entry, CLAUDE.md feature entry and migration notes. Inbox and SLA come first and are usable before any ads work starts. Rough effort is 8 to 9 weeks of build time; App Review can add 2 to 6 weeks before real customers flow through.

### Phase 0: Meta setup (your actions, start now)

- [ ] Start Business Verification in Meta Business Manager (business documents for ANINAG STUDIO).
- [ ] Create a Meta developer app (Business type) and add the developers as app roles.
- [ ] Make sure the Instagram account is Professional and linked to the Facebook Page.
- [ ] Create a personal login in the booking app for each staff member who handles chats.

### Phase 1: Foundation and receive-only inbox (about 2 weeks)

| # | Task | Depends on | Done when |
| --- | --- | --- | --- |
| 1.1 | Meta app, System User, test Page + test IG account; env vars in `.env.local` and Vercel | Your Meta setup | Graph API call from a script returns the Page |
| 1.2 | Prisma models: contacts, conversations, messages, attachments, webhook events, audit events; hand-written migration + README notes | — | Migration applies cleanly on dev |
| 1.3 | `graph-client` with version pin, retry and throttle handling | 1.1 | Unit tests for backoff and error mapping |
| 1.4 | Webhook route: handshake, HMAC check, idempotent insert, `waitUntil` processing | 1.2 | A replayed event creates no duplicate; a bad signature returns 401 |
| 1.5 | Normaliser for Messenger and IG events (text, image, video, file, audio, sticker, story reply, unsupported) | 1.4 | Fixture-based unit tests for each type |
| 1.6 | `meta-retry` cron + Integration Health page (failed events, replay) | 1.4 | A forced failure retries, then lands in Failed with Replay |
| 1.7 | Permission keys `inbox.view`, `inbox.view_all`, `inbox.reply`, `inbox.assign`, `inbox.manage_settings`; nav group "Inbox" | — | Roles page shows the keys; grant SQL in README |
| 1.8 | Read-only 3-column inbox: list with filters, message panel, contact sidebar | 1.5, 1.7 | Test messages from FB and IG appear with history |
| 1.9 | Realtime Broadcast + 2-minute visible-tab fallback + new-message sound/desktop alert | 1.8 | A new message shows in an open inbox within 3 seconds |

### Phase 2: Working inbox (about 1.5 weeks)

| # | Task | Depends on | Done when |
| --- | --- | --- | --- |
| 2.1 | Outbox + Send API for text and attachments; 24-hour window indicator | 1.8 | Reply arrives on the test account; failure shows on the message with Retry |
| 2.2 | Echo matching and Business Suite / automated reply detection | 2.1 | Our sends aren't duplicated; Business Suite replies appear tagged |
| 2.3 | Assign / reassign, status (open, pending, resolved), unread counts | 1.8 | Every change writes a `ConversationEvent` |
| 2.4 | Internal notes and managed tags | 2.3 | Notes never reach Meta (asserted in e2e) |
| 2.5 | Quick replies with `/` shortcut | 2.1 | Settings page to manage them |
| 2.6 | Media copy to private bucket per your storage decision | 1.5 | Images still open after Meta's link expires |
| 2.7 | Contact sidebar: linked bookings, "Create booking draft" pre-filled from the chat | 2.3 | Draft created from the inbox carries `metaConversationId` to the booking |
| 2.8 | Go-live backfill of recent threads, marked imported | 2.2 | Imported threads excluded from SLA |

### Phase 3: SLA engine (about 1.5 weeks)

| # | Task | Depends on | Done when |
| --- | --- | --- | --- |
| 3.1 | Pure SLA engine: obligations, grouping, cycles, reopen, wall and business-hours clocks | — (can start in Phase 1) | Unit tests cover grouping, overnight off-hours, special hours, reopen, reassignment, automated echo |
| 3.2 | SLA tables + lock trigger + adjustment rows | 3.1, 1.2 | UPDATE on a closed obligation fails in the DB |
| 3.3 | Hook engine into inbound and outbound processing | 3.2, 2.2 | Live conversations produce correct obligation rows |
| 3.4 | SLA settings (targets, warn %, business hours source) | 3.2 | Changing targets affects new obligations only |
| 3.5 | Countdown chips in the inbox, "Overdue" and "Unanswered" filters | 3.3 | Countdown matches the server's due time |
| 3.6 | `meta-sla-sweep` cron: warning and breach alerts (in-app + owner email), deduped | 3.3 | One alert per level per obligation |
| 3.7 | SLA dashboard and Team Performance: first / subsequent / avg / median, compliance %, breaches, reopened, per staff, with conversion to bookings beside speed | 3.3, 2.7 | Numbers match a hand-checked sample week |

### Phase 4: Ads analytics (about 1.5 weeks)

| # | Task | Depends on | Done when |
| --- | --- | --- | --- |
| 4.1 | Ads models + `meta-ads-sync` cron (metadata, daily insights, 3-day rewrite, weekly 28-day reconcile) | 1.3 | `MetaSyncRun` logs each run; reruns are idempotent |
| 4.2 | Historical backfill (e.g. last 12 months) via async report jobs | 4.1 | Totals match Ads Manager for 3 sample months within rounding |
| 4.3 | Marketing pages: overview, campaigns, ad sets, ads, creatives (thumbnails), audience breakdowns; date-range filter; every figure labelled "Meta" | 4.1 | Pages read only snapshot tables |
| 4.4 | Permission keys `marketing.view`, `marketing.view_spend` | — | Staff without spend access see no peso figures |

### Phase 5: Attribution (about 1.5 weeks)

| # | Task | Depends on | Done when |
| --- | --- | --- | --- |
| 5.1 | Capture `MetaReferral` on messages and postbacks; show ad, ad set and campaign in the sidebar | 1.5, 4.1 | Click-to-message test ad shows its ad name |
| 5.2 | Booking links from the inbox carry a conversation token; booking creation records it | 2.7 | Booking made from the link is attributed with method `booking_link` |
| 5.3 | Identity suggestions: email or phone typed in chat matches a booking; staff confirm | 2.3 | Nothing links without a staff click |
| 5.4 | Manual attribution with reason, audited | 2.3 | Shows as `staff_asserted` in reports |
| 5.5 | `BookingAttribution` rows: first-touch and last-touch ad per booking | 5.1–5.4 | Unattributed bookings counted separately, never assigned |
| 5.6 | Business report: inquiries → qualified → bookings → paid revenue per campaign and ad; cost per booking; ROAS from received payments minus refunds; Meta-reported vs verified side by side | 5.5, 4.3 | Revenue matches the Collections report for the same bookings and dates |

### Phase 6: Hardening and launch (about 1 week, plus App Review wait)

- [ ] Load test the webhook with 500 replayed events; confirm no duplicates and no lost events.
- [ ] Security review: signature, permission checks on every route, no PII in broadcasts, signed URL expiry.
- [ ] SLA validation week: compare engine output with a manual log kept by one staff member.
- [ ] Ads reconciliation against Ads Manager; attribution spot-check against 20 real bookings.
- [ ] App Review screencast and submission; privacy page and data-deletion callback.
- [ ] Staff walkthrough of the inbox, then switch the Page inbox to the new tool.

### Phase 7: AI-suggested replies (later)

Draft replies suggested from the studio's packages, prices, availability and past good answers; staff always edit or approve before sending. Scoped after the inbox has a few weeks of real conversations.

## Open questions

- [ ] Roughly how many FB and IG messages a day, and how many photos or videos customers send? This sets the storage choice.  \
Ans: we ran message conversion ads so rought 100+
- [ ] How many staff handle chats, and do they share one login or each have their own `User`? Per-staff SLA needs individual logins.\
Ans: They share 1 account as of now in, but me as the owner uses my personal account as well. But ideally when this is built, we should know who is the staff specifically replied thats the reason - even if its just our internal user to that we can track
- [ ] Will staff keep replying from Business Suite or the Instagram app after launch, or move fully to the new inbox?\
Ans: hopefully internal in our app because i want to track things like who replied, how long, better and trained AI recommended replies, etc. also I am trying to track this conversaion where we can tag it to a booking so i can generate my own ROA.
- [ ] Is Business Verification already done, and is there an existing Meta developer app (the one behind the Pixel/CAPI token)?\
Ans: no not yet
- [ ] SLA business hours: same as the studio's operating hours, or a separate chat schedule?\
Ans: Separate
- [ ] What makes an inquiry "qualified"? Suggestion: a staff tag, or the customer asked about a date or package.\
Ans: A staff tag only, its hard to detect customer answers
- [ ] Supabase plan today (Free or Pro), and is moving Vercel to Pro acceptable if CPU gets tight?\
Ans: Free only, Vercel is pro
- [ ] Has the app's own booking flow fully replaced YouCanBookMe, or do some bookings still come through YCBM?\
Ans; we dont use YCBM anymore we use our own app 100% now
- [ ] How long should messages and media be kept (e.g. 1 year text, 90 days media)?\
Ans: We can keep 90days

### What the answers change

| Topic | Change to the plan |
| --- | --- |
| Volume (100+ a day) | Usage estimate holds; it was sized for \~1,000 messages a day |
| Staff logins | Each chat staff member gets their own `User` before launch, and replying requires a personal account, so every reply has a name |
| Business Suite | Staff move fully to the internal inbox. Echo handling stays only for the transition. AI-suggested replies added as a later phase (Phase 7) |
| Business Verification / Meta app | New Phase 0. Building can start in Meta's Development mode with test users; going live waits for verification and App Review |
| SLA hours | Own weekly chat schedule + date overrides in the inbox app's settings, separate from studio hours |
| Qualified inquiry | A built-in "Qualified" tag set by staff; no auto-detection |
| Supabase Free, Vercel Pro | CPU stops being a concern and the new app can use Vercel Cron directly. Supabase storage is the tight limit (media plan in the usage section) |
| YouCanBookMe retired | Bookings and payments in the app are the only source for attribution |
| 90-day retention | Message text and media deleted after 90 days. SLA records, tags, booking links and attribution are kept so reports keep working |
