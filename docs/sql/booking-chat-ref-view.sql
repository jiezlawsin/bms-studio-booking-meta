-- Run once per environment as the database owner (Supabase SQL editor or psql with the owner login),
-- AFTER studio-booking's migration 20261203000000_booking_chat_ref has added bookings."chatRef".
-- Adds the booking-link code to the read-only view the Meta app uses. Columns are only appended,
-- so CREATE OR REPLACE keeps the existing grants.
CREATE OR REPLACE VIEW meta.booking_bookings AS
  SELECT b.id, b."referenceCode", b.status, b."createdAt", b."clientName", b."clientEmail",
         b."clientPhone", b."sessionDate", b."startTime", b."endTime", b."packageId",
         p.name AS "packageName", b."totalAmount", b."amountPaid", b."isArchived",
         b."chatRef"
  FROM public.bookings b
  JOIN public.packages p ON p.id = b."packageId";

-- Match finder clue: the booking form's social media answer ("Facebook / Instagram name"), found by
-- the custom field's label. A clue only, never proof: customers often type something else.
CREATE OR REPLACE VIEW meta.booking_social_handles AS
  SELECT v."bookingId", v.value
  FROM public.booking_custom_field_values v
  JOIN public.custom_fields f ON f.id = v."customFieldId"
  WHERE f.label ~* '(social|facebook|instagram|messenger|\mfb\M|\mig\M)' AND btrim(v.value) <> '';

GRANT SELECT ON meta.booking_social_handles TO meta_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON meta.booking_social_handles FROM meta_app;
