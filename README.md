# bms-studio-booking-meta

> Continuing this project? Start with [docs/HANDOFF.md](docs/HANDOFF.md) (decisions, status, next steps)
> and [docs/architecture-and-plan.md](docs/architecture-and-plan.md) (full plan).

ANINAG STUDIO's Meta integration: unified Facebook Messenger + Instagram DM inbox, SLA monitoring,
read-only ads analytics and ad-to-revenue attribution.

It is a **separate app** from `studio-booking` (own repo, own Vercel project, own deploys) so a bug
here can never break booking. It shares the same Supabase Postgres database, but:

- every table this app owns lives in the `meta` Postgres schema;
- it connects as a restricted `meta_app` role that can only **read** booking data, through views
  (`meta.booking_*`), and has no write access to any booking table;
- staff sign in with their existing studio-booking email and password (same users and roles).

Plan and architecture: see the "ANINAG Meta Integration — Architecture & Plan" doc.

## Stack

Next.js 14 (App Router) · TypeScript · Prisma 5 · NextAuth v4 · Tailwind · Vitest. Same conventions
as studio-booking.

## First-time setup

1. **Database** (once per Supabase project, dev first, then prod): open the Supabase SQL editor
   and run [`docs/database-setup.sql`](docs/database-setup.sql) after replacing `<STRONG_PASSWORD>`.
2. **Migrations**: apply each hand-written migration with the `meta_app` connection. The Prisma
   CLI only reads `.env`, so load `.env.local` first:
   ```bash
   set -a; source .env.local; set +a
   npx prisma db execute --url "$DIRECT_URL" --file prisma/migrations/<name>/migration.sql
   npx prisma migrate resolve --applied <name>
   ```
   (Or paste the SQL into the Supabase SQL editor and run only `migrate resolve`.) Dev first, then
   prod. Never run `prisma migrate dev` / `db push` against the shared database.
3. **Environment**: copy `.env.example` to `.env.local` and fill it in. On Vercel, add the same
   variables to this project only (the booking app never needs the Meta secrets).
4. **Inbox access**: the owner (any role with `settings.manage_integrations` in the booking app)
   gets full inbox access automatically. Other staff need the `inbox.*` keys on their role (see
   `src/lib/permissions.ts`) and their **own** login, so every reply is attributed to a person.
5. **Meta webhook** (Meta app → Webhooks): callback URL `https://<this-app>/api/webhooks/meta`,
   verify token = `META_WEBHOOK_VERIFY_TOKEN`. Subscribe the Page to `messages`,
   `message_echoes`, `message_reads`, `message_deliveries`, `messaging_postbacks`,
   `messaging_referrals`, and the Instagram account to its messaging fields.
6. **Live updates**: set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and
   `SUPABASE_SERVICE_ROLE_KEY`. Broadcasts carry ids only, never names or message text.

## Local development

```bash
npm install
npm run dev            # http://localhost:3100
npm test
set -a; source .env.local; set +a
node scripts/send-test-webhook.mjs scripts/fixtures/local-test-message.json   # signed fake webhook (change the mid to resend)
```

## Scheduled jobs (Vercel Cron, `vercel.json`)

| Job | Schedule | Purpose |
| --- | --- | --- |
| `/api/cron/meta-retry` | every 10 min | Retries failed webhook events (1, 5, 15, 60 min backoff, then dead letter); purges raw events after 30 days |

## Branching

Feature branches off `develop`; `master` and `develop` are protected by `.githooks`. Bump
`package.json` version and add a `CHANGELOG.md` entry with every change.
