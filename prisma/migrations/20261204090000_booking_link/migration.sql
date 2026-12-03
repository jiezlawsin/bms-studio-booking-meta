SET search_path TO meta;

-- Chat booking link: one short code per conversation, sent as https://www.aninagstudio.ph/?c=CODE.
-- studio-booking saves the code on the booking (bookings."chatRef"), and the meta-retry cron ties
-- that booking to this chat. Nullable column + unique index; no backfill.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "bookingRef" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "conversations_bookingRef_key" ON "conversations"("bookingRef");

-- Staff removed an automatic link between a booking and a chat: never re-add it automatically.
CREATE TABLE IF NOT EXISTS "booking_attribution_dismissals" (
    "bookingId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_attribution_dismissals_pkey" PRIMARY KEY ("bookingId", "conversationId")
);

-- Match finder: likely chats for bookings with no tie yet (staff confirm or reject), and which
-- bookings were already scanned so each run only looks at new or recent ones.
CREATE TABLE IF NOT EXISTS "booking_match_suggestions" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "signals" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_match_suggestions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "booking_match_suggestions_bookingId_conversationId_key" ON "booking_match_suggestions"("bookingId", "conversationId");
CREATE INDEX IF NOT EXISTS "booking_match_suggestions_score_idx" ON "booking_match_suggestions"("score");

CREATE TABLE IF NOT EXISTS "booking_match_scans" (
    "bookingId" TEXT NOT NULL,
    "bookingCreatedAt" TIMESTAMP(3) NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_match_scans_pkey" PRIMARY KEY ("bookingId")
);
CREATE INDEX IF NOT EXISTS "booking_match_scans_bookingCreatedAt_idx" ON "booking_match_scans"("bookingCreatedAt");
