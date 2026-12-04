import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookingsToMatch, socialHandlesFor, type MatchableBooking } from "@/lib/booking-read";
import { decideMatch, MATCH_WINDOW_DAYS, nameTokens, SIGNAL_LABEL, type MatchCandidate, type Signal } from "./matcher";
import { planAttribution } from "./rules";
import { SYSTEM_USER_ID } from "./booking-link-server";
import { applyLeadTrigger } from "@/lib/leads/server";
import { customerTypeDue } from "@/lib/customers/server";

const DAY = 86_400_000;
/** Messages typed up to this long after booking still count ("booked! ref ABC123"). */
const AFTER_BOOKING_MS = 2 * DAY;

interface WindowRow {
  conversationId: string;
  name: string | null;
  username: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  lastBefore: Date | null;
  typedEmail: boolean;
  typedPhone: boolean;
  typedRef: boolean;
}

/**
 * Chats that could be this booking's: ones where the customer wrote in the 30 days before it (or
 * up to 2 days after, for typed details) and either typed the booking's email/phone/reference or
 * has a name sharing a word with the booking's name or social answer; plus chats whose staff-linked
 * email/phone is the booking's (any time: repeat customers). One window scan per booking.
 */
async function candidatesFor(b: MatchableBooking, handles: string[]): Promise<MatchCandidate[]> {
  const from = new Date(b.createdAt.getTime() - MATCH_WINDOW_DAYS * DAY);
  const to = new Date(b.createdAt.getTime() + AFTER_BOOKING_MS);
  const email = (b.clientEmail ?? "").trim().toLowerCase();
  const phone = (b.clientPhone ?? "").replace(/\D/g, "").slice(-10);
  const ref = (b.referenceCode ?? "").toLowerCase();
  const tokens = Array.from(new Set([...nameTokens(b.clientName), ...handles.flatMap((h) => nameTokens(h))])).filter((t) => t.length >= 3);
  const rows = await prisma.$queryRaw<WindowRow[]>`
    SELECT m."conversationId", ct.name, ct.username, ct."customerEmail", ct."customerPhone",
           max(m."sentAt") FILTER (WHERE m."sentAt" <= ${b.createdAt}) AS "lastBefore",
           bool_or(${email}::text <> '' AND position(${email}::text in lower(m.text)) > 0) AS "typedEmail",
           bool_or(length(${phone}::text) = 10 AND position(${phone}::text in regexp_replace(m.text, '\\D', '', 'g')) > 0) AS "typedPhone",
           bool_or(${ref}::text <> '' AND position(${ref}::text in lower(m.text)) > 0) AS "typedRef"
    FROM meta.messages m
    JOIN meta.conversations c ON c.id = m."conversationId"
    JOIN meta.contacts ct ON ct.id = c."contactId"
    WHERE m.sender = 'customer' AND m.text IS NOT NULL AND m."sentAt" >= ${from} AND m."sentAt" <= ${to}
    GROUP BY m."conversationId", ct.id
    HAVING bool_or(${email}::text <> '' AND position(${email}::text in lower(m.text)) > 0)
        OR bool_or(length(${phone}::text) = 10 AND position(${phone}::text in regexp_replace(m.text, '\\D', '', 'g')) > 0)
        OR bool_or(${ref}::text <> '' AND position(${ref}::text in lower(m.text)) > 0)
        OR EXISTS (SELECT 1 FROM unnest(${tokens}::text[]) t
                   WHERE position(t in lower(coalesce(ct.name, ''))) > 0 OR position(t in lower(coalesce(ct.username, ''))) > 0)
    LIMIT 200`;
  const linked = await prisma.$queryRaw<WindowRow[]>`
    SELECT c.id AS "conversationId", ct.name, ct.username, ct."customerEmail", ct."customerPhone",
           NULL::timestamp AS "lastBefore", false AS "typedEmail", false AS "typedPhone", false AS "typedRef"
    FROM meta.contacts ct JOIN meta.conversations c ON c."contactId" = ct.id
    WHERE (${email}::text <> '' AND lower(ct."customerEmail") = ${email}::text)
       OR (length(${phone}::text) = 10 AND right(regexp_replace(coalesce(ct."customerPhone", ''), '\\D', '', 'g'), 10) = ${phone}::text)
    LIMIT 20`;
  const byId = new Map<string, WindowRow>();
  for (const r of [...linked, ...rows]) byId.set(r.conversationId, r);
  return Array.from(byId.values()).map((r) => ({
    conversationId: r.conversationId,
    contactName: r.name,
    username: r.username,
    linkedEmail: r.customerEmail,
    linkedPhone: r.customerPhone,
    typedEmail: !!r.typedEmail,
    typedPhone: !!r.typedPhone,
    typedReference: !!r.typedRef,
    lastCustomerMessageBefore: r.lastBefore,
  }));
}

/** Records an automatic tie (undo = Remove in the chat, which stops it coming back). Used by both match finders. */
export async function autoTie(b: MatchableBooking, conversationId: string, signals: Signal[]): Promise<boolean> {
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { contactId: true } });
  if (!conv) return false;
  const referrals = await prisma.metaReferral.findMany({ where: { contactId: conv.contactId }, select: { adId: true, receivedAt: true } });
  const plan = planAttribution(referrals, b.createdAt);
  try {
    await prisma.$transaction([
      prisma.bookingAttribution.create({
        data: {
          bookingId: b.id,
          conversationId,
          method: "auto_match",
          confidence: "matched",
          firstTouchAdId: plan.firstTouchAdId,
          lastTouchAdId: plan.lastTouchAdId,
          reason: signals.map((s) => SIGNAL_LABEL[s]).join("; "),
          byUserId: SYSTEM_USER_ID,
          byUserName: "Match finder",
        },
      }),
      prisma.bookingMatchSuggestion.deleteMany({ where: { bookingId: b.id } }),
      prisma.conversationEvent.create({
        data: { conversationId, type: "attributed", actorName: "Match finder", after: { bookingRef: b.referenceCode, method: "auto_match", adId: plan.lastTouchAdId, signals } },
      }),
    ]);
    await applyLeadTrigger(conversationId, { kind: "booking_tied" });
    await customerTypeDue([conversationId]);
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false; // tied meanwhile
    throw e;
  }
}

export interface MatchRunResult {
  scanned: number;
  autoTied: number;
  suggested: number;
  more: boolean;
}

/**
 * One match-finder pass over bookings made since `since` (newest first, `limit` per pass). Chats
 * only exist from the inbox go-live and 90-day retention, so older bookings rarely match.
 */
export async function runMatchFinder(since: Date, limit = 25): Promise<MatchRunResult> {
  const bookings = await bookingsToMatch(since, limit);
  const handles = await socialHandlesFor(bookings.map((b) => b.id));
  const dismissals = bookings.length
    ? await prisma.bookingAttributionDismissal.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) } }, select: { bookingId: true, conversationId: true } })
    : [];
  let autoTied = 0;
  let suggested = 0;
  for (const b of bookings) {
    const dismissed = new Set(dismissals.filter((d) => d.bookingId === b.id).map((d) => d.conversationId));
    const bk = { ...b, socialHandles: handles.get(b.id) ?? [] };
    const decision = decideMatch(bk, await candidatesFor(b, bk.socialHandles), dismissed);
    if (decision.kind === "auto" && (await autoTie(b, decision.match.conversationId, decision.match.signals))) autoTied++;
    else if (decision.kind === "suggest") {
      await prisma.$transaction([
        prisma.bookingMatchSuggestion.deleteMany({ where: { bookingId: b.id, conversationId: { notIn: decision.matches.map((m) => m.conversationId) } } }),
        ...decision.matches.map((m) =>
          prisma.bookingMatchSuggestion.upsert({
            where: { bookingId_conversationId: { bookingId: b.id, conversationId: m.conversationId } },
            create: { bookingId: b.id, conversationId: m.conversationId, score: m.score, signals: m.signals },
            update: { score: m.score, signals: m.signals },
          }),
        ),
      ]);
      suggested++;
    }
    await prisma.bookingMatchScan.upsert({ where: { bookingId: b.id }, create: { bookingId: b.id, bookingCreatedAt: b.createdAt }, update: { scannedAt: new Date() } });
  }
  return { scanned: bookings.length, autoTied, suggested, more: bookings.length === limit };
}
