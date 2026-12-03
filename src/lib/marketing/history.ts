import { prisma } from "@/lib/prisma";
import { monthlyBookingStats, monthlyPaidRevenue } from "@/lib/booking-read";
import { blendMonths, monthRange, summarize, type BlendedMonth, type BlendedSummary } from "./blended";

export const HISTORY_RANGES = { "12": "12 months", "24": "24 months", "36": "36 months" } as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;

export interface HistoryReport {
  rows: BlendedMonth[];
  summary: BlendedSummary;
  currentMonth: string;
  firstSpendMonth: string | null;
}

/**
 * Ads vs bookings by month. Four small queries per page view: the monthly spend table (≤37 rows),
 * one scan of the bookings view, one grouped payments query, and the first month with spend.
 */
export async function loadHistory(range: HistoryRange, money: (n: number) => string): Promise<HistoryReport> {
  const months = Number(range);
  const local = new Date(Date.now() + 8 * 3_600_000);
  const currentMonth = local.toISOString().slice(0, 7);
  const start = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - (months - 1), 1));
  const startMonth = start.toISOString().slice(0, 7);
  const from = new Date(start.getTime() - 8 * 3_600_000); // Manila midnight on the 1st, as UTC

  const [spendRows, bookings, paid, first] = await Promise.all([
    prisma.metaAdSpendMonthly.findMany({ where: { month: { gte: start } }, orderBy: { month: "asc" } }),
    monthlyBookingStats(from),
    monthlyPaidRevenue(from),
    prisma.metaAdSpendMonthly.findFirst({ where: { spend: { gt: 0 } }, orderBy: { month: "asc" }, select: { month: true } }),
  ]);
  const spend = spendRows.map((r) => ({ month: r.month.toISOString().slice(0, 7), spend: Number(r.spend), messagingStarted: r.messagingStarted }));
  const rows = blendMonths(monthRange(startMonth, currentMonth), spend, bookings, paid);
  return { rows, summary: summarize(rows, money, currentMonth), currentMonth, firstSpendMonth: first ? first.month.toISOString().slice(0, 7) : null };
}
