import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  hasGoneQuiet,
  isLeadStage,
  leadPriority,
  nextStage,
  stageRank,
  type LeadStage,
  type LeadStageBy,
  type LostReason,
  type StageTrigger,
} from "./stages";
import { buildStageFunnel } from "./funnel";

type Db = PrismaClient | Prisma.TransactionClient;

const LEAD_SELECT = {
  id: true,
  contactId: true,
  leadStage: true,
  leadStageBy: true,
  leadStageAt: true,
  leadMaxRank: true,
  leadPriority: true,
  lostReason: true,
  lastCustomerMessageAt: true,
  lastStaffReplyAt: true,
  bookingRef: true,
} as const;

type LeadRow = Prisma.ConversationGetPayload<{ select: typeof LEAD_SELECT }>;

function asStage(v: string): LeadStage {
  return isLeadStage(v) ? v : "new";
}

async function lastAdReferralAt(db: Db, contactId: string): Promise<Date | null> {
  const r = await db.metaReferral.findFirst({ where: { contactId, adId: { not: null } }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
  return r?.receivedAt ?? null;
}

/** Writes a stage change (plus the audit event and fresh priority) for one chat. */
async function writeStage(
  db: Db,
  c: LeadRow,
  to: LeadStage,
  by: LeadStageBy,
  actor: { userId: string | null; name: string },
  now: Date,
  lostReason: LostReason | null = null,
) {
  const priority = leadPriority(
    { stage: to, stageAt: now, lastCustomerMessageAt: c.lastCustomerMessageAt, lastAdReferralAt: await lastAdReferralAt(db, c.contactId) },
    now,
  );
  await db.conversation.update({
    where: { id: c.id },
    data: {
      leadStage: to,
      leadStageBy: by,
      leadStageAt: now,
      leadMaxRank: Math.max(c.leadMaxRank, stageRank(to)),
      lostReason: to === "lost" ? lostReason : null,
      leadPriority: priority,
    },
  });
  await db.conversationEvent.create({
    data: {
      conversationId: c.id,
      type: "stage_changed",
      actorUserId: actor.userId,
      actorName: actor.name,
      before: { stage: c.leadStage, by: c.leadStageBy },
      after: { stage: to, by, ...(to === "lost" && lostReason ? { lostReason } : {}) },
    },
  });
}

/**
 * Applies an automatic stage move for one chat. Never throws: lead stages are a convenience and
 * must not break message processing, sends or booking ties. Pass `tx` when already inside a
 * transaction so the move commits (or rolls back) with it.
 */
export async function applyLeadTrigger(conversationId: string, trigger: StageTrigger, db: Db = prisma, now = new Date()): Promise<void> {
  try {
    const c = await db.conversation.findUnique({ where: { id: conversationId }, select: LEAD_SELECT });
    if (!c) return;
    const to = nextStage({ stage: asStage(c.leadStage), by: c.leadStageBy === "staff" ? "staff" : "auto" }, trigger);
    if (to) {
      await writeStage(db, c, to, "auto", { userId: null, name: "Automatic" }, now);
      return;
    }
    // No stage change, but a customer message can still change the priority (e.g. cold → warm).
    if (trigger.kind === "customer_message") {
      const priority = leadPriority(
        {
          stage: asStage(c.leadStage),
          stageAt: c.leadStageAt,
          lastCustomerMessageAt: now,
          lastAdReferralAt: await lastAdReferralAt(db, c.contactId),
        },
        now,
      );
      if (priority !== c.leadPriority) await db.conversation.update({ where: { id: c.id }, data: { leadPriority: priority } });
    }
  } catch (e) {
    logError("lead stage update failed", e, { conversationId, trigger: trigger.kind });
  }
}

/** After a tie is removed or moved away: back from "booked" if no other booking is tied here. */
export async function leadAfterUntie(conversationId: string): Promise<void> {
  try {
    const remaining = await prisma.bookingAttribution.count({ where: { conversationId } });
    if (remaining) return;
    const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { bookingRef: true } });
    if (c) await applyLeadTrigger(conversationId, { kind: "booking_untied", hasBookingLink: !!c.bookingRef });
  } catch (e) {
    logError("lead untie update failed", e, { conversationId });
  }
}

/** Staff pick a stage by hand. It then stays until staff change it or a booking is tied. */
export async function setStageByStaff(
  conversationId: string,
  stage: LeadStage,
  lostReason: LostReason | null,
  actor: { userId: string; name: string },
  now = new Date(),
): Promise<boolean> {
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: LEAD_SELECT });
  if (!c) return false;
  if (c.leadStage === stage && c.leadStageBy === "staff" && (stage !== "lost" || c.lostReason === lostReason)) return true;
  await prisma.$transaction(async (tx) => writeStage(tx, c, stage, "staff", actor, now, lostReason));
  return true;
}

/** Hands a staff-picked stage back to the automatic rules (keeps the current stage as the start). */
export async function releaseStageToAuto(conversationId: string, actor: { userId: string; name: string }): Promise<boolean> {
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: LEAD_SELECT });
  if (!c) return false;
  if (c.leadStageBy === "auto") return true;
  await prisma.$transaction([
    prisma.conversation.update({ where: { id: c.id }, data: { leadStageBy: "auto" } }),
    prisma.conversationEvent.create({
      data: { conversationId: c.id, type: "stage_changed", actorUserId: actor.userId, actorName: actor.name, before: { stage: c.leadStage, by: "staff" }, after: { stage: c.leadStage, by: "auto" } },
    }),
  ]);
  return true;
}

const REFRESH_WINDOW_DAYS = 30;
const REFRESH_BATCH = 500;

/**
 * Hourly: marks chats that went quiet and refreshes Hot/Warm/Cold for chats active in the last
 * 30 days (older ones are cold already and never change without a new message). One read of
 * those chats plus one read of their latest ad referral; writes only rows that changed.
 */
export async function refreshLeads(now = new Date()): Promise<{ quiet: number; priorities: number }> {
  const since = new Date(now.getTime() - REFRESH_WINDOW_DAYS * 86_400_000);
  let quiet = 0;
  let priorities = 0;
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.conversation.findMany({
      where: { lastMessageAt: { gte: since } },
      select: LEAD_SELECT,
      orderBy: { id: "asc" },
      take: REFRESH_BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;

    const ads = await prisma.metaReferral.groupBy({
      by: ["contactId"],
      where: { contactId: { in: rows.map((r) => r.contactId) }, adId: { not: null } },
      _max: { receivedAt: true },
    });
    const adAt = new Map(ads.map((a) => [a.contactId, a._max.receivedAt]));

    for (const c of rows) {
      const stage = asStage(c.leadStage);
      const by: LeadStageBy = c.leadStageBy === "staff" ? "staff" : "auto";
      if (hasGoneQuiet({ stage, by, lastStaffReplyAt: c.lastStaffReplyAt, lastCustomerMessageAt: c.lastCustomerMessageAt }, now)) {
        await writeStage(prisma, c, "quiet", "auto", { userId: null, name: "Automatic" }, now);
        quiet++;
        continue;
      }
      const priority = leadPriority({ stage, stageAt: c.leadStageAt, lastCustomerMessageAt: c.lastCustomerMessageAt, lastAdReferralAt: adAt.get(c.contactId) ?? null }, now);
      if (priority !== c.leadPriority) {
        await prisma.conversation.update({ where: { id: c.id }, data: { leadPriority: priority } });
        priorities++;
      }
    }
    if (rows.length < REFRESH_BATCH) break;
  }
  return { quiet, priorities };
}

/** True when a reply carries this chat's booking link code. */
export function mentionsBookingLink(text: string | null | undefined, bookingRef: string | null): boolean {
  if (!text || !bookingRef) return false;
  return text.toUpperCase().includes(`?C=${bookingRef.toUpperCase()}`);
}

/** Chats started in [from, to) (imports excluded) for the Marketing page's stage funnel. */
export async function loadStageFunnel(from: Date, to: Date) {
  const rows = await prisma.conversation.findMany({
    where: { createdAt: { gte: from, lt: to }, isImported: false },
    select: { contactId: true, leadMaxRank: true, leadStage: true, lostReason: true },
  });
  const adContacts = rows.length
    ? new Set(
        (
          await prisma.metaReferral.findMany({
            where: { contactId: { in: Array.from(new Set(rows.map((r) => r.contactId))) }, adId: { not: null } },
            select: { contactId: true },
            distinct: ["contactId"],
          })
        ).map((r) => r.contactId),
      )
    : new Set<string>();
  return buildStageFunnel(rows.map((r) => ({ ...r, fromAd: adContacts.has(r.contactId) })));
}
