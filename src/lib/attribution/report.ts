import { prisma } from "@/lib/prisma";
import { bookingCustomerTypes, bookingIdsCreatedBetween, paymentsForBookings } from "@/lib/booking-read";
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
  /**
   * New vs repeat (src/lib/customers/customer-type.ts), following the platform filter. Chats use
   * each chat's current customer type (unknown = not known yet or an unconfirmed name match);
   * bookings use the booking app: repeat when the customer had an earlier counted booking.
   */
  customers: { chats: { new: number; repeat: number; unknown: number }; bookings: { new: number; repeat: number }; paid: { new: number; repeat: number }; repeatBooked: number };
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

  const typeOf = new Map(
    allContacts.length
      ? (await prisma.conversation.findMany({ where: { contactId: { in: allContacts } }, select: { contactId: true, customerType: true } })).map((c) => [c.contactId, c.customerType])
      : [],
  );

  const attributions = bookingIds.length
    ? await prisma.bookingAttribution.findMany({ where: { bookingId: { in: bookingIds } }, select: { bookingId: true, conversationId: true, lastTouchAdId: true, confidence: true } })
    : [];
  const payments = await paymentsForBookings(attributions.map((a) => a.bookingId));
  const paidByBooking = new Map<string, number>();
  for (const id of attributions.map((a) => a.bookingId)) paidByBooking.set(id, netPaid(payments.filter((p) => p.bookingId === id)));

  const bookingType = await bookingCustomerTypes(attributions.map((a) => a.bookingId)).catch(() => new Map<string, "new" | "repeat">());
  const conversationContact = new Map(
    attributions.length
      ? (await prisma.conversation.findMany({ where: { id: { in: attributions.map((a) => a.conversationId) } }, select: { id: true, contactId: true } })).map((c) => [c.id, c.contactId])
      : [],
  );
  const customers = { chats: { new: 0, repeat: 0, unknown: 0 }, bookings: { new: 0, repeat: 0 }, paid: { new: 0, repeat: 0 }, repeatBooked: 0 };
  const bookings = new Map<string, { count: number; paid: number }>();
  const newBookings = new Map<string, number>();
  for (const a of attributions) {
    const c = camp(a.lastTouchAdId);
    const cur = bookings.get(c) ?? { count: 0, paid: 0 };
    const k = w(a.lastTouchAdId);
    const paid = k * (paidByBooking.get(a.bookingId) ?? 0);
    bookings.set(c, { count: cur.count + k, paid: cur.paid + paid });
    if (a.lastTouchAdId === null) continue;
    const kind = bookingType.get(a.bookingId) ?? "new";
    customers.bookings[kind] += k;
    customers.paid[kind] += paid;
    if (kind === "new") newBookings.set(c, (newBookings.get(c) ?? 0) + k);
    // Bookings by chats that were already tagged repeat (for "repeat customers book at X%").
    const contact = conversationContact.get(a.conversationId);
    if (contact && typeOf.get(contact) === "repeat") customers.repeatBooked += k;
  }

  const sumW = (entries: Array<[string, string | null]>) => entries.reduce((n, [, adId]) => n + w(adId), 0);
  const chats = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, sumW(Array.from(v.entries()))]));
  const qualified = new Map(Array.from(contactsByCampaign.entries()).map(([k, v]) => [k, sumW(Array.from(v.entries()).filter(([id]) => qualifiedContacts.has(id)))]));
  const repeatChats = new Map<string, number>();
  const knownChats = new Map<string, number>();
  contactsByCampaign.forEach((m, campaign) => {
    m.forEach((adId, contactId) => {
      const k = w(adId);
      const t = typeOf.get(contactId);
      if (t === "new" || t === "repeat") {
        customers.chats[t] += k;
        knownChats.set(campaign, (knownChats.get(campaign) ?? 0) + k);
        if (t === "repeat") repeatChats.set(campaign, (repeatChats.get(campaign) ?? 0) + k);
      } else customers.chats.unknown += k;
    });
  });
  const adAttributions = attributions.map((a) => ({ adId: a.lastTouchAdId, paid: paidByBooking.get(a.bookingId) ?? 0 }));
  return {
    rows: buildFunnel({ chats, qualified, bookings, spend: spendByCampaign, names: campaignNames, repeatChats, knownChats, newBookings }),
    customers,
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
