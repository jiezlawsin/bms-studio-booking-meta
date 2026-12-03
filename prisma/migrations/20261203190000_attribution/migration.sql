-- Phase 5: attribution (ad referrals from webhooks, staff-confirmed booking attributions). meta schema only.
SET search_path TO meta;

-- CreateTable
CREATE TABLE "referrals" (
    "id" TEXT NOT NULL,
    "platform" "MetaPlatform" NOT NULL,
    "contactId" TEXT NOT NULL,
    "messageId" TEXT,
    "source" TEXT,
    "type" TEXT,
    "ref" TEXT,
    "adId" TEXT,
    "adTitle" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_attributions" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "firstTouchAdId" TEXT,
    "lastTouchAdId" TEXT,
    "reason" TEXT,
    "byUserId" TEXT NOT NULL,
    "byUserName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "referrals_contactId_receivedAt_idx" ON "referrals"("contactId", "receivedAt");

-- CreateIndex
CREATE INDEX "referrals_adId_receivedAt_idx" ON "referrals"("adId", "receivedAt");

-- CreateIndex
CREATE INDEX "referrals_receivedAt_idx" ON "referrals"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_attributions_bookingId_key" ON "booking_attributions"("bookingId");

-- CreateIndex
CREATE INDEX "booking_attributions_conversationId_idx" ON "booking_attributions"("conversationId");

-- CreateIndex
CREATE INDEX "booking_attributions_lastTouchAdId_idx" ON "booking_attributions"("lastTouchAdId");


-- Carry over ad referrals already stored on messages (metadata.referral) before this table existed.
INSERT INTO "referrals" ("id", "platform", "contactId", "messageId", "source", "type", "ref", "adId", "adTitle", "receivedAt", "raw")
SELECT 'ref_' || m.id, c.platform, c."contactId", m.id,
       m.metadata->'referral'->>'source', m.metadata->'referral'->>'type', m.metadata->'referral'->>'ref',
       m.metadata->'referral'->>'adId', m.metadata->'referral'->>'adTitle', m."sentAt", m.metadata->'referral'
FROM "messages" m
JOIN "conversations" c ON c.id = m."conversationId"
WHERE m.metadata ? 'referral'
ON CONFLICT ("id") DO NOTHING;
