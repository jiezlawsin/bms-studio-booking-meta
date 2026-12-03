/**
 * SLA engine: pure time math, no database. Everything here is unit tested (engine.test.ts).
 *
 * Rules (docs/architecture-and-plan.md, "SLA engine"):
 * - An obligation opens on the first customer message after the last human reply. Further
 *   customer messages join it until a human reply (staff in the inbox, or Business Suite) closes it.
 * - The first obligation of a cycle is "first", later ones "subsequent". A message on a resolved
 *   conversation starts a new cycle.
 * - Timers run only inside chat hours. With no chat hours set, they run around the clock.
 */

export type ObligationKind = "first" | "subsequent";

/** "HH:MM" local open/close for one weekday, or null when closed all day. close may be "24:00". */
export interface DayHours {
  open: string;
  close: string;
}

/** Keyed by weekday, 0 = Sunday … 6 = Saturday. */
export type ChatHours = Partial<Record<"0" | "1" | "2" | "3" | "4" | "5" | "6", DayHours | null>>;

export interface SlaConfig {
  firstResponseMinutes: number;
  nextResponseMinutes: number;
  warnPercent: number;
  /** null = timers run 24/7 */
  chatHours: ChatHours | null;
}

/** The studio is in Manila (UTC+8, no daylight saving), so a fixed offset is exact. */
export const UTC_OFFSET_MINUTES = 8 * 60;
const OFFSET_MS = UTC_OFFSET_MINUTES * 60_000;
const DAY_MS = 86_400_000;
/** Search horizon for the next open window; beyond this the hours are treated as missing. */
const MAX_DAYS = 31;

export const DEFAULT_SLA_CONFIG: SlaConfig = {
  firstResponseMinutes: 5,
  nextResponseMinutes: 10,
  warnPercent: 80,
  chatHours: null,
};

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;

export function parseHHMM(s: string): number | null {
  if (!HHMM.test(s)) return null;
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

/** Valid open-close minutes for a day, or null when closed / invalid. */
function dayWindow(hours: ChatHours, weekday: number): [number, number] | null {
  const d = hours[String(weekday) as keyof ChatHours];
  if (!d) return null;
  const open = parseHHMM(d.open);
  const close = parseHHMM(d.close);
  if (open === null || close === null || close <= open) return null;
  return [open, close];
}

/** True when at least one weekday has a usable window. Otherwise timers fall back to 24/7. */
export function hasChatHours(hours: ChatHours | null | undefined): hours is ChatHours {
  if (!hours) return false;
  for (let d = 0; d < 7; d++) if (dayWindow(hours, d)) return true;
  return false;
}

/** Start of the local (Manila) day containing `t`, as a UTC epoch ms. */
function localDayStart(t: number): number {
  return Math.floor((t + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS;
}

function weekdayOf(dayStart: number): number {
  return new Date(dayStart + OFFSET_MS).getUTCDay();
}

/** Open intervals [start, end) in UTC ms, starting with the local day that contains `from`. */
function openIntervals(hours: ChatHours, from: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let day = localDayStart(from);
  for (let i = 0; i < MAX_DAYS; i++, day += DAY_MS) {
    const w = dayWindow(hours, weekdayOf(day));
    if (w) out.push([day + w[0] * 60_000, day + w[1] * 60_000]);
  }
  return out;
}

/** Seconds between a and b that fall inside chat hours (wall-clock seconds when none are set). */
export function businessSecondsBetween(a: Date, b: Date, hours: ChatHours | null): number {
  const start = a.getTime();
  const end = b.getTime();
  if (end <= start) return 0;
  if (!hasChatHours(hours)) return Math.round((end - start) / 1000);
  let total = 0;
  let day = localDayStart(start);
  // Walk local days; spans longer than a year are unrealistic for a chat, cap the loop.
  for (let i = 0; i < 366 && day < end; i++, day += DAY_MS) {
    const w = dayWindow(hours, weekdayOf(day));
    if (!w) continue;
    const s = Math.max(start, day + w[0] * 60_000);
    const e = Math.min(end, day + w[1] * 60_000);
    if (e > s) total += e - s;
  }
  return Math.round(total / 1000);
}

/** The moment `seconds` of chat-hours time have passed after `start`. */
export function addBusinessSeconds(start: Date, seconds: number, hours: ChatHours | null): Date {
  const t = start.getTime();
  if (!hasChatHours(hours)) return new Date(t + seconds * 1000);
  let remaining = seconds * 1000;
  for (const [s, e] of openIntervals(hours, t)) {
    const from = Math.max(s, t);
    if (from >= e) continue;
    if (from + remaining <= e) return new Date(from + remaining);
    remaining -= e - from;
  }
  return new Date(t + seconds * 1000); // unreachable with valid hours; keeps a sane fallback
}

export function targetSeconds(kind: ObligationKind, cfg: SlaConfig): number {
  return (kind === "first" ? cfg.firstResponseMinutes : cfg.nextResponseMinutes) * 60;
}

export interface OpenPlan {
  kind: ObligationKind;
  cycle: number;
  targetSeconds: number;
  dueAt: Date;
  warnAt: Date;
}

/**
 * What a customer message does to the SLA state of its conversation.
 * Returns null when it joins an already open obligation (or arrives out of order, before the last
 * human reply, which can happen when webhooks are retried).
 */
export function planCustomerMessage(input: {
  at: Date;
  cfg: SlaConfig;
  currentCycle: number;
  conversationWasResolved: boolean;
  hasOpenObligation: boolean;
  lastHumanReplyAt: Date | null;
}): OpenPlan | null {
  if (input.hasOpenObligation) return null;
  if (input.lastHumanReplyAt && input.at < input.lastHumanReplyAt) return null;
  const newCycle = input.currentCycle === 0 || input.conversationWasResolved;
  const kind: ObligationKind = newCycle ? "first" : "subsequent";
  const cycle = newCycle ? input.currentCycle + 1 : input.currentCycle;
  const target = targetSeconds(kind, input.cfg);
  const warnSeconds = Math.floor((target * Math.min(Math.max(input.cfg.warnPercent, 1), 100)) / 100);
  return {
    kind,
    cycle,
    targetSeconds: target,
    dueAt: addBusinessSeconds(input.at, target, input.cfg.chatHours),
    warnAt: addBusinessSeconds(input.at, warnSeconds, input.cfg.chatHours),
  };
}

export interface ClosePlan {
  wallSeconds: number;
  businessSeconds: number;
  breached: boolean;
}

/** Durations for an obligation closed at `closedAt`. Breached means the reply came after the due time. */
export function planClose(input: { openedAt: Date; dueAt: Date; closedAt: Date; hours: ChatHours | null }): ClosePlan {
  const closedAt = input.closedAt < input.openedAt ? input.openedAt : input.closedAt;
  return {
    wallSeconds: Math.round((closedAt.getTime() - input.openedAt.getTime()) / 1000),
    businessSeconds: businessSecondsBetween(input.openedAt, closedAt, input.hours),
    breached: closedAt > input.dueAt,
  };
}

export type SlaState = "ok" | "warning" | "overdue";

export function slaState(now: Date, warnAt: Date | null, dueAt: Date | null): SlaState | null {
  if (!dueAt) return null;
  if (now >= dueAt) return "overdue";
  if (warnAt && now >= warnAt) return "warning";
  return "ok";
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** "45s", "4m", "1h 05m", "2d 3h": short labels for countdowns and reports. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
