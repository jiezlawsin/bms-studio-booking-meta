import { prisma } from "@/lib/prisma";
import { monthlyBookingStats, monthlyPaidRevenue } from "@/lib/booking-read";
import { platformGroup, type PlatformGroup } from "@/lib/meta/ads-map";
import { blendMonths, monthRange, summarize, type BlendedMonth, type BlendedSummary } from "./blended";

export const HISTORY_RANGES = { "12": "12 months", "24": "24 months", "36": "36 months" } as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;

export interface HistoryReport {
  rows: BlendedMonth[];
  summary: BlendedSummary;
  currentMonth: string;
  firstSpendMonth: string | null;
  /** Monthly spend and Meta leads per placement group, every month in the range (zeros for gaps). */
  platformMonths: Array<{ month: string; spend: Record<PlatformGroup, number>; leads: Record<PlatformGroup, number> }>;
}

/**
 * Ads vs bookings by month. Five small queries per page view: the monthly spend table (≤37 rows),
 * one scan of the bookings view, one grouped payments query, the first month with spend, and the per-placement months (≤37×3 rows).
 */
export async function loadHistory(range: HistoryRange, money: (n: number) => string): Promise<HistoryReport> {
  const months = Number(range);
  const local = new Date(Date.now() + 8 * 3_600_000);
  const currentMonth = local.toISOString().slice(0, 7);
  const start = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - (months - 1), 1));
  const startMonth = start.toISOString().slice(0, 7);
  const from = new Date(start.getTime() - 8 * 3_600_000); // Manila midnight on the 1st, as UTC

  const [spendRows, bookings, paid, first, platformRows] = await Promise.all([
    prisma.metaAdSpendMonthly.findMany({ where: { month: { gte: start } }, orderBy: { month: "asc" } }),
    monthlyBookingStats(from),
    monthlyPaidRevenue(from),
    prisma.metaAdSpendMonthly.findFirst({ where: { spend: { gt: 0 } }, orderBy: { month: "asc" }, select: { month: true } }),
    prisma.metaAdSpendMonthlyPlatform.findMany({ where: { month: { gte: start } }, select: { month: true, platform: true, spend: true, messagingStarted: true } }),
  ]);
  const spend = spendRows.map((r) => ({ month: r.month.toISOString().slice(0, 7), spend: Number(r.spend), messagingStarted: r.messagingStarted }));
  const rows = blendMonths(monthRange(startMonth, currentMonth), spend, bookings, paid);
  const zero = () => ({ facebook: 0, instagram: 0, other: 0 });
  const byMonth = new Map(rows.map((r) => [r.month, { month: r.month, spend: zero(), leads: zero() }]));
  for (const p of platformRows) {
    const m = byMonth.get(p.month.toISOString().slice(0, 7));
    if (!m) continue;
    m.spend[platformGroup(p.platform)] += Number(p.spend);
    m.leads[platformGroup(p.platform)] += p.messagingStarted;
  }
  const platformMonths = platformRows.length ? Array.from(byMonth.values()) : [];
  return { platformMonths, rows, summary: summarize(rows, money, currentMonth), currentMonth, firstSpendMonth: first ? first.month.toISOString().slice(0, 7) : null };
}
