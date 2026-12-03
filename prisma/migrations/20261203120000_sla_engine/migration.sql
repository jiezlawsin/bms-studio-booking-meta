-- Phase 3: SLA engine (obligations, settings, conversation countdown fields). meta schema only.
SET search_path TO meta;

-- CreateEnum
CREATE TYPE "SlaKind" AS ENUM ('first', 'subsequent');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "slaCycle" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slaDueAt" TIMESTAMP(3),
ADD COLUMN     "slaWarnAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "sla_obligations" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "kind" "SlaKind" NOT NULL,
    "cycle" INTEGER NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "openedByMessageId" TEXT,
    "targetSeconds" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "warnAt" TIMESTAMP(3) NOT NULL,
    "assignedUserIdAtOpen" TEXT,
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "closedByMessageId" TEXT,
    "responder" TEXT,
    "respondingUserId" TEXT,
    "assignedUserIdAtClose" TEXT,
    "wallSeconds" INTEGER,
    "businessSeconds" INTEGER,
    "breached" BOOLEAN,
    "warnedAt" TIMESTAMP(3),
    "breachAlertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "firstResponseMinutes" INTEGER NOT NULL DEFAULT 5,
    "nextResponseMinutes" INTEGER NOT NULL DEFAULT 10,
    "warnPercent" INTEGER NOT NULL DEFAULT 80,
    "chatHours" JSONB,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sla_obligations_conversationId_closedAt_idx" ON "sla_obligations"("conversationId", "closedAt");

-- CreateIndex
CREATE INDEX "sla_obligations_closedAt_dueAt_idx" ON "sla_obligations"("closedAt", "dueAt");

-- CreateIndex
CREATE INDEX "sla_obligations_closedAt_warnAt_idx" ON "sla_obligations"("closedAt", "warnAt");

-- CreateIndex
CREATE INDEX "sla_obligations_openedAt_idx" ON "sla_obligations"("openedAt");

-- CreateIndex
CREATE INDEX "conversations_slaDueAt_idx" ON "conversations"("slaDueAt");

-- AddForeignKey
ALTER TABLE "sla_obligations" ADD CONSTRAINT "sla_obligations_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Closed obligations are history: block any UPDATE once closedAt is set. Corrections, if ever
-- needed, go in as new rows. DELETE stays allowed for the 90-day retention purge (and cascades).
CREATE OR REPLACE FUNCTION sla_obligations_lock_closed() RETURNS trigger AS $$
BEGIN
  IF OLD."closedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'sla_obligations row % is closed and cannot be changed', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sla_obligations_lock_closed
  BEFORE UPDATE ON "sla_obligations"
  FOR EACH ROW EXECUTE FUNCTION sla_obligations_lock_closed();

-- Default targets (first reply 5 min, next 10 min, warn at 80%) and placeholder chat hours
-- (every day 09:00-21:00 Manila). Both are editable on the Settings page.
INSERT INTO "sla_settings" ("id", "firstResponseMinutes", "nextResponseMinutes", "warnPercent", "chatHours", "updatedAt")
VALUES ('default', 5, 10, 80,
  '{"0":{"open":"09:00","close":"21:00"},"1":{"open":"09:00","close":"21:00"},"2":{"open":"09:00","close":"21:00"},"3":{"open":"09:00","close":"21:00"},"4":{"open":"09:00","close":"21:00"},"5":{"open":"09:00","close":"21:00"},"6":{"open":"09:00","close":"21:00"}}'::jsonb,
  CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
