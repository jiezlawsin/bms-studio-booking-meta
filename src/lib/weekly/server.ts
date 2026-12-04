import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookingChatCoverage, bookingCustomerTypes, COUNTED_BOOKING_STATUSES, paymentsForBookings } from "@/lib/booking-read";
import { bookedNotLinkedRows } from "@/lib/attribution/booked-chats";
import { netPaid } from "@/lib/attribution/rules";
import { buildWeek } from "./compute";
import { addWeeks, lastCompleteWeek, weekOf, weekWindow, type WeekStats } from "./week";

const DAY = 86_400_000;
/** After this many days a saved week is final (Meta's corrections and late booking links are in). */
const FREEZE_DAYS = 35;
/** A saved week younger than that is recomputed when it is older than this. */
const STALE_MS = 6 * 3_600_000;

/**
 * Reads one week from the database and the booking views. About 11 small queries: the week's
 * reply-time rows (~3,000 at 100 chats a day), referrals, the chats' types, tied bookings with
 * their payments, booked-not-linked marks, booking coverage, and a week of ad insight rows.
 */
export async function computeWeek(week: string): Promise<WeekStats> {
  const { from, to, firstDay, lastDay } = weekWindow(week);
  const [obligations, adContacts, linkedRows, notLinked, coverage, adDaily, platformDaily] = await Promise.all([
    prisma.slaObligation.findMany({
      where: { openedAt: { gte: from, lt: to } },
      select: { conversationId: true, kind: true, openedAt: true, closedAt: true, closeReason: true, responder: true, respondingUserId: true, businessSeconds: true, breached: true },
    }),
    prisma.metaReferral.findMany({ where: { receivedAt: { gte: from, lt: to }, adId: { not: null } }, distinct: ["contactId"], select: { contactId: true } }),
    prisma.$queryRaw<Array<{ id: string; createdAt: Date; adId: string | null; conversationId: string }>>`
      SELECT b.id, b."createdAt", a."lastTouchAdId" AS "adId", a."conversationId" FROM meta.booking_bookings b JOIN meta.booking_attributions a ON a."bookingId" = b.id
      WHERE b."isArchived" = false AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])
        AND b."createdAt" >= ${from} AND b."createdAt" < ${to}`,
    bookedNotLinkedRows(from, to),
    bookingChatCoverage(from, to),
    prisma.metaAdInsightDaily.findMany({ where: { date: { gte: firstDay, lte: lastDay } }, select: { adId: true, spend: true, messagingStarted: true } }),
    prisma.metaAdInsightPlatformDaily.findMany({ where: { date: { gte: firstDay, lte: lastDay } }, select: { adId: true, platform: true, spend: true, messagingStarted: true } }),
  ]);
  const ids = linkedRows.map((b) => b.id);
  const inquiryIds = obligations.filter((o) => o.kind === "first").map((o) => o.conversationId);
  const chatIds = Array.from(new Set([...inquiryIds, ...linkedRows.map((b) => b.conversationId)]));
  const [payments, kinds, chats] = await Promise.all([
    paymentsForBookings(ids),
    bookingCustomerTypes(ids).catch(() => new Map<string, "new" | "repeat">()),
    chatIds.length ? prisma.conversation.findMany({ where: { id: { in: chatIds } }, select: { id: true, customerType: true, leadStage: true } }) : Promise.resolve([]),
  ]);
  const chatType = new Map(chats.map((c) => [c.id, c.customerType]));
  return buildWeek({
    week,
    from,
    obligations,
    chatInfo: new Map(chats.map((c) => [c.id, { customerType: c.customerType, booked: c.leadStage === "booked" }])),
    adChats: adContacts.length,
    // Repeat when the booking app sees an earlier booking, or the chat is a known repeat customer.
    linked: linkedRows.map((b) => ({
      at: b.createdAt,
      adId: b.adId,
      kind: kinds.get(b.id) === "repeat" || chatType.get(b.conversationId) === "repeat" ? ("repeat" as const) : ("new" as const),
      paid: netPaid(payments.filter((p) => p.bookingId === b.id)),
    })),
    notLinked,
    bookingsNoChat: Math.max(0, coverage.bookings - coverage.tied - coverage.noChat),
    adDaily: adDaily.map((r) => ({ adId: r.adId, spend: Number(r.spend), leads: r.messagingStarted })),
    platformDaily: platformDaily.map((r) => ({ adId: r.adId, platform: r.platform, spend: Number(r.spend), leads: r.messagingStarted })),
  });
}

/** Saved week if it is final or fresh enough, else computed now and saved (one upsert). */
export async function getWeek(week: string, now = new Date()): Promise<WeekStats> {
  const saved = await prisma.weeklyDigest.findUnique({ where: { week: new Date(`${week}T00:00:00Z`) } });
  const ended = weekWindow(week).to.getTime();
  if (saved) {
    // Older weeks keep their last save: chats are deleted after 90 days, so recomputing would undercount.
    const final = now.getTime() >= ended + FREEZE_DAYS * DAY;
    if (final || now.getTime() - saved.computedAt.getTime() < STALE_MS) return saved.stats as unknown as WeekStats;
  }
  return saveWeek(week);
}

export async function saveWeek(week: string): Promise<WeekStats> {
  const stats = await computeWeek(week);
  const json = stats as unknown as Prisma.InputJsonValue;
  const key = new Date(`${week}T00:00:00Z`);
  await prisma.weeklyDigest.upsert({ where: { week: key }, create: { week: key, stats: json }, update: { stats: json, computedAt: new Date() } });
  return stats;
}

/** Monday cron: (re)saves the last 5 complete weeks, so late links and Meta's corrections land. */
export async function saveRecentWeeks(now = new Date(), count = 5): Promise<string[]> {
  const last = lastCompleteWeek(now);
  const weeks = Array.from({ length: count }, (_, k) => addWeeks(last, -k));
  for (const w of weeks) await saveWeek(w);
  return weeks;
}

/** First week with any reply-time data (the page doesn't go back further). */
export async function firstWeek(): Promise<string | null> {
  const first = await prisma.slaObligation.findFirst({ orderBy: { openedAt: "asc" }, select: { openedAt: true } });
  return first ? weekOf(first.openedAt) : null;
}
