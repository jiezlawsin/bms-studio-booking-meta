SET search_path TO meta;

-- Lead details auto-filled from chats and correctable by staff (src/lib/leads/fields.ts), plus
-- the follow-up time used by the "Follow-ups" filter.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "leadFields" JSONB;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "followUpAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "conversations_followUpAt_idx" ON "conversations"("followUpAt");

-- Our own copies of ad images and customer profile photos (private storage bucket "meta-images").
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "photoPath" TEXT;
ALTER TABLE "ads" ADD COLUMN IF NOT EXISTS "imagePath" TEXT;
