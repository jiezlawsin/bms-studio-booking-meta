/**
 * Pure helpers for the ads sync and reports. Unit tested with Meta-shaped fixtures (ads-map.test.ts).
 * Every figure here comes from Meta's reporting; bookings and revenue stay in the booking app.
 */

export interface GraphAction { action_type: string; value: string }

export interface GraphInsightRow {
  ad_id?: string;
  adset_id?: string;
  campaign_id?: string;
  date_start: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  inline_link_clicks?: string;
  actions?: GraphAction[];
}

/** Meta's count of new Messenger/IG conversations started from an ad (7-day click window). */
export const MESSAGING_STARTED = "onsite_conversion.messaging_conversation_started_7d";

export interface InsightRow {
  adId: string;
  adsetId: string | null;
  campaignId: string | null;
  date: string; // YYYY-MM-DD in the ad account's time zone
  spend: number; // account currency, 2 decimals
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  messagingStarted: number;
  actions: GraphAction[];
}

const int = (v: string | undefined) => (v ? Math.round(Number(v)) || 0 : 0);
const money = (v: string | undefined) => (v ? Math.round(Number(v) * 100) / 100 || 0 : 0);

export function actionValue(actions: GraphAction[] | undefined, type: string): number {
  return int(actions?.find((a) => a.action_type === type)?.value);
}

/** null when the row has no ad id (shouldn't happen at level=ad, but never trust the input). */
export function parseInsightRow(r: GraphInsightRow): InsightRow | null {
  if (!r.ad_id || !/^\d{4}-\d{2}-\d{2}$/.test(r.date_start)) return null;
  return {
    adId: r.ad_id,
    adsetId: r.adset_id ?? null,
    campaignId: r.campaign_id ?? null,
    date: r.date_start,
    spend: money(r.spend),
    impressions: int(r.impressions),
    reach: int(r.reach),
    clicks: int(r.clicks),
    linkClicks: int(r.inline_link_clicks),
    messagingStarted: actionValue(r.actions, MESSAGING_STARTED),
    actions: r.actions ?? [],
  };
}

export interface Totals {
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  messagingStarted: number;
  /** clicks / impressions, % */
  ctr: number | null;
  cpc: number | null;
  /** per 1,000 impressions */
  cpm: number | null;
  costPerConversation: number | null;
}

type Summable = Pick<InsightRow, "spend" | "impressions" | "clicks" | "linkClicks" | "messagingStarted">;

/** Sums rows and derives the ratios. Reach is left out on purpose: it doesn't add up across days or ads. */
export function totals(rows: Summable[]): Totals {
  const t = rows.reduce(
    (a, r) => ({
      spend: a.spend + r.spend,
      impressions: a.impressions + r.impressions,
      clicks: a.clicks + r.clicks,
      linkClicks: a.linkClicks + r.linkClicks,
      messagingStarted: a.messagingStarted + r.messagingStarted,
    }),
    { spend: 0, impressions: 0, clicks: 0, linkClicks: 0, messagingStarted: 0 },
  );
  const spend = Math.round(t.spend * 100) / 100;
  const ratio = (n: number, d: number, k = 1) => (d > 0 ? Math.round((n / d) * k * 100) / 100 : null);
  return {
    ...t,
    spend,
    ctr: ratio(t.clicks, t.impressions, 100),
    cpc: ratio(spend, t.clicks),
    cpm: ratio(spend, t.impressions, 1000),
    costPerConversation: ratio(spend, t.messagingStarted),
  };
}

/** Groups rows by a key and totals each group, biggest spend first. */
export function groupTotals<T extends Summable>(rows: T[], key: (r: T) => string | null): Array<{ key: string } & Totals> {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r) ?? "unknown";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return Array.from(groups.entries())
    .map(([k, rs]) => ({ key: k, ...totals(rs) }))
    .sort((a, b) => b.spend - a.spend || b.messagingStarted - a.messagingStarted);
}

/** Date window for a sync, as YYYY-MM-DD strings in Manila time (the ad account's zone). */
export function syncWindow(now: Date, days: number): { since: string; until: string } {
  const local = (d: Date) => new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  return { since: local(new Date(now.getTime() - (days - 1) * 86_400_000)), until: local(now) };
}

/** Meta keeps insights for 37 months; we ask for 36 full months plus the current one. */
export const MAX_HISTORY_MONTHS = 37;

/**
 * Window for the monthly account-level sync: from the first day of the month `months - 1` months
 * ago up to today, in Manila time.
 */
export function monthWindow(now: Date, months: number): { since: string; until: string } {
  const local = new Date(now.getTime() + 8 * 3_600_000);
  const n = Math.min(Math.max(Math.round(months), 1), MAX_HISTORY_MONTHS);
  const first = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - (n - 1), 1));
  return { since: first.toISOString().slice(0, 10), until: local.toISOString().slice(0, 10) };
}

export interface MonthlySpendRow {
  month: string; // YYYY-MM-01
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  messagingStarted: number;
}

/** One account-level row of `time_increment=monthly` insights; null if the date is malformed. */
export function parseMonthlyRow(r: GraphInsightRow): MonthlySpendRow | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date_start)) return null;
  return {
    month: `${r.date_start.slice(0, 7)}-01`,
    spend: money(r.spend),
    impressions: int(r.impressions),
    clicks: int(r.clicks),
    linkClicks: int(r.inline_link_clicks),
    messagingStarted: actionValue(r.actions, MESSAGING_STARTED),
  };
}

// ---------------------------------------------------------------------------------------------
// Facebook vs Instagram placement split (Meta's `publisher_platform` breakdown).
// ---------------------------------------------------------------------------------------------

/** What the reports show: Facebook, Instagram, or Other (Messenger inbox, Audience Network, Threads…). */
export type PlatformGroup = "facebook" | "instagram" | "other";
export const PLATFORM_GROUPS: PlatformGroup[] = ["facebook", "instagram", "other"];

export function platformGroup(publisherPlatform: string | null | undefined): PlatformGroup {
  const p = (publisherPlatform ?? "").toLowerCase();
  if (p === "facebook") return "facebook";
  if (p === "instagram") return "instagram";
  return "other";
}

export interface PlatformInsightRow {
  adId: string;
  adsetId: string | null;
  campaignId: string | null;
  date: string;
  /** Meta's raw publisher_platform value (facebook, instagram, messenger, audience_network, threads, unknown) */
  platform: string;
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  messagingStarted: number;
}

/** One ad/day/platform row; null without an ad id, a valid date or a platform. */
export function parsePlatformRow(r: GraphInsightRow & { publisher_platform?: string }): PlatformInsightRow | null {
  const base = parseInsightRow(r);
  if (!base || !r.publisher_platform) return null;
  return {
    adId: base.adId,
    adsetId: base.adsetId,
    campaignId: base.campaignId,
    date: base.date,
    platform: r.publisher_platform.toLowerCase().slice(0, 40),
    spend: base.spend,
    impressions: base.impressions,
    clicks: base.clicks,
    linkClicks: base.linkClicks,
    messagingStarted: base.messagingStarted,
  };
}

export interface MonthlyPlatformRow extends MonthlySpendRow {
  platform: string;
}

export function parseMonthlyPlatformRow(r: GraphInsightRow & { publisher_platform?: string }): MonthlyPlatformRow | null {
  const base = parseMonthlyRow(r);
  if (!base || !r.publisher_platform) return null;
  return { ...base, platform: r.publisher_platform.toLowerCase().slice(0, 40) };
}
