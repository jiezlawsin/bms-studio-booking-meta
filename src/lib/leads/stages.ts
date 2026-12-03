/**
 * Lead stages and Hot/Warm/Cold priority. Pure rules, no database: callers pass what they know and
 * store the result on the conversation. Tuned by changing the constants below.
 *
 * Stages move forward automatically (new → engaged → asked_price → link_sent → booked). "quiet" is
 * set by the hourly job and undone when the customer writes again. "lost" is staff-only. A stage
 * staff picked by hand is never changed automatically, except by a real booking tie.
 */

export const LEAD_STAGES = ["new", "engaged", "asked_price", "link_sent", "booked", "quiet", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export type LeadStageBy = "auto" | "staff";
export type LeadPriority = "hot" | "warm" | "cold";

export const STAGE_LABEL: Record<LeadStage, string> = {
  new: "New",
  engaged: "Engaged",
  asked_price: "Asked price",
  link_sent: "Link sent",
  booked: "Booked",
  quiet: "Went quiet",
  lost: "Lost",
};

export const LOST_REASONS = ["price", "date_full", "no_reply", "other"] as const;
export type LostReason = (typeof LOST_REASONS)[number];
export const LOST_REASON_LABEL: Record<LostReason, string> = {
  price: "Price",
  date_full: "Date full",
  no_reply: "No reply",
  other: "Other",
};

/** Funnel order of the forward stages. quiet/lost are side states. */
const RANK: Record<LeadStage, number> = { new: 0, engaged: 1, asked_price: 2, link_sent: 3, booked: 4, quiet: -1, lost: -1 };

export const QUIET_AFTER_DAYS = 3;
export const HOT_STAGE_HOURS = 48;
export const HOT_AD_HOURS = 24;
export const WARM_DAYS = 7;

const DAY = 86_400_000;
const HOUR = 3_600_000;

export function isLeadStage(v: unknown): v is LeadStage {
  return typeof v === "string" && (LEAD_STAGES as readonly string[]).includes(v);
}

export function isLostReason(v: unknown): v is LostReason {
  return typeof v === "string" && (LOST_REASONS as readonly string[]).includes(v);
}

// Price / availability questions, English and Tagalog/Taglish. Word-ish matches only, so "rate"
// doesn't fire on "celebrate". Kept short on purpose: staff can always set the stage by hand.
const ASK_PATTERNS = [
  /\b(how much|hm|hmm+ po|magkano|mag ?kano|price|prices|pricing|presyo|rate|rates|cost|fee|fees|package|packages|promo|promos|inclusions?)\b/i,
  /\b(available|availability|avail|vacant|bakante|slot|slots|schedule|sched|open (on|ba)|pwede (po )?(ba )?(sa|ng|on)|may slot|book|booking|reserve|reservation)\b/i,
];

export function asksPriceOrAvailability(text: string | null | undefined): boolean {
  if (!text) return false;
  return ASK_PATTERNS.some((re) => re.test(text));
}

export interface StageState {
  stage: LeadStage;
  by: LeadStageBy;
}

export type StageTrigger =
  | { kind: "customer_message"; text: string | null; staffHasReplied: boolean }
  | { kind: "booking_link_sent" }
  | { kind: "booking_tied" }
  | { kind: "booking_untied"; hasBookingLink: boolean }
  | { kind: "went_quiet" };

/**
 * The stage after an event, or null when nothing changes. Never moves a staff-picked stage,
 * except a booking tie (a real booking always wins) and an untie of a "booked" chat.
 */
export function nextStage(current: StageState, t: StageTrigger): LeadStage | null {
  const { stage, by } = current;
  const forward = (to: LeadStage) => (RANK[to] > RANK[stage] ? to : null);

  switch (t.kind) {
    case "booking_tied":
      return stage === "booked" ? null : "booked";
    case "booking_untied":
      if (stage !== "booked") return null;
      return t.hasBookingLink ? "link_sent" : "engaged";
    default:
      break;
  }
  if (by === "staff") return null;

  switch (t.kind) {
    case "customer_message": {
      const asked = asksPriceOrAvailability(t.text);
      if (stage === "lost" || stage === "booked") return null;
      if (stage === "quiet") return asked ? "asked_price" : "engaged";
      if (asked) return forward("asked_price");
      if (t.staffHasReplied) return forward("engaged");
      return null;
    }
    case "booking_link_sent":
      if (stage === "lost" || stage === "booked") return null;
      if (stage === "quiet") return "link_sent";
      return forward("link_sent");
    case "went_quiet":
      return RANK[stage] >= 0 && stage !== "booked" ? "quiet" : null;
  }
}

export interface QuietInput {
  stage: LeadStage;
  by: LeadStageBy;
  lastStaffReplyAt: Date | null;
  lastCustomerMessageAt: Date | null;
}

/** Staff replied last and the customer hasn't answered for QUIET_AFTER_DAYS. */
export function hasGoneQuiet(c: QuietInput, now: Date): boolean {
  if (c.by === "staff" || c.stage === "booked" || c.stage === "quiet" || c.stage === "lost") return false;
  if (!c.lastStaffReplyAt) return false;
  if (c.lastCustomerMessageAt && c.lastCustomerMessageAt >= c.lastStaffReplyAt) return false;
  return now.getTime() - c.lastStaffReplyAt.getTime() >= QUIET_AFTER_DAYS * DAY;
}

export interface PriorityInput {
  stage: LeadStage;
  stageAt: Date;
  lastCustomerMessageAt: Date | null;
  lastAdReferralAt: Date | null;
}

/** Who to follow up first. Booked chats get none. */
export function leadPriority(c: PriorityInput, now: Date): LeadPriority | null {
  if (c.stage === "booked") return null;
  if (c.stage === "lost") return "cold";
  const t = now.getTime();
  if ((c.stage === "asked_price" || c.stage === "link_sent") && t - c.stageAt.getTime() <= HOT_STAGE_HOURS * HOUR) return "hot";
  if (c.lastAdReferralAt && t - c.lastAdReferralAt.getTime() <= HOT_AD_HOURS * HOUR && c.stage !== "quiet") return "hot";
  if (c.lastCustomerMessageAt && t - c.lastCustomerMessageAt.getTime() <= WARM_DAYS * DAY && c.stage !== "quiet") return "warm";
  return "cold";
}

/** Funnel: how many chats reached each forward stage (a booked chat counts for every step). */
export const FUNNEL_STEPS = ["new", "engaged", "asked_price", "link_sent", "booked"] as const;
export function reachedSteps(maxRank: number): (typeof FUNNEL_STEPS)[number][] {
  return FUNNEL_STEPS.filter((s) => RANK[s] <= maxRank);
}
export function stageRank(s: LeadStage): number {
  return RANK[s];
}
