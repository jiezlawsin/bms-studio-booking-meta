import { prisma } from "@/lib/prisma";
import { paymentsForBookings } from "@/lib/booking-read";
import { bookingLinkUrl } from "@/lib/attribution/booking-link";
import { netPaid } from "@/lib/attribution/rules";
import { mentionsBookingLink } from "@/lib/leads/server";
import { bookingStep, type BookingStep } from "./booking-progress";

/**
 * Extra context for the inbox's right panel: where the booking link stands, and which campaign /
 * ad set / ad brought the customer (with that campaign's last-30-day numbers). A few small
 * indexed reads, only when a chat is opened.
 */

export interface BookingLinkState {
  code: string;
  url: string;
  /** First message carrying the link (ours or Business Suite). */
  sentAt: string | null;
  /** The booking that came through the link (method booking_link), newest first. */
  booking: { id: string; referenceCode: string; packageName: string; sessionDate: string; status: string; step: BookingStep; totalAmount: number; paid: number; madeAt: string; tiedAt: string } | null;
}

export interface AdChain {
  platform: "facebook" | "instagram";
  adId: string;
  adName: string | null;
  adsetName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  receivedAt: string;
  hasImage: boolean;
  /** Campaign numbers, last 30 days. Only for people allowed to see money (marketing.view). */
  stats: CampaignStats | null;
}

export interface CampaignStats {
  spend: number;
  /** Meta's "conversations started" count (same basis as the Ads page's cost per lead). */
  metaLeads: number;
  leads: number;
  booked: number;
  revenue: number;
}

type Booking = { id: string; referenceCode: string; status: string; packageName: string; sessionDate: Date | string; totalAmount: string; amountPaid: string; createdAt: Date | string };

export async function bookingLinkState(
  conversation: { id: string; bookingRef: string | null; messages: { direction: string; text: string | null; sentAt: Date }[] },
  bookings: Booking[],
  attributions: { bookingId: string; method: string; createdAt: Date }[],
): Promise<BookingLinkState | null> {
  if (!conversation.bookingRef) return null;
  const sent = conversation.messages.find((m) => m.direction === "outbound" && mentionsBookingLink(m.text, conversation.bookingRef));
  const viaLink = attributions.filter((a) => a.method === "booking_link").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  let booking: BookingLinkState["booking"] = null;
  const tie = viaLink[0];
  const b = tie ? bookings.find((x) => x.id === tie.bookingId) : undefined;
  if (tie && b) {
    const payments = await paymentsForBookings([b.id]).catch(() => []);
    const paid = payments.length ? netPaid(payments) : Number(b.amountPaid);
    const total = Number(b.totalAmount);
    booking = {
      id: b.id,
      referenceCode: b.referenceCode,
      packageName: b.packageName,
      sessionDate: new Date(b.sessionDate).toISOString(),
      status: b.status,
      step: bookingStep(b.status, paid, total),
      totalAmount: total,
      paid,
      madeAt: new Date(b.createdAt).toISOString(),
      tiedAt: tie.createdAt.toISOString(),
    };
  }
  return { code: conversation.bookingRef, url: bookingLinkUrl(process.env.NEXT_PUBLIC_BOOKING_APP_URL, conversation.bookingRef), sentAt: sent ? sent.sentAt.toISOString() : null, booking };
}

const statsCache = new Map<string, { at: number; stats: CampaignStats }>();

/** One campaign's last-30-day spend, ad chats, bookings and paid revenue (cached 10 minutes). */
export async function campaignStats(campaignId: string, now = new Date()): Promise<CampaignStats> {
  const hit = statsCache.get(campaignId);
  if (hit && now.getTime() - hit.at < 600_000) return hit.stats;
  const from = new Date(now.getTime() - 30 * 86_400_000);
  const ads = await prisma.metaAd.findMany({ where: { campaignId }, select: { id: true } });
  const adIds = ads.map((a) => a.id);
  const [spend, leads, ties] = await Promise.all([
    prisma.metaAdInsightDaily.aggregate({ where: { campaignId, date: { gte: from } }, _sum: { spend: true, messagingStarted: true } }),
    adIds.length ? prisma.metaReferral.findMany({ where: { adId: { in: adIds }, receivedAt: { gte: from } }, select: { contactId: true }, distinct: ["contactId"] }) : [],
    adIds.length ? prisma.bookingAttribution.findMany({ where: { lastTouchAdId: { in: adIds }, createdAt: { gte: from } }, select: { bookingId: true } }) : [],
  ]);
  const payments = await paymentsForBookings(ties.map((t) => t.bookingId)).catch(() => []);
  const stats = { spend: Number(spend._sum.spend ?? 0), metaLeads: spend._sum.messagingStarted ?? 0, leads: leads.length, booked: ties.length, revenue: payments.length ? netPaid(payments) : 0 };
  statsCache.set(campaignId, { at: now.getTime(), stats });
  return stats;
}

/** The ad that most recently brought this customer in, with its ad set and campaign. */
export async function latestAdChain(
  platform: "messenger" | "instagram",
  referrals: { adId: string | null; receivedAt: Date }[],
  withStats: boolean,
): Promise<AdChain | null> {
  const r = referrals.find((x) => x.adId);
  if (!r?.adId) return null;
  const ad = await prisma.metaAd.findUnique({ where: { id: r.adId }, select: { id: true, name: true, adsetId: true, campaignId: true, imagePath: true, thumbnailUrl: true } });
  const [adset, campaign] = await Promise.all([
    ad?.adsetId ? prisma.metaAdSet.findUnique({ where: { id: ad.adsetId }, select: { name: true } }) : null,
    ad?.campaignId ? prisma.metaCampaign.findUnique({ where: { id: ad.campaignId }, select: { name: true } }) : null,
  ]);
  return {
    platform: platform === "instagram" ? "instagram" : "facebook",
    adId: r.adId,
    adName: ad?.name ?? null,
    adsetName: adset?.name ?? null,
    campaignId: ad?.campaignId ?? null,
    campaignName: campaign?.name ?? null,
    receivedAt: r.receivedAt.toISOString(),
    hasImage: !!(ad?.imagePath || ad?.thumbnailUrl),
    stats: withStats && ad?.campaignId ? await campaignStats(ad.campaignId) : null,
  };
}
