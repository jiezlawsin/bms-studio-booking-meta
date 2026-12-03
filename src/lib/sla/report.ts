import { prisma } from "@/lib/prisma";
import { listActiveStaff } from "@/lib/booking-read";
import { UTC_OFFSET_MINUTES } from "./engine";
import { summarize, type SlaSummary } from "./summary";

export const REPORT_RANGES = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days" } as const;
export type ReportRange = keyof typeof REPORT_RANGES;

/** Start of the range in Manila time (today = since local midnight). */
export function rangeStart(range: ReportRange, now = new Date()): Date {
  const off = UTC_OFFSET_MINUTES * 60_000;
  const midnight = Math.floor((now.getTime() + off) / 86_400_000) * 86_400_000 - off;
  const days = range === "today" ? 0 : range === "7d" ? 6 : 29;
  return new Date(midnight - days * 86_400_000);
}

/**
 * One query for closed obligations opened in the range (at ~100 chats a day, 30 days is a few
 * thousand small rows), plus two counts for what is waiting right now. Imported threads are excluded.
 */
export async function loadSlaReport(range: ReportRange): Promise<{ summary: SlaSummary; waiting: number; overdue: number; from: Date }> {
  const now = new Date();
  const from = rangeStart(range, now);
  const notImported = { conversation: { isImported: false } };
  const [rows, waiting, overdue, staff] = await Promise.all([
    prisma.slaObligation.findMany({
      where: { ...notImported, openedAt: { gte: from }, closedAt: { not: null } },
      select: { kind: true, closeReason: true, responder: true, respondingUserId: true, businessSeconds: true, breached: true },
    }),
    prisma.slaObligation.count({ where: { ...notImported, closedAt: null } }),
    prisma.slaObligation.count({ where: { ...notImported, closedAt: null, dueAt: { lte: now } } }),
    listActiveStaff().catch(() => []),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name ?? s.email]));
  return { summary: summarize(rows, names), waiting, overdue, from };
}
