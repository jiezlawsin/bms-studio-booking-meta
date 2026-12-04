import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/prisma";
import { PH_TZ } from "@/lib/utils";
import { paymentsForBookings } from "@/lib/booking-read";
import { netPaid } from "@/lib/attribution/rules";
import { loadSlaReport, rangeStart } from "@/lib/sla/report";

export interface DeskStats {
  team: {
    firstMedianSeconds: number | null;
    avgSeconds: number | null;
    waiting: number;
    dueSoon: number;
    overdue: number;
    onTimePercent7d: number | null;
  };
  /** Today's business numbers (Manila day). Money only for marketing.view. */
  today: {
    leads: number;
    /** Of today's new chats, past customers (booked before). */
    repeat: number;
    fromAds: number;
    linksSent: number;
    booked: number;
    revenue: number | null;
    adSpend: number | null;
  };
}

/**
 * Numbers for the inbox's team panel and bottom KPI bar. About ten small reads; the inbox asks
 * for them on open and every 2 minutes while visible (not on every live update).
 */
export async function loadDeskStats(withMoney: boolean, now = new Date()): Promise<DeskStats> {
  const today = rangeStart("today", now);
  const [day, week, dueSoon, leads, adContacts, linksSent, ties, spend] = await Promise.all([
    loadSlaReport("today"),
    loadSlaReport("7d"),
    prisma.slaObligation.count({ where: { closedAt: null, dueAt: { gt: now }, warnAt: { lte: now } } }),
    prisma.conversation.findMany({ where: { createdAt: { gte: today }, isImported: false }, select: { contactId: true, customerType: true } }),
    prisma.metaReferral.findMany({ where: { receivedAt: { gte: today }, adId: { not: null } }, select: { contactId: true }, distinct: ["contactId"] }),
    prisma.conversationEvent.count({ where: { createdAt: { gte: today }, type: "stage_changed", after: { path: ["stage"], equals: "link_sent" } } }),
    prisma.bookingAttribution.findMany({ where: { createdAt: { gte: today } }, select: { bookingId: true } }),
    withMoney ? prisma.metaAdInsightDaily.aggregate({ where: { date: { gte: new Date(`${formatInTimeZone(now, PH_TZ, "yyyy-MM-dd")}T00:00:00Z`) } }, _sum: { spend: true } }) : null,
  ]);
  const payments = withMoney && ties.length ? await paymentsForBookings(ties.map((t) => t.bookingId)).catch(() => []) : [];
  return {
    team: {
      firstMedianSeconds: day.summary.first.medianSeconds,
      avgSeconds: day.summary.all.avgSeconds,
      waiting: day.waiting,
      dueSoon,
      overdue: day.overdue,
      onTimePercent7d: week.summary.all.onTimePercent,
    },
    today: {
      leads: leads.length,
      repeat: leads.filter((l) => l.customerType === "repeat").length,
      // New chats today that came from an ad (not returning customers who tapped an ad again).
      fromAds: adContacts.filter((a) => leads.some((l) => l.contactId === a.contactId)).length,
      linksSent,
      booked: ties.length,
      revenue: withMoney ? netPaid(payments) : null,
      adSpend: withMoney && spend ? Number(spend._sum.spend ?? 0) : null,
    },
  };
}
