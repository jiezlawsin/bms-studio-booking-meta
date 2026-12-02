# Changelog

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
