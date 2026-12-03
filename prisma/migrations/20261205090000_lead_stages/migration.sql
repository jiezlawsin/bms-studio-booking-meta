SET search_path TO meta;

-- Lead stages + Hot/Warm/Cold priority on each chat (rules in src/lib/leads/stages.ts).
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadStage" TEXT NOT NULL DEFAULT 'new';
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadStageBy" TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadStageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadMaxRank" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "lostReason" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadPriority" TEXT;
CREATE INDEX IF NOT EXISTS "conversations_leadStage_idx" ON "conversations"("leadStage");
CREATE INDEX IF NOT EXISTS "conversations_leadPriority_lastMessageAt_idx" ON "conversations"("leadPriority", "lastMessageAt" DESC);

-- Backfill existing chats once (only rows still at the defaults). Priority is filled by the next
-- hourly match-finder run.
UPDATE "conversations" c SET "leadStage" = 'booked', "leadMaxRank" = 4, "leadStageAt" = c."lastMessageAt"
WHERE c."leadStage" = 'new' AND c."leadMaxRank" = 0
  AND EXISTS (SELECT 1 FROM "booking_attributions" a WHERE a."conversationId" = c.id);
UPDATE "conversations" c SET "leadStage" = 'link_sent', "leadMaxRank" = 3, "leadStageAt" = c."lastMessageAt"
WHERE c."leadStage" = 'new' AND c."leadMaxRank" = 0 AND c."bookingRef" IS NOT NULL;
UPDATE "conversations" c SET "leadStage" = 'engaged', "leadMaxRank" = 1, "leadStageAt" = c."lastMessageAt"
WHERE c."leadStage" = 'new' AND c."leadMaxRank" = 0 AND c."lastStaffReplyAt" IS NOT NULL;
