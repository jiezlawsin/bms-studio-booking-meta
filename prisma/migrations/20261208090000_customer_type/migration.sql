SET search_path TO meta;

-- New vs repeat customers per chat (src/lib/customers/customer-type.ts). Filled by the 10-minute
-- meta-retry cron for every chat (customerCheckedAt IS NULL first), so no backfill step is needed.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "customerType" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "customerTypeBy" TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "customerPast" JSONB;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "customerMaybeDismissed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "customerCheckedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "conversations_customerType_idx" ON "conversations"("customerType");
