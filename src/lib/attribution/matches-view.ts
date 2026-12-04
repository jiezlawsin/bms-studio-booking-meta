import { prisma } from "@/lib/prisma";
import { bookingBriefs, bookingsWithoutChat, type QueueBooking } from "@/lib/booking-read";
import { bookedNoBookingRows, chatsSince } from "./booked-chats";
import { SIGNAL_LABEL, type Signal } from "./matcher";

const label = (s: string) => SIGNAL_LABEL[s as Signal] ?? s;

/** Data for the Booking matches page: suggestions to confirm, and recent automatic ties to check. */
export async function matchesPageData() {
  const [suggestions, autoTies, lastScan, earliestMessage] = await Promise.all([
    prisma.bookingMatchSuggestion.findMany({ orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: 150 }),
    prisma.bookingAttribution.findMany({
      where: { method: { in: ["auto_match", "booking_link"] }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.bookingMatchScan.findFirst({ orderBy: { scannedAt: "desc" }, select: { scannedAt: true } }),
    prisma.message.findFirst({ orderBy: { sentAt: "asc" }, select: { sentAt: true } }),
  ]);
  const convIds = Array.from(new Set([...suggestions.map((s) => s.conversationId), ...autoTies.map((a) => a.conversationId)]));
  const [convs, briefs] = await Promise.all([
    convIds.length ? prisma.conversation.findMany({ where: { id: { in: convIds } }, select: { id: true, platform: true, lastMessageAt: true, contactId: true, contact: { select: { name: true, username: true, photoPath: true } } } }) : [],
    bookingBriefs(Array.from(new Set([...suggestions.map((s) => s.bookingId), ...autoTies.map((a) => a.bookingId)]))),
  ]);
  const conv = new Map(convs.map((c) => [c.id, c]));
  const booking = new Map(briefs.map((b) => [b.id, b]));
  const chat = (id: string) => {
    const c = conv.get(id);
    return c ? { id, platform: c.platform, contactId: c.contactId, hasPhoto: !!c.contact.photoPath, name: c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer"), lastMessageAt: c.lastMessageAt } : null;
  };

  const groups = new Map<string, { booking: NonNullable<ReturnType<typeof booking.get>>; candidates: Array<{ id: string; score: number; signals: string[]; chat: NonNullable<ReturnType<typeof chat>> }> }>();
  for (const s of suggestions) {
    const b = booking.get(s.bookingId);
    const c = chat(s.conversationId);
    if (!b || !c) continue;
    const g = groups.get(b.id) ?? { booking: b, candidates: [] };
    g.candidates.push({ id: s.id, score: s.score, signals: s.signals.map(label), chat: c });
    groups.set(b.id, g);
  }
  return {
    toConfirm: Array.from(groups.values()).sort((a, b) => new Date(b.booking.createdAt).getTime() - new Date(a.booking.createdAt).getTime()),
    autoTies: autoTies
      .map((a) => ({ bookingId: a.bookingId, method: a.method, reason: a.reason, createdAt: a.createdAt, booking: booking.get(a.bookingId) ?? null, chat: chat(a.conversationId), adId: a.lastTouchAdId }))
      .filter((a) => a.booking && a.chat),
    lastScanAt: lastScan?.scannedAt ?? null,
    chatsSince: earliestMessage?.sentAt ?? null,
  };
}

export type MatchesPageData = Awaited<ReturnType<typeof matchesPageData>>;

const briefOf = (b: QueueBooking) => ({
  id: b.id,
  referenceCode: b.referenceCode,
  clientName: b.clientName,
  packageName: b.packageName,
  sessionDate: b.sessionDate,
  createdAt: b.createdAt,
  amountPaid: b.amountPaid,
  status: b.status,
});

/**
 * The two "to match" lists. Booked, no booking: chats marked booked (label or staff) with no
 * booking tied, with up to 3 suggested bookings each. Bookings, no chat: counted bookings since
 * the first chat here with no chat tied and not marked "not from a chat", with suggested chats.
 * About 6 queries plus one filtered scan of the bookings view.
 */
export async function matchQueuesData() {
  const since = await chatsSince();
  const [booked, noChat] = await Promise.all([bookedNoBookingRows(150), since ? bookingsWithoutChat(since, 150) : Promise.resolve({ rows: [] as QueueBooking[], total: 0 })]);
  const [convs, chatSugg, bookingSugg] = await Promise.all([
    booked.ids.length
      ? prisma.conversation.findMany({
          where: { id: { in: booked.ids } },
          select: { id: true, platform: true, contactId: true, createdAt: true, lastMessageAt: true, isImported: true, bookedMark: true, bookedMarkAt: true, contact: { select: { name: true, username: true, photoPath: true } } },
        })
      : [],
    booked.ids.length ? prisma.bookingMatchSuggestion.findMany({ where: { conversationId: { in: booked.ids } }, orderBy: { score: "desc" } }) : [],
    noChat.rows.length ? prisma.bookingMatchSuggestion.findMany({ where: { bookingId: { in: noChat.rows.map((b) => b.id) } }, orderBy: { score: "desc" } }) : [],
  ]);
  const suggChatIds = Array.from(new Set(bookingSugg.map((s) => s.conversationId)));
  const [suggChats, suggBookings, refs] = await Promise.all([
    suggChatIds.length ? prisma.conversation.findMany({ where: { id: { in: suggChatIds } }, select: { id: true, platform: true, contactId: true, lastMessageAt: true, contact: { select: { name: true, username: true, photoPath: true } } } }) : [],
    bookingBriefsWithPaid(Array.from(new Set(chatSugg.map((s) => s.bookingId)))),
    // Whether each chat came from an ad (for the chip), one grouped query.
    prisma.metaReferral.findMany({
      where: { contactId: { in: convs.map((c) => c.contactId) }, adId: { not: null } },
      select: { contactId: true },
      distinct: ["contactId"],
    }),
  ]);
  const fromAd = new Set(refs.map((r) => r.contactId));
  const order = new Map(booked.ids.map((id, i) => [id, i]));
  const chatName = (c: { name: string | null; username: string | null }) => c.name ?? (c.username ? `@${c.username}` : "Unknown customer");
  const bookingById = new Map(suggBookings.map((b) => [b.id, b]));
  const chatById = new Map(suggChats.map((c) => [c.id, c]));
  return {
    since,
    bookedNoBooking: {
      total: booked.total,
      rows: convs
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .map((c) => ({
          chat: { id: c.id, platform: c.platform, contactId: c.contactId, hasPhoto: !!c.contact.photoPath, name: chatName(c.contact) },
          mark: c.bookedMark ?? "staff",
          markedAt: c.bookedMarkAt,
          firstAt: c.createdAt,
          lastAt: c.lastMessageAt,
          imported: c.isImported,
          fromAd: fromAd.has(c.contactId),
          candidates: chatSugg
            .filter((s) => s.conversationId === c.id && bookingById.has(s.bookingId))
            .slice(0, 3)
            .map((s) => ({ bookingId: s.bookingId, score: s.score, signals: s.signals.map(label), booking: bookingById.get(s.bookingId)! })),
        })),
    },
    bookingsNoChat: {
      total: noChat.total,
      rows: noChat.rows.map((b) => ({
        booking: briefOf(b),
        candidates: bookingSugg
          .filter((s) => s.bookingId === b.id && chatById.has(s.conversationId))
          .slice(0, 3)
          .map((s) => {
            const c = chatById.get(s.conversationId)!;
            return { conversationId: s.conversationId, score: s.score, signals: s.signals.map(label), chat: { id: c.id, platform: c.platform, contactId: c.contactId, hasPhoto: !!c.contact.photoPath, name: chatName(c.contact), lastMessageAt: c.lastMessageAt } };
          }),
      })),
    },
  };
}

export type MatchQueuesData = Awaited<ReturnType<typeof matchQueuesData>>;

async function bookingBriefsWithPaid(ids: string[]) {
  if (!ids.length) return [];
  const rows = await prisma.$queryRaw<QueueBooking[]>`
    SELECT id, "referenceCode", "clientName", "clientEmail", "clientPhone", "packageName", "sessionDate", "createdAt", status::text AS status, "amountPaid"::text AS "amountPaid"
    FROM meta.booking_bookings WHERE id = ANY(${ids}::text[])`;
  return rows.map(briefOf);
}
