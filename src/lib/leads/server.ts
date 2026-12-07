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
import { ASKS_DATE_RE, autoFollowUp, extractLeadFacts, leadColumns, mergeLeadFacts, needsAskedDate, parseLeadFields, sameFollowUp, type LeadFields } from "./fields";
import { listPackageNames } from "@/lib/booking-read";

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
  leadFields: true,
  followUpAt: true,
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
      // Booked or lost: no more follow-up reminders.
      ...(to === "booked" || to === "lost" ? { followUpAt: null } : {}),
    },
  });
  if (to === "booked" || to === "lost") await clearFollowUpJson(db, c.id);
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

async function clearFollowUpJson(db: Db, conversationId: string) {
  const row = await db.conversation.findUnique({ where: { id: conversationId }, select: { leadFields: true } });
  const lf = parseLeadFields(row?.leadFields);
  if (!lf.followUp) return;
  await db.conversation.update({ where: { id: conversationId }, data: { leadFields: { ...lf, followUp: null } as unknown as Prisma.InputJsonValue } });
}

/**
 * Reads one customer message for lead details (package, date, people, budget, requests, intent)
 * and stores what's new. A customer message also ends any automatic follow-up (it's our turn to
 * reply, which the reply clock covers). Never throws; one read and at most one write.
 */
export async function applyLeadFacts(conversationId: string, text: string | null, messageId: string, at: Date, db: Db = prisma): Promise<void> {
  try {
    const packages = await listPackageNames().catch(() => [] as string[]);
    // "wala pa po" / "December po" mean a date only right after we asked for one: one small
    // indexed read, and only for messages that could need it.
    let askedDate = false;
    if (needsAskedDate(text)) {
      const ours = await db.message.findFirst({ where: { conversationId, direction: "outbound", sentAt: { lte: at } }, orderBy: { sentAt: "desc" }, select: { text: true } });
      askedDate = ASKS_DATE_RE.test(ours?.text ?? "");
    }
    const x = extractLeadFacts(text, { now: at, packages, askedDate });
    const row = await db.conversation.findUnique({ where: { id: conversationId }, select: { leadFields: true } });
    if (!row) return;
    const before = parseLeadFields(row.leadFields);
    let next: LeadFields = mergeLeadFacts(before, x, at, messageId);
    if (next.followUp?.by === "auto") next = { ...next, followUp: null };
    if (next === before) return;
    await db.conversation.update({
      where: { id: conversationId },
      data: { leadFields: next as unknown as Prisma.InputJsonValue, ...leadColumns(next), ...(before.followUp && !next.followUp ? { followUpAt: null } : {}) },
    });
  } catch (e) {
    logError("lead details update failed", e, { conversationId });
  }
}

/** Saves lead details changed by staff (fields or follow-up), keeping followUpAt in step. */
export async function saveLeadFields(conversationId: string, next: LeadFields): Promise<void> {
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { leadFields: next as unknown as Prisma.InputJsonValue, ...leadColumns(next), followUpAt: next.followUp ? new Date(next.followUp.at) : null },
  });
}

const REREAD_BATCH = 40;
const REREAD_MESSAGES = 300;

/**
 * Reads a chat's stored messages again, oldest first, and refills the automatic lead details
 * (staff values are kept). Used once after the Follow-ups release so older chats get a preferred
 * date and visit plan. Follow-ups are left as they are.
 */
export async function rereadLeadFacts(conversationId: string, packages: string[]): Promise<boolean> {
  const row = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { leadFields: true } });
  if (!row) return false;
  const msgs = await prisma.message.findMany({
    where: { conversationId, text: { not: null } },
    orderBy: { sentAt: "desc" },
    take: REREAD_MESSAGES,
    select: { id: true, direction: true, text: true, sentAt: true },
  });
  const before = parseLeadFields(row.leadFields);
  let next: LeadFields = before;
  let askedDate = false;
  for (const m of msgs.reverse()) {
    if (m.direction === "outbound") {
      askedDate = ASKS_DATE_RE.test(m.text ?? "");
      continue;
    }
    next = mergeLeadFacts(next, extractLeadFacts(m.text, { now: m.sentAt, packages, askedDate }), m.sentAt, m.id);
  }
  const cols = leadColumns(next);
  await prisma.conversation.update({ where: { id: conversationId }, data: { ...(next !== before ? { leadFields: next as unknown as Prisma.InputJsonValue } : {}), ...cols } });
  return next !== before;
}

/**
 * One batch of the one-time re-read: open leads (not booked or lost) with a message in the last
 * `days` days, after `cursor` (a conversation id). Returns the next cursor, or null when done.
 */
export async function rereadOpenLeads(days: number, cursor: string | null, now = new Date()): Promise<{ done: number; changed: number; next: string | null }> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await prisma.conversation.findMany({
    where: { lastMessageAt: { gte: since }, leadStage: { notIn: ["booked", "lost"] }, ...(cursor ? { id: { gt: cursor } } : {}) },
    orderBy: { id: "asc" },
    take: REREAD_BATCH,
    select: { id: true },
  });
  const packages = await listPackageNames().catch(() => [] as string[]);
  let changed = 0;
  for (const r of rows) if (await rereadLeadFacts(r.id, packages)) changed++;
  return { done: rows.length, changed, next: rows.length === REREAD_BATCH ? rows[rows.length - 1].id : null };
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
    const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { bookingRef: true, bookedMark: true } });
    // Marked booked by a label or staff: it stays booked (back on the "Booked, no booking" list).
    if (c?.bookedMark) return;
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
  await prisma.$transaction(async (tx) => {
    await writeStage(tx, c, stage, "staff", actor, now, lostReason);
    // Booked by hand = a booked mark (shows on "Booked, no booking" until a booking is tied).
    if (stage === "booked") await tx.conversation.updateMany({ where: { id: c.id, bookedMark: null }, data: { bookedMark: "staff", bookedMarkAt: now, bookedMarkDismissed: false } });
    else await tx.conversation.updateMany({ where: { id: c.id, bookedMark: { not: null } }, data: { bookedMark: null, bookedMarkAt: null } });
  });
  return true;
}

/**
 * Marks a chat booked from a Page label that means booked (import). Skipped when staff already
 * said "Not booked". The stage becomes Booked (kept like a staff pick) until staff change it.
 */
export async function markBookedFromLabel(conversationId: string, now = new Date()): Promise<boolean> {
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { ...LEAD_SELECT, bookedMark: true, bookedMarkDismissed: true } });
  if (!c || c.bookedMarkDismissed) return false;
  await prisma.$transaction(async (tx) => {
    if (c.leadStage !== "booked") await writeStage(tx, c, "booked", "staff", { userId: null, name: "Page label" }, now);
    if (!c.bookedMark) await tx.conversation.update({ where: { id: c.id }, data: { bookedMark: "label", bookedMarkAt: now } });
  });
  return !c.bookedMark;
}

/** Staff: "Not booked". Clears the mark, so it leaves the list and booked counts, and won't come back on a re-import. */
export async function unmarkBooked(conversationId: string, actor: { userId: string; name: string }, now = new Date()): Promise<boolean> {
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: LEAD_SELECT });
  if (!c) return false;
  await prisma.$transaction(async (tx) => {
    if (c.leadStage === "booked") await writeStage(tx, c, "engaged", "auto", actor, now);
    await tx.conversation.update({ where: { id: c.id }, data: { bookedMark: null, bookedMarkAt: null, bookedMarkDismissed: true, leadMaxRank: Math.min(c.leadMaxRank, 3) } });
  });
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
export async function refreshLeads(now = new Date()): Promise<{ quiet: number; priorities: number; followUps: number }> {
  const since = new Date(now.getTime() - REFRESH_WINDOW_DAYS * 86_400_000);
  let quiet = 0;
  let priorities = 0;
  let followUps = 0;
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
      // Automatic follow-up: a day after our last reply to someone who asked price or got the link.
      const lf = parseLeadFields(c.leadFields);
      const fu = autoFollowUp({ stage, lastStaffReplyAt: c.lastStaffReplyAt, lastCustomerMessageAt: c.lastCustomerMessageAt, current: lf.followUp });
      const fuChanged = !sameFollowUp(fu, lf.followUp);
      if (priority !== c.leadPriority || fuChanged) {
        await prisma.conversation.update({
          where: { id: c.id },
          data: {
            leadPriority: priority,
            ...(fuChanged ? { leadFields: { ...lf, followUp: fu } as unknown as Prisma.InputJsonValue, followUpAt: fu ? new Date(fu.at) : null } : {}),
          },
        });
        if (priority !== c.leadPriority) priorities++;
        if (fuChanged) followUps++;
      }
    }
    if (rows.length < REFRESH_BATCH) break;
  }
  return { quiet, priorities, followUps };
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
