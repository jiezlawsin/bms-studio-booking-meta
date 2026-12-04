/**
 * Weekly digest: week math and the snapshot shape. Weeks run Monday 00:00 to Sunday 24:00,
 * Manila time (UTC+8, no DST). Pure; unit tested in week.test.ts.
 */
const DAY = 86_400_000;
const OFFSET = 8 * 3_600_000;

/** Monday (YYYY-MM-DD, Manila) of the week that holds `d`. */
export function weekOf(d: Date): string {
  const local = new Date(d.getTime() + OFFSET);
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - dow * DAY).toISOString().slice(0, 10);
}

/** Monday of the last complete week (the default week on the page). */
export function lastCompleteWeek(now = new Date()): string {
  return addWeeks(weekOf(now), -1);
}

export function addWeeks(week: string, n: number): string {
  return new Date(Date.parse(`${week}T00:00:00Z`) + n * 7 * DAY).toISOString().slice(0, 10);
}

export function isWeek(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && weekOf(new Date(Date.parse(`${s}T00:00:00Z`) - OFFSET)) === s;
}

/** The week as real instants [from, to), plus its Manila calendar days (ad insight dates). */
export function weekWindow(week: string): { from: Date; to: Date; firstDay: Date; lastDay: Date } {
  const firstDay = new Date(`${week}T00:00:00Z`);
  const from = new Date(firstDay.getTime() - OFFSET);
  return { from, to: new Date(from.getTime() + 7 * DAY), firstDay, lastDay: new Date(firstDay.getTime() + 6 * DAY) };
}

/** 0 (Monday) .. 6 (Sunday) for an instant inside the week starting at `from`. */
export function dayIndex(at: Date, from: Date): number {
  return Math.min(6, Math.max(0, Math.floor((at.getTime() - from.getTime()) / DAY)));
}

/** Manila hour 0..23 of an instant. */
export function manilaHour(at: Date): number {
  return new Date(at.getTime() + OFFSET).getUTCHours();
}

/** "Nov 24 – Nov 30" */
export function weekLabel(week: string): string {
  const f = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const { firstDay, lastDay } = weekWindow(week);
  return `${f(firstDay)} – ${f(lastDay)}`;
}

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface PlatformWeek {
  spend: number;
  leads: number;
  /** estimates: split by each ad's lead share per placement */
  booked: number;
  paid: number;
}

export interface AdWeek {
  id: string;
  spend: number;
  leads: number;
  /** linked bookings whose last-touch ad is this one */
  bookings: number;
  paid: number;
  /** share of this ad's leads (else spend) on Facebook vs Instagram, 0..1; null = no placement data */
  fbShare: number | null;
}

/**
 * One saved week (meta.weekly_digests.stats). Numbers and ids only: staff are user ids, ads are
 * ad ids, names are looked up when the page renders. No customer data.
 */
export interface WeekStats {
  v: 1;
  week: string;
  /** new inquiries: chats whose reply-time cycle started this week (imported history excluded) */
  chats: number;
  /** distinct customers who came from an ad this week */
  adChats: number;
  days: Array<{ chats: number; booked: number; firstReplySeconds: number | null }>;
  reply: { replies: number; firstMedian: number | null; allMedian: number | null; onTimePct: number | null; pastTarget: number };
  staff: Array<{ key: string; replies: number; median: number | null; onTimePct: number | null }>;
  /** the 4-hour block (Manila) with the slowest replies, when clearly slower than the week */
  slowSlot: { day: number; startHour: number; chats: number; median: number } | null;
  booked: { linked: number; notLinked: number; paid: number; new: number; repeat: number; bookingsNoChat: number };
  customers: { newChats: number; newBooked: number; repeatChats: number; repeatBooked: number };
  ads: { spend: number; leads: number; bookings: number; paid: number };
  platform: { facebook: PlatformWeek; instagram: PlatformWeek } | null;
  adRows: AdWeek[];
}

/** Numbers shown in the tiles (and compared week to week). null = no data. */
export function tileValues(s: WeekStats) {
  return {
    chats: s.chats,
    adChats: s.adChats,
    firstReply: s.reply.firstMedian,
    onTime: s.reply.onTimePct,
    booked: s.booked.linked + s.booked.notLinked,
    revenue: s.booked.paid,
    costPerBooking: s.ads.bookings > 0 ? s.ads.spend / s.ads.bookings : null,
    roas: s.ads.spend > 0 ? s.ads.paid / s.ads.spend : null,
  };
}
export type TileKey = keyof ReturnType<typeof tileValues>;

/** Average of each tile over the given weeks (weeks with no value for a tile are skipped). */
export function averageTiles(weeks: WeekStats[]): Record<TileKey, number | null> {
  const vals = weeks.map(tileValues);
  const keys = Object.keys(tileValues(emptyWeek("2000-01-03"))) as TileKey[];
  return Object.fromEntries(
    keys.map((k) => {
      const xs = vals.map((v) => v[k]).filter((x): x is number => x !== null);
      return [k, xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null];
    }),
  ) as Record<TileKey, number | null>;
}

export function emptyWeek(week: string): WeekStats {
  return {
    v: 1,
    week,
    chats: 0,
    adChats: 0,
    days: Array.from({ length: 7 }, () => ({ chats: 0, booked: 0, firstReplySeconds: null })),
    reply: { replies: 0, firstMedian: null, allMedian: null, onTimePct: null, pastTarget: 0 },
    staff: [],
    slowSlot: null,
    booked: { linked: 0, notLinked: 0, paid: 0, new: 0, repeat: 0, bookingsNoChat: 0 },
    customers: { newChats: 0, newBooked: 0, repeatChats: 0, repeatBooked: 0 },
    ads: { spend: 0, leads: 0, bookings: 0, paid: 0 },
    platform: null,
    adRows: [],
  };
}
