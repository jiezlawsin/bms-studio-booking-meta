-- =====================================================================================
-- One-time database setup for bms-studio-booking-meta.
-- Run ONCE in the Supabase SQL editor (as the default `postgres` user), first on the dev
-- project, then on prod. Safe to re-run.
--
-- What it does:
--   1. Creates the `meta` schema, owned by a new login role `meta_app`.
--   2. Gives `meta_app` NO access to the booking app's `public` tables.
--   3. Exposes only the booking data the inbox needs through read-only views in `meta`
--      (owned by postgres, so they keep working with RLS on the public tables).
--
-- Result: even a bug in the inbox app cannot insert, update or delete a booking, payment,
-- user or role. Replace <STRONG_PASSWORD> before running.
-- =====================================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meta_app') THEN
    CREATE ROLE meta_app LOGIN PASSWORD '<STRONG_PASSWORD>';
  END IF;
END $$;

-- Keep the inbox app's connections small so it can never starve the booking app.
ALTER ROLE meta_app CONNECTION LIMIT 10;
ALTER ROLE meta_app SET search_path = meta;
ALTER ROLE meta_app SET statement_timeout = '15s';

CREATE SCHEMA IF NOT EXISTS meta;
GRANT USAGE, CREATE ON SCHEMA meta TO meta_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA meta GRANT ALL ON TABLES TO meta_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA meta GRANT ALL ON SEQUENCES TO meta_app;

-- No direct access to the booking app's tables.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM meta_app;

-- -------------------------------------------------------------------------------------
-- Read-only views of booking data (SELECT only, selected columns only)
-- -------------------------------------------------------------------------------------

-- Staff login: email + bcrypt hash + status + role, nothing else.
CREATE OR REPLACE VIEW meta.booking_staff_auth AS
  SELECT u.id, u.email, u.name, u."avatarUrl", u."passwordHash", u.status, u."roleId",
         r.name AS "roleName", r."sessionMaxAgeSeconds"
  FROM public.users u
  JOIN public.roles r ON r.id = u."roleId";

CREATE OR REPLACE VIEW meta.booking_role_permissions AS
  SELECT "roleId", permission FROM public.role_permissions;

-- Staff directory for assignment pickers and reports (no password hash).
CREATE OR REPLACE VIEW meta.booking_staff AS
  SELECT u.id, u.email, u.name, u."avatarUrl", u.status, u."roleId"
  FROM public.users u;

-- Bookings for the contact sidebar and attribution (no proof-of-payment URLs or IPs).
CREATE OR REPLACE VIEW meta.booking_bookings AS
  SELECT b.id, b."referenceCode", b.status, b."createdAt", b."clientName", b."clientEmail",
         b."clientPhone", b."sessionDate", b."startTime", b."endTime", b."packageId",
         p.name AS "packageName", b."totalAmount", b."amountPaid", b."isArchived",
         b."chatRef" -- booking-link code (studio-booking migration 20261203000000_booking_chat_ref)
  FROM public.bookings b
  JOIN public.packages p ON p.id = b."packageId";

-- Received payments and refunds: the financial source of truth for ROAS.
CREATE OR REPLACE VIEW meta.booking_payments AS
  SELECT pr.id, pr."bookingId", pr."createdAt", pr.amount, pr."isReceived",
         pr."receivedAt", pr."isRefund"
  FROM public.payment_records pr;

-- Match finder clue: the booking form's social media answer, found by the custom field's label.
CREATE OR REPLACE VIEW meta.booking_social_handles AS
  SELECT v."bookingId", v.value
  FROM public.booking_custom_field_values v
  JOIN public.custom_fields f ON f.id = v."customFieldId"
  WHERE f.label ~* '(social|facebook|instagram|messenger|\mfb\M|\mig\M)' AND btrim(v.value) <> '';

GRANT SELECT ON meta.booking_staff_auth, meta.booking_role_permissions, meta.booking_staff,
                meta.booking_bookings, meta.booking_payments, meta.booking_social_handles TO meta_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON meta.booking_staff_auth, meta.booking_role_permissions,
                meta.booking_staff, meta.booking_bookings, meta.booking_payments, meta.booking_social_handles FROM meta_app;

-- After this, connect as meta_app through the pooler:
--   user:  meta_app.<project-ref>
--   DATABASE_URL = ...:6543/postgres?pgbouncer=true&schema=meta
--   DIRECT_URL   = ...:5432/postgres?schema=meta
