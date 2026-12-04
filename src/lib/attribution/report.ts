import { prisma } from "@/lib/prisma";
import { bookingIdsCreatedBetween, paymentsForBookings } from "@/lib/booking-read";
import { netPaid } from "./rules";
import { buildFunnel, type FunnelRow } from "./funnel";
import { pick, splitByAd, type Shares } from "@/lib/meta/platform-split";
import type { PlatformGroup } from "@/lib/meta/ads-map";

const QUALIFIED_TAG = "Qualified";

export interface FunnelReport {
  rows: FunnelRow[];
  bookingsInPeriod: number;
  attributed: number;
  verified: number;
  matched: number;
  /** Ad chats, bookings and paid revenue split across placements (estimates, see platform-split.ts). */
  byPlatform: { chats: Shares & { unsplit: number }; bookings: Shares & { unsplit: number }; paid: Shares & { unsplit: number } };
}

/**
 * Ads → chats → qualified → bookings → paid revenue, per campaign, for bookings created and ad
 * chats received in [from, to). Bookings count toward their last-touch ad. Revenue is received
 * payments minus refunds from the booking app (the financial source of truth); spend is Meta's.
 * A handful of small queries; runs only when the Ads page is opened.
 */
export async function loadFunnel(
  from: Date,
  to: Date,
  spendByCampaign: Map<string, number>,
  campaignNames: Map<string, string>,
  split: { shares: Map<string, Shares>; platform: PlatformGroup | "all" } = { shares: new Map(), platform: "all" },
): Promise<FunnelReport> {
  const [referrals, bookingIds, ads] = await Promise.all([
    prisma.metaReferral.findMany({ where: { receivedAt: { gte: from, lt: to }, adId: { not: null } }, select: { adId: true, contactId: true } }),
    bookingIdsCreatedBetween(from, to),
    prisma.metaAd.findMany({ select: { id: true, campaignId: true } }),
  ]);
  const campaignOfAd = new Map(ads.map((a) => [a.id, a.campaignId ?? "unknown"]));
  const camp = (adId: string | null) => (adId ? campaignOfAd.get(adId) ?? "unknown" : "manual");

  // Distinct customers per campaign (one customer clicking twice is one chat), with the ad they
  // first came from in that campaign (for the placement split).
  const contactsByCampaign = new Map<string, Map<string, string | null>>();
  for (const r of referrals) {
    const c = camp(r.adId);
    if (!contactsByCampaign.has(c)) contactsByCampaign.set(c, new Map());
    const m = contactsByCampaign.get(c)!;
    if (!m.has(r.contactId)) m.set(r.contactId, r.adId);
  }
  const w = (adId: string | null) => pick(1, adId ? split.shares.get(adId) : undefined, split.platform);
  const allContacts = Array.from(new Set(referrals.map((r) => r.contactId)));
  const chatItems = Array.from(contactsByCampaign.values()).flatMap((m) => Array.from(m.values()).map((adId) => ({ adId })));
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
    const k = w(a.lastTouchAdId);
    bookings.set(c, { count: cur.count + k, paid: cur.paid + k * (paidByBooking.get(a.bookingId) ?? 0) });
  }

  const sumW = (entries: Array<[string, string | null]>) => entries.reduce((n, [, adId]) => n + w(adId), 0);
  const chats = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, sumW(Array.from(v.entries()))]));
  const qualified = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, sumW(Array.from(v.entries()).filter(([id]) => qualifiedContacts.has(id)))]));
  const adAttributions = attributions.map((a) => ({ adId: a.lastTouchAdId, paid: paidByBooking.get(a.bookingId) ?? 0 }));
  return {
    rows: buildFunnel({ chats, qualified, bookings, spend: spendByCampaign, names: campaignNames }),
    bookingsInPeriod: bookingIds.length,
    attributed: attributions.length,
    verified: attributions.filter((a) => a.confidence === "verified").length,
    matched: attributions.filter((a) => a.confidence === "matched").length,
    byPlatform: {
      chats: splitByAd(chatItems, split.shares, () => 1),
      bookings: splitByAd(adAttributions, split.shares, () => 1),
      paid: splitByAd(adAttributions, split.shares, (a) => a.paid),
    },
  };
}
