SET search_path TO meta;

-- Follow-ups (src/lib/leads/follow-ups.ts): the preferred shoot date and visit plan read from
-- leadFields, copied to columns so the Follow-ups page can filter by day without parsing JSON.
-- prefDate = the day (first day for a week or month); prefDateKind day | week | month | none;
-- visitPlan walkin | reserve | either | unsure. Filled again from chat history by
-- "Re-read lead details" on Integration health.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "prefDate" DATE;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "prefDateKind" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "visitPlan" TEXT;
CREATE INDEX IF NOT EXISTS "conversations_prefDate_idx" ON "conversations"("prefDate");
