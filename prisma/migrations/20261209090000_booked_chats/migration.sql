SET search_path TO meta;

-- Booked chats without a booking (src/lib/attribution/booked-chats.ts): marks from Page labels
-- (import) or from staff, plus the chat-side match finder's last check.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "bookedMark" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "bookedMarkAt" TIMESTAMP(3);
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "bookedMarkDismissed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "bookedMatchAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "conversations_bookedMark_idx" ON "conversations"("bookedMark");

-- Chats already set to Booked by hand with no booking tied become "staff" marks.
UPDATE "conversations" c SET "bookedMark" = 'staff', "bookedMarkAt" = c."leadStageAt"
WHERE c."leadStage" = 'booked' AND c."bookedMark" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "booking_attributions" a WHERE a."conversationId" = c.id);

-- Page labels copied as tags by the import; which tags mean booked.
ALTER TABLE "tags" ADD COLUMN IF NOT EXISTS "metaLabelId" TEXT;
ALTER TABLE "tags" ADD COLUMN IF NOT EXISTS "meansBooked" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS "tags_metaLabelId_key" ON "tags"("metaLabelId");

-- Bookings staff marked as not from a chat.
CREATE TABLE IF NOT EXISTS "booking_no_chat" (
    "bookingId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "byUserName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_no_chat_pkey" PRIMARY KEY ("bookingId")
);
