import { prisma } from "@/lib/prisma";
import { groupTotals, totals, type Totals } from "./ads-map";

export const ADS_RANGES = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days" } as const;
export type AdsRange = keyof typeof ADS_RANGES;

const DAYS: Record<AdsRange, number> = { "7d": 7, "30d": 30, "90d": 90 };

function manilaDate(d: Date): Date {
  return new Date(new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 10) + "T00:00:00Z");
}

export interface AdsReport {
  overall: Totals;
  daily: Array<{ date: string } & Totals>;
  campaigns: Array<{ id: string; name: string; status: string | null } & Totals>;
  ads: Array<{ id: string; name: string; status: string | null; thumbnailUrl: string | null; campaignName: string | null } & Totals>;
  currency: string | null;
  lastRun: { status: string; finishedAt: Date | null; error: string | null; since: string; until: string } | null;
  /** Manila-day window as UTC instants [from, to), for joining with bookings and chats. */
  window: { from: Date; to: Date };
  spendByCampaign: Map<string, number>;
  campaignNames: Map<string, string>;
}

/**
 * Reads only the snapshot tables (never Meta) for the Marketing page. At ~50 ads, 90 days is
 * about 4,500 small rows: one indexed range query plus three tiny lookups.
 */
export async function loadAdsReport(range: AdsRange): Promise<AdsReport> {
  const until = manilaDate(new Date());
  const since = new Date(until.getTime() - (DAYS[range] - 1) * 86_400_000);
  const [rows, campaigns, ads, account, lastRun] = await Promise.all([
    prisma.metaAdInsightDaily.findMany({
      where: { date: { gte: since, lte: until } },
      select: { adId: true, campaignId: true, date: true, spend: true, impressions: true, clicks: true, linkClicks: true, messagingStarted: true },
    }),
    prisma.metaCampaign.findMany({ select: { id: true, name: true, status: true } }),
    prisma.metaAd.findMany({ select: { id: true, name: true, status: true, thumbnailUrl: true, campaignId: true } }),
    prisma.metaAdAccount.findFirst({ select: { currency: true } }),
    prisma.metaSyncRun.findFirst({ orderBy: { startedAt: "desc" }, select: { status: true, finishedAt: true, error: true, since: true, until: true } }),
  ]);
  const data = rows.map((r) => ({ ...r, spend: Number(r.spend), day: r.date.toISOString().slice(0, 10) }));
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));
  const adById = new Map(ads.map((a) => [a.id, a]));
  return {
    overall: totals(data),
    daily: groupTotals(data, (r) => r.day)
      .map(({ key, ...t }) => ({ date: key, ...t }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    campaigns: groupTotals(data, (r) => r.campaignId).map(({ key, ...t }) => ({
      id: key,
      name: campaignById.get(key)?.name ?? "Unknown campaign",
      status: campaignById.get(key)?.status ?? null,
      ...t,
    })),
    ads: groupTotals(data, (r) => r.adId)
      .slice(0, 20)
      .map(({ key, ...t }) => {
        const a = adById.get(key);
        return { id: key, name: a?.name ?? "Unknown ad", status: a?.status ?? null, thumbnailUrl: a?.thumbnailUrl ?? null, campaignName: a?.campaignId ? campaignById.get(a.campaignId)?.name ?? null : null, ...t };
      }),
    currency: account?.currency ?? null,
    lastRun,
    // since/until are Manila calendar days stored as UTC midnights; shift by -8h for real instants.
    window: { from: new Date(since.getTime() - 8 * 3_600_000), to: new Date(until.getTime() + 86_400_000 - 8 * 3_600_000) },
    spendByCampaign: new Map(groupTotals(data, (r) => r.campaignId).map((g) => [g.key, g.spend])),
    campaignNames: new Map(campaigns.map((c) => [c.id, c.name])),
  };
}
