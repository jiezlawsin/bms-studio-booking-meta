/**
 * Facebook vs Instagram split for the Ads and Analytics pages. Pure and unit tested
 * (platform-split.test.ts).
 *
 * Spend, impressions and Meta leads per placement are Meta's own numbers. Meta can't say which
 * placement one chat came from, so our own outcomes (chats, bookings, paid revenue) are split by
 * each ad's share of Meta leads per placement in the period, falling back to its spend share when
 * it had no leads. Those split outcomes are estimates and the UI marks them with "≈".
 */
import { PLATFORM_GROUPS, platformGroup, type PlatformGroup } from "./ads-map";

export type Shares = Record<PlatformGroup, number>;

export const ZERO_SHARES: Shares = { facebook: 0, instagram: 0, other: 0 };

interface PlatformMetric {
  adId: string;
  platform: string;
  spend: number;
  messagingStarted: number;
}

const sumOf = (s: Shares) => s.facebook + s.instagram + s.other;

function normalise(s: Shares): Shares | null {
  const t = sumOf(s);
  if (t <= 0) return null;
  return { facebook: s.facebook / t, instagram: s.instagram / t, other: s.other / t };
}

/** Per ad: the share of its results each placement group gets (lead share, else spend share). */
export function adShares(rows: PlatformMetric[]): Map<string, Shares> {
  const leads = new Map<string, Shares>();
  const spend = new Map<string, Shares>();
  for (const r of rows) {
    const g = platformGroup(r.platform);
    const l = leads.get(r.adId) ?? { ...ZERO_SHARES };
    const s = spend.get(r.adId) ?? { ...ZERO_SHARES };
    l[g] += r.messagingStarted;
    s[g] += r.spend;
    leads.set(r.adId, l);
    spend.set(r.adId, s);
  }
  const out = new Map<string, Shares>();
  for (const id of Array.from(leads.keys())) {
    const sh = normalise(leads.get(id)!) ?? normalise(spend.get(id)!);
    if (sh) out.set(id, sh);
  }
  return out;
}

/** Totals of a metric per placement group. */
export function groupSums<T extends { platform: string }>(rows: T[], value: (r: T) => number): Shares {
  const out = { ...ZERO_SHARES };
  for (const r of rows) out[platformGroup(r.platform)] += value(r);
  return out;
}

/** Facebook's fraction of a Shares total (for the small FB·IG bars), null when empty. */
export function fbFraction(s: Shares): number | null {
  const fbIg = s.facebook + s.instagram;
  return fbIg > 0 ? s.facebook / fbIg : null;
}

/**
 * Splits outcomes that belong to an ad (a booking's last-touch ad, a chat's referral ad) across
 * placements. An outcome whose ad has no placement data (no ad, or not in the period) lands in
 * `unsplit`, so totals still add up.
 */
export function splitByAd<T extends { adId: string | null }>(items: T[], shares: Map<string, Shares>, value: (t: T) => number): Shares & { unsplit: number } {
  const out = { ...ZERO_SHARES, unsplit: 0 };
  for (const it of items) {
    const v = value(it);
    const sh = it.adId ? shares.get(it.adId) : undefined;
    if (!sh) {
      out.unsplit += v;
      continue;
    }
    for (const g of PLATFORM_GROUPS) out[g] += v * sh[g];
  }
  return out;
}

/** One placement's view of a Shares-weighted value: the whole value for "all". */
export function pick(v: number, s: Shares | undefined, p: PlatformGroup | "all"): number {
  if (p === "all") return v;
  return s ? v * s[p] : 0;
}
