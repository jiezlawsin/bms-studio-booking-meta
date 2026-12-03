import { prisma } from "@/lib/prisma";
import { bookingBriefs } from "@/lib/booking-read";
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
