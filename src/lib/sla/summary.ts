import { median } from "./engine";

/** A closed obligation as the report needs it. */
export interface ClosedRow {
  kind: "first" | "subsequent";
  closeReason: string | null; // reply | resolved
  responder: string | null; // staff | business_suite
  respondingUserId: string | null;
  businessSeconds: number | null;
  breached: boolean | null;
}

export interface KindStats {
  replies: number;
  medianSeconds: number | null;
  avgSeconds: number | null;
  onTimePercent: number | null;
}

export interface ResponderStats extends KindStats {
  key: string; // user id, "business_suite"
  label: string;
}

export interface SlaSummary {
  first: KindStats;
  subsequent: KindStats;
  all: KindStats;
  breaches: number;
  /** Closed by resolving the chat without a reply (not counted in response times). */
  resolvedWithoutReply: number;
  byResponder: ResponderStats[];
}

function stats(rows: ClosedRow[]): KindStats {
  const secs = rows.map((r) => r.businessSeconds ?? 0);
  return {
    replies: rows.length,
    medianSeconds: median(secs),
    avgSeconds: secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null,
    onTimePercent: rows.length ? Math.round((rows.filter((r) => !r.breached).length / rows.length) * 100) : null,
  };
}

/**
 * Response-time report. Times are chat-hours seconds, so a message at midnight answered at
 * opening time counts as a fast reply. Only replies count toward speed; a chat resolved without
 * a reply is listed separately (but still counts as a breach if it waited past the target).
 */
export function summarize(rows: ClosedRow[], names: Map<string, string>): SlaSummary {
  const replies = rows.filter((r) => r.closeReason === "reply");
  const groups = new Map<string, ClosedRow[]>();
  for (const r of replies) {
    const key = r.responder === "business_suite" ? "business_suite" : r.respondingUserId ?? "unknown";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const byResponder = Array.from(groups.entries())
    .map(([key, rs]) => ({
      key,
      label: key === "business_suite" ? "Business Suite / Meta app" : key === "unknown" ? "Unknown staff" : names.get(key) ?? "Former staff",
      ...stats(rs),
    }))
    .sort((a, b) => b.replies - a.replies);
  return {
    first: stats(replies.filter((r) => r.kind === "first")),
    subsequent: stats(replies.filter((r) => r.kind === "subsequent")),
    all: stats(replies),
    breaches: rows.filter((r) => r.breached).length,
    resolvedWithoutReply: rows.filter((r) => r.closeReason === "resolved").length,
    byResponder,
  };
}
