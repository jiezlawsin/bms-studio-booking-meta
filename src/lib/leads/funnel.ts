import { FUNNEL_STEPS, LOST_REASONS, isLeadStage, isLostReason, reachedSteps, type LostReason } from "./stages";

export type FunnelStep = (typeof FUNNEL_STEPS)[number];

export interface StageRow {
  leadMaxRank: number;
  leadStage: string;
  lostReason: string | null;
  fromAd: boolean;
}

export interface StageFunnel {
  /** Chats that reached each step at least once (booked counts for every step before it). */
  all: Record<FunnelStep, number>;
  ads: Record<FunnelStep, number>;
  other: Record<FunnelStep, number>;
  /** Where the chats are now: still open leads, went quiet, lost (by reason). */
  quiet: number;
  lost: Record<LostReason | "unknown", number>;
}

const empty = (): Record<FunnelStep, number> => Object.fromEntries(FUNNEL_STEPS.map((s) => [s, 0])) as Record<FunnelStep, number>;

export function buildStageFunnel(rows: StageRow[]): StageFunnel {
  const out: StageFunnel = {
    all: empty(),
    ads: empty(),
    other: empty(),
    quiet: 0,
    lost: { ...(Object.fromEntries(LOST_REASONS.map((r) => [r, 0])) as Record<LostReason, number>), unknown: 0 },
  };
  for (const r of rows) {
    const rank = Math.max(0, Math.min(4, r.leadMaxRank));
    for (const s of reachedSteps(rank)) {
      out.all[s]++;
      (r.fromAd ? out.ads : out.other)[s]++;
    }
    if (isLeadStage(r.leadStage) && r.leadStage === "quiet") out.quiet++;
    if (r.leadStage === "lost") out.lost[isLostReason(r.lostReason) ? r.lostReason : "unknown"]++;
  }
  return out;
}

/** Share of the first step that reached `step`, as a whole percent, or null with no chats. */
export function stepRate(f: Record<FunnelStep, number>, step: FunnelStep): number | null {
  return f.new ? Math.round((f[step] / f.new) * 100) : null;
}
