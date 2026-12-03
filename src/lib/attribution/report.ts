import { prisma } from "@/lib/prisma";
import { bookingIdsCreatedBetween, paymentsForBookings } from "@/lib/booking-read";
import { netPaid } from "./rules";
import { buildFunnel, type FunnelRow } from "./funnel";

const QUALIFIED_TAG = "Qualified";

export interface FunnelReport {
  rows: FunnelRow[];
  bookingsInPeriod: number;
  attributed: number;
  verified: number;
  matched: number;
}

/**
 * Ads → chats → qualified → bookings → paid revenue, per campaign, for bookings created and ad
 * chats received in [from, to). Bookings count toward their last-touch ad. Revenue is received
 * payments minus refunds from the booking app (the financial source of truth); spend is Meta's.
 * A handful of small queries; runs only when the Ads page is opened.
 */
export async function loadFunnel(from: Date, to: Date, spendByCampaign: Map<string, number>, campaignNames: Map<string, string>): Promise<FunnelReport> {
  const [referrals, bookingIds, ads] = await Promise.all([
    prisma.metaReferral.findMany({ where: { receivedAt: { gte: from, lt: to }, adId: { not: null } }, select: { adId: true, contactId: true } }),
    bookingIdsCreatedBetween(from, to),
    prisma.metaAd.findMany({ select: { id: true, campaignId: true } }),
  ]);
  const campaignOfAd = new Map(ads.map((a) => [a.id, a.campaignId ?? "unknown"]));
  const camp = (adId: string | null) => (adId ? campaignOfAd.get(adId) ?? "unknown" : "manual");

  // Distinct customers per campaign (one customer clicking twice is one chat).
  const contactsByCampaign = new Map<string, Set<string>>();
  for (const r of referrals) {
    const c = camp(r.adId);
    if (!contactsByCampaign.has(c)) contactsByCampaign.set(c, new Set());
    contactsByCampaign.get(c)!.add(r.contactId);
  }
  const allContacts = Array.from(new Set(referrals.map((r) => r.contactId)));
  const qualifiedContacts = allContacts.length
    ? new Set(
        (
          await prisma.conversationTag.findMany({
            where: { tag: { name: QUALIFIED_TAG }, conversation: { contactId: { in: allContacts } } },
            select: { conversation: { select: { contactId: true } } },
          })
        ).map((t) => t.conversation.contactId),
      )
    : new Set<string>();

  const attributions = bookingIds.length
    ? await prisma.bookingAttribution.findMany({ where: { bookingId: { in: bookingIds } }, select: { bookingId: true, lastTouchAdId: true, confidence: true } })
    : [];
  const payments = await paymentsForBookings(attributions.map((a) => a.bookingId));
  const paidByBooking = new Map<string, number>();
  for (const id of attributions.map((a) => a.bookingId)) paidByBooking.set(id, netPaid(payments.filter((p) => p.bookingId === id)));

  const bookings = new Map<string, { count: number; paid: number }>();
  for (const a of attributions) {
    const c = camp(a.lastTouchAdId);
    const cur = bookings.get(c) ?? { count: 0, paid: 0 };
    bookings.set(c, { count: cur.count + 1, paid: cur.paid + (paidByBooking.get(a.bookingId) ?? 0) });
  }

  const chats = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, v.size]));
  const qualified = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, Array.from(v).filter((id) => qualifiedContacts.has(id)).length]));
  return {
    rows: buildFunnel({ chats, qualified, bookings, spend: spendByCampaign, names: campaignNames }),
    bookingsInPeriod: bookingIds.length,
    attributed: attributions.length,
    verified: attributions.filter((a) => a.confidence === "verified").length,
    matched: attributions.filter((a) => a.confidence === "matched").length,
  };
}
