import type { Session } from "next-auth";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookingBriefs, bookingChatCoverage, bookingsForBookedChat, bookingsWithoutChat, COUNTED_BOOKING_STATUSES, paymentsForBookings, socialHandlesFor } from "@/lib/booking-read";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { applyLeadTrigger, leadAfterUntie } from "@/lib/leads/server";
import { refreshCustomerTypes } from "@/lib/customers/server";
import { BOOKED_WINDOW_AFTER_DAYS, BOOKED_WINDOW_BEFORE_DAYS, chatClues, decideBookedChat, type BookedChat, type NoChatReason } from "./booked-match";
import { autoTie } from "./matcher-server";
import { netPaid, planAttribution } from "./rules";

const DAY = 86_400_000;
/** A booked chat is looked at again daily for this long after it was marked (its booking may come later). */
const RECHECK_DAYS = 45;

/** Booked chats with no booking tied (staff said Not booked = gone). SQL, since there's no Prisma relation to booking_attributions. */
const NO_TIE = Prisma.sql`c."leadStage" = 'booked' AND c."bookedMarkDismissed" = false
  AND NOT EXISTS (SELECT 1 FROM meta.booking_attributions a WHERE a."conversationId" = c.id)`;

/**
 * Looks for the booking of one booked chat: bookings made from 2 days before its first customer
 * message to 30 days after its last, sharing an email, phone, reference or name word. One strong
 * match = linked automatically (as "Match finder"); otherwise suggestions staff confirm on the
 * Booking matches page. Always stamps bookedMatchAt.
 */
export async function findBookingForChat(conversationId: string): Promise<"linked" | "suggested" | "none"> {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, contact: { select: { name: true, username: true, customerEmail: true, customerPhone: true } } },
  });
  if (!conv) return "none";
  const msgs = await prisma.message.findMany({ where: { conversationId, sender: "customer" }, orderBy: { sentAt: "desc" }, take: 300, select: { text: true, sentAt: true } });
  const stamp = () => prisma.conversation.update({ where: { id: conversationId }, data: { bookedMatchAt: new Date() } });
  if (!msgs.length) {
    await stamp();
    return "none";
  }
  const times = msgs.map((m) => m.sentAt);
  const first = Math.min(...times.map((t) => t.getTime()));
  const last = Math.max(...times.map((t) => t.getTime()));
  const chat: BookedChat = {
    conversationId,
    contactName: conv.contact.name,
    username: conv.contact.username,
    linkedEmail: conv.contact.customerEmail,
    linkedPhone: conv.contact.customerPhone,
    customerMessageTimes: times,
    clues: chatClues(msgs.map((m) => m.text), conv.contact.name, conv.contact.username),
  };
  const from = new Date(first - BOOKED_WINDOW_BEFORE_DAYS * DAY);
  const to = new Date(Math.min(Date.now(), last + BOOKED_WINDOW_AFTER_DAYS * DAY));
  const rows = await bookingsForBookedChat(from, to, chat.clues, { email: conv.contact.customerEmail, phone: conv.contact.customerPhone });
  const handles = await socialHandlesFor(rows.map((b) => b.id));
  const bookings = rows.map((b) => ({ ...b, socialHandles: handles.get(b.id) ?? [] }));
  const dismissed = new Set(
    (await prisma.bookingAttributionDismissal.findMany({ where: { conversationId }, select: { bookingId: true } })).map((d) => d.bookingId),
  );
  const d = decideBookedChat(chat, bookings, dismissed);
  let out: "linked" | "suggested" | "none" = "none";
  if (d.kind === "auto") {
    const b = bookings.find((x) => x.id === d.match.bookingId)!;
    if (await autoTie(b, conversationId, d.match.signals)) out = "linked";
  } else if (d.kind === "suggest") {
    await prisma.$transaction(
      d.matches.map((m) =>
        prisma.bookingMatchSuggestion.upsert({
          where: { bookingId_conversationId: { bookingId: m.bookingId, conversationId } },
          create: { bookingId: m.bookingId, conversationId, score: m.score, signals: m.signals },
          update: { score: m.score, signals: m.signals },
        }),
      ),
    );
    out = "suggested";
  }
  await stamp();
  return out;
}

/**
 * One pass over booked chats with no booking that are due a look: never looked at, or marked in
 * the last 45 days and last looked at over a day ago. Run hourly by the match-finder cron (25 per
 * run) and right after an import.
 */
export async function runBookedChatMatcher(limit = 25): Promise<{ scanned: number; linked: number; suggested: number; more: boolean }> {
  const since = new Date(Date.now() - RECHECK_DAYS * DAY);
  const dayAgo = new Date(Date.now() - DAY);
  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM meta.conversations c
    WHERE ${NO_TIE}
      AND (c."bookedMatchAt" IS NULL OR (c."bookedMarkAt" >= ${since} AND c."bookedMatchAt" < ${dayAgo}))
    ORDER BY c."bookedMatchAt" ASC NULLS FIRST
    LIMIT ${limit}`;
  let linked = 0;
  let suggested = 0;
  for (const { id } of due) {
    const r = await findBookingForChat(id);
    if (r === "linked") linked++;
    if (r === "suggested") suggested++;
  }
  return { scanned: due.length, linked, suggested, more: due.length === limit };
}

type Result = { ok: true } | { ok: false; status: number; error: string };

/**
 * Staff link a booking and a chat from the Booking matches page (either list, or a search). Staff
 * are asserting it, so no email/phone guard; the ad comes from the chat's referrals before the
 * booking. Replaces the booking's earlier tie, and is audited on the chat.
 */
export async function linkByStaff(session: Session, conversationId: string, bookingId: string): Promise<Result> {
  const conversation = await prisma.conversation.findFirst({ where: { AND: [{ id: conversationId }, visibilityWhere(session)] }, select: { id: true, contactId: true } });
  if (!conversation) return { ok: false, status: 404, error: "Chat not found" };
  const [booking] = await bookingBriefs([bookingId]);
  if (!booking) return { ok: false, status: 404, error: "Booking not found" };
  const referrals = await prisma.metaReferral.findMany({ where: { contactId: conversation.contactId }, select: { adId: true, receivedAt: true } });
  const plan = planAttribution(referrals, new Date(booking.createdAt));
  const data = { conversationId, ...plan, reason: "Linked by staff on Booking matches", byUserId: session.user.id, byUserName: actorName(session) };
  const movedFrom = await prisma.$transaction(async (tx) => {
    const before = await tx.bookingAttribution.findUnique({ where: { bookingId } });
    await tx.bookingAttribution.upsert({ where: { bookingId }, create: { bookingId, ...data }, update: data });
    await tx.bookingMatchSuggestion.deleteMany({ where: { bookingId } });
    await tx.bookingAttributionDismissal.deleteMany({ where: { bookingId, conversationId } });
    await tx.bookingNoChat.deleteMany({ where: { bookingId } });
    await tx.conversationEvent.create({
      data: {
        conversationId,
        type: "attributed",
        actorUserId: session.user.id,
        actorName: actorName(session),
        before: before ? { conversationId: before.conversationId, method: before.method } : undefined,
        after: { bookingRef: booking.referenceCode, method: plan.method, adId: plan.lastTouchAdId, via: "matches_page" },
      },
    });
    return before && before.conversationId !== conversationId ? before.conversationId : null;
  });
  await applyLeadTrigger(conversationId, { kind: "booking_tied" });
  if (movedFrom) await leadAfterUntie(movedFrom);
  await refreshCustomerTypes(movedFrom ? [conversationId, movedFrom] : [conversationId]);
  return { ok: true };
}

/** Staff: this booking didn't come from a chat (off the list, counted under that source). */
export async function markNoChat(session: Session, bookingId: string, reason: NoChatReason): Promise<Result> {
  const [booking] = await bookingBriefs([bookingId]);
  if (!booking) return { ok: false, status: 404, error: "Booking not found" };
  await prisma.$transaction([
    prisma.bookingNoChat.upsert({
      where: { bookingId },
      create: { bookingId, reason, byUserId: session.user.id, byUserName: actorName(session) },
      update: { reason, byUserId: session.user.id, byUserName: actorName(session) },
    }),
    prisma.bookingMatchSuggestion.deleteMany({ where: { bookingId } }),
  ]);
  return { ok: true };
}

export async function undoNoChat(bookingId: string): Promise<void> {
  await prisma.bookingNoChat.deleteMany({ where: { bookingId } });
}

/** Earliest chat in the inbox: bookings before it can't have a chat here. */
export async function chatsSince(): Promise<Date | null> {
  const m = await prisma.message.findFirst({ orderBy: { sentAt: "asc" }, select: { sentAt: true } });
  return m?.sentAt ?? null;
}

/** Counts for the sidebar badge and the two tabs. Two count queries. */
export async function matchQueueCounts(): Promise<{ bookedNoBooking: number; bookingsNoChat: number }> {
  const since = await chatsSince();
  const [a, b] = await Promise.all([
    prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM meta.conversations c WHERE ${NO_TIE}`,
    since ? bookingsWithoutChat(since, 0) : Promise.resolve({ rows: [], total: 0 }),
  ]);
  return { bookedNoBooking: Number(a[0]?.n ?? 0), bookingsNoChat: b.total };
}

/** Booked chats with no booking, newest mark first (up to 150) and their total. */
export async function bookedNoBookingRows(limit = 150): Promise<{ ids: string[]; total: number }> {
  const [rows, count] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`SELECT c.id FROM meta.conversations c WHERE ${NO_TIE} ORDER BY c."bookedMarkAt" DESC NULLS LAST, c."lastMessageAt" DESC LIMIT ${limit}`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM meta.conversations c WHERE ${NO_TIE}`,
  ]);
  return { ids: rows.map((r) => r.id), total: Number(count[0]?.n ?? 0) };
}

/** Booked chats with no booking, marked in [from, to): the "not linked" part of booked counts. */
export async function bookedNotLinkedBetween(from: Date, to: Date): Promise<{ label: number; staff: number }> {
  const rows = await prisma.$queryRaw<{ mark: string | null; n: bigint }[]>`
    SELECT c."bookedMark" AS mark, count(*) AS n FROM meta.conversations c
    WHERE ${NO_TIE} AND coalesce(c."bookedMarkAt", c."leadStageAt") >= ${from} AND coalesce(c."bookedMarkAt", c."leadStageAt") < ${to}
    GROUP BY 1`;
  const n = (m: string) => Number(rows.find((r) => r.mark === m)?.n ?? 0);
  return { label: n("label"), staff: rows.reduce((s, r) => s + Number(r.n), 0) - n("label") };
}

/** Booked chats with no booking, marked in [from, to): when, and the chat's customer type (weekly digest). */
export async function bookedNotLinkedRows(from: Date, to: Date): Promise<Array<{ at: Date; customerType: string | null }>> {
  return prisma.$queryRaw<Array<{ at: Date; customerType: string | null }>>`
    SELECT coalesce(c."bookedMarkAt", c."leadStageAt") AS at, c."customerType" FROM meta.conversations c
    WHERE ${NO_TIE} AND coalesce(c."bookedMarkAt", c."leadStageAt") >= ${from} AND coalesce(c."bookedMarkAt", c."leadStageAt") < ${to}`;
}

export interface BookedFromChats {
  linked: number;
  /** net paid (received minus refunds) of linked bookings, from the booking app */
  linkedPaid: number;
  notLinked: { label: number; staff: number };
  /** counted bookings in the period: tied to a chat, marked not from a chat, still unknown */
  bookings: { bookings: number; tied: number; noChat: number };
}

/**
 * "Booked from chats" on the Ads page for [from, to): linked = counted bookings made in the period
 * that are tied to a chat (with their paid revenue); not linked = chats marked booked in the period
 * with no booking (no money, ever). Three small queries plus one scan of the bookings view.
 */
export async function bookedFromChats(from: Date, to: Date): Promise<BookedFromChats> {
  const [coverage, notLinked, tiedIds] = await Promise.all([
    bookingChatCoverage(from, to),
    bookedNotLinkedBetween(from, to),
    prisma.$queryRaw<{ id: string }[]>`
      SELECT b.id FROM meta.booking_bookings b JOIN meta.booking_attributions a ON a."bookingId" = b.id
      WHERE b."isArchived" = false AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])
        AND b."createdAt" >= ${from} AND b."createdAt" < ${to}`,
  ]);
  const payments = await paymentsForBookings(tiedIds.map((r) => r.id));
  return { linked: tiedIds.length, linkedPaid: netPaid(payments), notLinked, bookings: coverage };
}
