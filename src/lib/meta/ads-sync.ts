import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { errorText, logError } from "@/lib/logger";
import { metaConfig } from "./config";
import { graphRequest } from "./graph-client";
import { adImagePath, copyImage } from "@/lib/media-store";
import {
  MAX_HISTORY_MONTHS,
  monthWindow,
  parseInsightRow,
  parseMonthlyPlatformRow,
  parseMonthlyRow,
  parsePlatformRow,
  syncWindow,
  type GraphInsightRow,
  type InsightRow,
  type MonthlyPlatformRow,
  type MonthlySpendRow,
  type PlatformInsightRow,
} from "./ads-map";

/** Stop before Meta throttles us (X-Business-Use-Case-Usage / X-Ad-Account-Usage). */
const USAGE_LIMIT = 75;
const MAX_PAGES = 40;

export const ADS_MAX_SYNC_DAYS = 90;

export function adsConfigured(): boolean {
  return !!(metaConfig.adAccountId() && metaConfig.adsToken());
}

class Throttled extends Error {}

interface Ctx {
  calls: number;
  maxUsage: number;
}

/** GET with paging (Graph `after` cursors), bounded, using the ads token. */
async function getAll<T>(ctx: Ctx, path: string, params: Record<string, string | number>): Promise<T[]> {
  const out: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    if (ctx.maxUsage >= USAGE_LIMIT) throw new Throttled(`Meta usage at ${ctx.maxUsage}%`);
    const { data, usagePercent } = await graphRequest<{ data?: T[]; paging?: { cursors?: { after?: string }; next?: string } }>(path, {
      params: { ...params, after },
      token: metaConfig.adsToken(),
      timeoutMs: 25_000,
    });
    ctx.calls++;
    ctx.maxUsage = Math.max(ctx.maxUsage, usagePercent);
    out.push(...(data.data ?? []));
    after = data.paging?.next ? data.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return out;
}

interface GraphCampaign { id: string; name: string; effective_status?: string; objective?: string; updated_time?: string }
interface GraphAdSet { id: string; name: string; campaign_id: string; effective_status?: string }
interface GraphAd { id: string; name: string; adset_id?: string; campaign_id?: string; effective_status?: string; creative?: { id?: string; thumbnail_url?: string } }

/**
 * Syncs ad account metadata and the last `days` of daily ad-level insights. Idempotent: entities
 * are upserted and the whole date window of insights is replaced in one transaction, so Meta's
 * late corrections (common for the last 3 days) overwrite older numbers.
 */
export async function syncAds(days: number, job: "ads_daily" | "ads_manual" = "ads_daily") {
  const account = metaConfig.adAccountId();
  if (!adsConfigured()) return { status: "not_configured" as const };
  const { since, until } = syncWindow(new Date(), Math.min(Math.max(days, 1), ADS_MAX_SYNC_DAYS));
  const run = await prisma.metaSyncRun.create({ data: { job, since, until, status: "running" } });
  const ctx: Ctx = { calls: 0, maxUsage: 0 };
  const act = `act_${account}`;
  try {
    const { data: acc, usagePercent } = await graphRequest<{ name?: string; currency?: string; timezone_name?: string }>(act, {
      params: { fields: "name,currency,timezone_name" },
      token: metaConfig.adsToken(),
    });
    ctx.calls++;
    ctx.maxUsage = usagePercent;
    await prisma.metaAdAccount.upsert({
      where: { id: account },
      create: { id: account, name: acc.name ?? null, currency: acc.currency ?? null, timezoneName: acc.timezone_name ?? null },
      update: { name: acc.name ?? null, currency: acc.currency ?? null, timezoneName: acc.timezone_name ?? null, syncedAt: new Date() },
    });

    const [campaigns, adsets, ads] = [
      await getAll<GraphCampaign>(ctx, `${act}/campaigns`, { fields: "id,name,effective_status,objective,updated_time", limit: 200 }),
      await getAll<GraphAdSet>(ctx, `${act}/adsets`, { fields: "id,name,campaign_id,effective_status", limit: 200 }),
      await getAll<GraphAd>(ctx, `${act}/ads`, { fields: "id,name,adset_id,campaign_id,effective_status,creative{id,thumbnail_url}", limit: 200 }),
    ];
    const insights = (
      await getAll<GraphInsightRow>(ctx, `${act}/insights`, {
        level: "ad",
        time_increment: 1,
        time_range: JSON.stringify({ since, until }),
        fields: "ad_id,adset_id,campaign_id,spend,impressions,reach,clicks,inline_link_clicks,actions",
        limit: 500,
      })
    )
      .map(parseInsightRow)
      .filter((r): r is InsightRow => !!r);

    // Same window split by placement (Facebook / Instagram / ...): 1 more paged call.
    const platformRows = (
      await getAll<GraphInsightRow & { publisher_platform?: string }>(ctx, `${act}/insights`, {
        level: "ad",
        time_increment: 1,
        time_range: JSON.stringify({ since, until }),
        breakdowns: "publisher_platform",
        fields: "ad_id,adset_id,campaign_id,spend,impressions,clicks,inline_link_clicks,actions",
        limit: 500,
      })
    )
      .map(parsePlatformRow)
      .filter((r): r is PlatformInsightRow => !!r);

    // Monthly account totals for the ads-vs-bookings history: the current and previous month on
    // daily runs (1 call), all 37 months on weekly runs and every manual Sync (1-2 calls).
    const mw = monthWindow(new Date(), days >= 28 || job === "ads_manual" ? MAX_HISTORY_MONTHS : 2);
    const monthly = (
      await getAll<GraphInsightRow>(ctx, `${act}/insights`, {
        level: "account",
        time_increment: "monthly",
        time_range: JSON.stringify(mw),
        fields: "spend,impressions,clicks,inline_link_clicks,actions",
        limit: 100,
      })
    )
      .map(parseMonthlyRow)
      .filter((r): r is MonthlySpendRow => !!r);
    const monthlyPlatform = (
      await getAll<GraphInsightRow & { publisher_platform?: string }>(ctx, `${act}/insights`, {
        level: "account",
        time_increment: "monthly",
        time_range: JSON.stringify(mw),
        breakdowns: "publisher_platform",
        fields: "spend,impressions,clicks,inline_link_clicks,actions",
        limit: 200,
      })
    )
      .map(parseMonthlyPlatformRow)
      .filter((r): r is MonthlyPlatformRow => !!r);

    const now = new Date();
    await prisma.$transaction(
      async (tx) => {
        for (const c of campaigns) {
          const data = { accountId: account, name: c.name, status: c.effective_status ?? null, objective: c.objective ?? null, updatedTime: c.updated_time ? new Date(c.updated_time) : null, syncedAt: now };
          await tx.metaCampaign.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data });
        }
        for (const s of adsets) {
          const data = { campaignId: s.campaign_id, name: s.name, status: s.effective_status ?? null, syncedAt: now };
          await tx.metaAdSet.upsert({ where: { id: s.id }, create: { id: s.id, ...data }, update: data });
        }
        for (const a of ads) {
          const data = { adsetId: a.adset_id ?? null, campaignId: a.campaign_id ?? null, name: a.name, status: a.effective_status ?? null, thumbnailUrl: a.creative?.thumbnail_url ?? null, syncedAt: now };
          await tx.metaAd.upsert({ where: { id: a.id }, create: { id: a.id, ...data }, update: data });
        }
        await tx.metaAdInsightDaily.deleteMany({ where: { date: { gte: new Date(`${since}T00:00:00Z`), lte: new Date(`${until}T00:00:00Z`) } } });
        if (insights.length) {
          await tx.metaAdInsightDaily.createMany({
            data: insights.map((r) => ({
              adId: r.adId,
              date: new Date(`${r.date}T00:00:00Z`),
              campaignId: r.campaignId,
              adsetId: r.adsetId,
              spend: new Prisma.Decimal(r.spend),
              impressions: r.impressions,
              reach: r.reach,
              clicks: r.clicks,
              linkClicks: r.linkClicks,
              messagingStarted: r.messagingStarted,
              actions: r.actions as unknown as Prisma.InputJsonValue,
              syncedAt: now,
            })),
            skipDuplicates: true,
          });
        }
        await tx.metaAdInsightPlatformDaily.deleteMany({ where: { date: { gte: new Date(`${since}T00:00:00Z`), lte: new Date(`${until}T00:00:00Z`) } } });
        if (platformRows.length) {
          await tx.metaAdInsightPlatformDaily.createMany({
            data: platformRows.map((r) => ({ ...r, date: new Date(`${r.date}T00:00:00Z`), spend: new Prisma.Decimal(r.spend), syncedAt: now })),
            skipDuplicates: true,
          });
        }
        await tx.metaAdSpendMonthlyPlatform.deleteMany({ where: { month: { gte: new Date(`${mw.since}T00:00:00Z`) } } });
        if (monthlyPlatform.length) {
          await tx.metaAdSpendMonthlyPlatform.createMany({
            data: monthlyPlatform.map((m) => ({ ...m, month: new Date(`${m.month}T00:00:00Z`), spend: new Prisma.Decimal(m.spend), syncedAt: now })),
            skipDuplicates: true,
          });
        }
        await tx.metaAdSpendMonthly.deleteMany({ where: { month: { gte: new Date(`${mw.since}T00:00:00Z`) } } });
        if (monthly.length) {
          await tx.metaAdSpendMonthly.createMany({
            data: monthly.map((m) => ({ ...m, month: new Date(`${m.month}T00:00:00Z`), spend: new Prisma.Decimal(m.spend), syncedAt: now })),
            skipDuplicates: true,
          });
        }
      },
      { timeout: 30_000 },
    );
    await saveAdImages(ctx, ads);
    await prisma.metaSyncRun.update({ where: { id: run.id }, data: { status: "ok", rows: insights.length, apiCalls: ctx.calls, maxUsage: ctx.maxUsage, finishedAt: new Date() } });
    return { status: "ok" as const, since, until, rows: insights.length, platformRows: platformRows.length, months: monthly.length, campaigns: campaigns.length, ads: ads.length, apiCalls: ctx.calls };
  } catch (e) {
    const status = e instanceof Throttled ? "throttled" : "failed";
    if (status === "failed") logError("ads sync failed", e, { runId: run.id });
    await prisma.metaSyncRun.update({ where: { id: run.id }, data: { status, error: errorText(e).slice(0, 500), apiCalls: ctx.calls, maxUsage: ctx.maxUsage, finishedAt: new Date() } });
    return { status, error: errorText(e) };
  }
}

const IMAGES_PER_RUN = 25;

/**
 * Keeps our own 256px copy of each ad's creative image, once per ad, so ads keep their picture
 * after Meta's link expires or the ad is deleted (jiez, 3 Dec 2026). At most IMAGES_PER_RUN new
 * ads per sync (one small Graph call + one upload each). Best effort: never fails the sync.
 */
async function saveAdImages(ctx: Ctx, ads: GraphAd[]): Promise<void> {
  try {
    const withCreative = ads.filter((a) => a.creative?.id || a.creative?.thumbnail_url);
    if (!withCreative.length) return;
    const have = new Set(
      (await prisma.metaAd.findMany({ where: { id: { in: withCreative.map((a) => a.id) }, imagePath: { not: null } }, select: { id: true } })).map((a) => a.id),
    );
    for (const a of withCreative.filter((x) => !have.has(x.id)).slice(0, IMAGES_PER_RUN)) {
      if (ctx.maxUsage >= USAGE_LIMIT) return;
      let url = a.creative?.thumbnail_url;
      if (a.creative?.id) {
        try {
          const { data, usagePercent } = await graphRequest<{ thumbnail_url?: string }>(a.creative.id, {
            params: { fields: "thumbnail_url", thumbnail_width: 256, thumbnail_height: 256 },
            token: metaConfig.adsToken(),
            timeoutMs: 8000,
            maxRetries: 0,
          });
          ctx.calls++;
          ctx.maxUsage = Math.max(ctx.maxUsage, usagePercent);
          url = data.thumbnail_url ?? url;
        } catch {
          // Fall back to the small thumbnail from the ads list.
        }
      }
      if (url && (await copyImage(url, adImagePath(a.id)))) {
        await prisma.metaAd.update({ where: { id: a.id }, data: { imagePath: adImagePath(a.id) } });
      }
    }
  } catch (e) {
    logError("ad image copy failed", e);
  }
}
