-- 90-day retention purge: index for "messages older than the cutoff". meta schema only.
SET search_path TO meta;

-- CreateIndex
CREATE INDEX "messages_sentAt_idx" ON "messages"("sentAt");
