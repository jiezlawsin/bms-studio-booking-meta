# Claude Code instructions for bms-studio-booking-meta

Companion app to `studio-booking` (same owner, same conventions). Read studio-booking's CLAUDE.md
for the shared coding conventions; the rules below are specific to this repo.

## Start here
Read [docs/HANDOFF.md](docs/HANDOFF.md) first: decisions, current status, setup done per environment,
routines and next steps. The full approved plan (phases 0-7, schema, Meta API contracts, usage
estimate) is [docs/architecture-and-plan.md](docs/architecture-and-plan.md). Keep HANDOFF.md's status
and next steps up to date whenever a phase or setup step changes. Ask the owner when something
isn't documented instead of assuming.

## Hard boundaries
- **Never write to the booking app's data.** This app owns only the `meta` Postgres schema.
  Booking data is read through the `meta.booking_*` views in `src/lib/booking-read.ts`. Anything
  that must change booking data goes through a booking-app API endpoint, never SQL from here.
- **Never run `prisma migrate dev` or `prisma db push`** against the shared database. Migrations are
  hand-written SQL (`npm run db:sql` to draft), applied with `db execute` + `migrate resolve`, and
  every migration starts with `SET search_path TO meta;`.
- **No PII in Realtime broadcasts** (they use the public anon key): ids and counts only.
- Meta tokens and the app secret stay server-side, in env vars only.

## Version & changelog
Before every commit, ask the owner whether to bump the version (patch for fixes, minor for
features), then update `package.json` and add a `CHANGELOG.md` entry. Feature branches off
`develop`. Don't push without the owner's confirmation.

## Usage
Vercel is on Pro; Supabase is on **Free** (1 GB storage, 500 MB DB, 5 GB egress). Weigh DB queries,
storage and egress for anything per-request or scheduled, and include a short usage estimate when
adding scheduled or per-page-load work. Media: store compressed images only; 90-day retention.

## Testing
Pure logic (normaliser, signature, SLA math) gets Vitest unit tests with Meta-shaped fixtures.
Webhook flow can be tested end to end against a local Postgres with `scripts/send-test-webhook.mjs`.
