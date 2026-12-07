/**
 * Follow-ups page (jiez, 5 Dec 2026): who to follow up today and the next days, from the
 * customer's preferred shoot date (conversations."prefDate", read from chats) and visit plan
 * (walk-in / reserve / either). Replaces rereading every "Follow up" tag each morning.
 *
 * Pure helpers (unit tested, also used by the page). The loader is in ./follow-ups-server.ts.
 */
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

const TZ = "Asia/Manila";
export const STRIP_DAYS = 7; // today + 6
export const PASSED_DAYS = 2; // "date passed, not booked" looks back this far

export interface FollowUpRow {
  id: string;
  name: string;
  contactId: string;
  hasPhoto: boolean;
  platform: "messenger" | "instagram";
  priority: string | null;
  stage: string;
  assignedUserId: string | null;
  /** yyyy-MM-dd for an exact day, else null. */
  day: string | null;
  dateKind: string | null;
  dateLabel: string | null;
  dateEvidence: string | null;
  visit: string | null;
  lead: string;
  lastMessageAt: string;
  lastCustomerMessageAt: string | null;
  lastStaffReplyAt: string | null;
  followUpAt: string | null;
  slaDueAt: string | null;
  preview: string | null;
}

export interface FollowUpData {
  today: string;
  /** Today + 6 days: count and possible walk-ins per day. */
  strip: { day: string; count: number; walkins: number }[];
  later: number;
  noDay: number;
  rows: FollowUpRow[];
  /** Chats with no exact day (no date yet, a week or a month), hot or warm, newest first. */
  noDayRows: FollowUpRow[];
  laterRows: FollowUpRow[];
}

/** Manila calendar day for a time, as yyyy-MM-dd. */
export const manilaDay = (d: Date) => formatInTimeZone(d, TZ, "yyyy-MM-dd");

/** yyyy-MM-dd plus n days. */
export function addDays(day: string, n: number): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Start of a Manila day as a UTC instant. */
export const dayStart = (day: string) => fromZonedTime(`${day}T00:00:00`, TZ);

/** Followed up = any staff message in the chat today (Manila), so nobody has to tick anything. */
export function followedUpToday(r: Pick<FollowUpRow, "lastStaffReplyAt">, today: string): boolean {
  return !!r.lastStaffReplyAt && manilaDay(new Date(r.lastStaffReplyAt)) === today;
}

const PRIORITY_RANK: Record<string, number> = { hot: 0, warm: 1, cold: 2 };
const VISIT_RANK: Record<string, number> = { either: 0, walkin: 1, reserve: 2, unsure: 3 };

/**
 * Order inside a list: not yet followed up today first, then hot → warm → cold, then those who
 * might just walk in, then whoever wrote last most recently.
 */
export function sortFollowUps(rows: FollowUpRow[], today: string): FollowUpRow[] {
  const key = (r: FollowUpRow) => [
    followedUpToday(r, today) ? 1 : 0,
    PRIORITY_RANK[r.priority ?? ""] ?? 3,
    VISIT_RANK[r.visit ?? ""] ?? 4,
    -new Date(r.lastCustomerMessageAt ?? r.lastMessageAt).getTime(),
  ];
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
}

export interface FollowUpSections {
  shoot: FollowUpRow[];
  due: FollowUpRow[];
  passed: FollowUpRow[];
  coming: FollowUpRow[];
}

/**
 * Splits the loaded rows for one day. For today: shoot date today, follow-ups due (not already in
 * the first list), date passed in the last 2 days, and the next 2 days. For another day: just
 * that day's shoot dates.
 */
export function sectionsFor(rows: FollowUpRow[], selected: string, today: string): FollowUpSections {
  const shoot = sortFollowUps(rows.filter((r) => r.day === selected && r.dateKind === "day"), today);
  if (selected !== today) return { shoot, due: [], passed: [], coming: [] };
  const taken = new Set(shoot.map((r) => r.id));
  const endOfToday = dayStart(addDays(today, 1));
  const due = sortFollowUps(rows.filter((r) => !taken.has(r.id) && r.followUpAt && new Date(r.followUpAt) < endOfToday), today);
  for (const r of due) taken.add(r.id);
  const passed = sortFollowUps(rows.filter((r) => !taken.has(r.id) && r.dateKind === "day" && r.day && r.day < today && r.day >= addDays(today, -PASSED_DAYS)), today);
  const coming = rows
    .filter((r) => !taken.has(r.id) && r.dateKind === "day" && r.day && r.day > today && r.day <= addDays(today, 2))
    .sort((a, b) => (a.day! < b.day! ? -1 : a.day! > b.day! ? 1 : 0) || (PRIORITY_RANK[a.priority ?? ""] ?? 3) - (PRIORITY_RANK[b.priority ?? ""] ?? 3));
  return { shoot, due, passed, coming };
}

/** The day strip: today + 6, with possible walk-ins (walk-in or either). */
export function buildStrip(rows: FollowUpRow[], today: string): FollowUpData["strip"] {
  return Array.from({ length: STRIP_DAYS }, (_, i) => {
    const day = addDays(today, i);
    const on = rows.filter((r) => r.dateKind === "day" && r.day === day);
    return { day, count: on.length, walkins: on.filter((r) => r.visit === "walkin" || r.visit === "either").length };
  });
}

