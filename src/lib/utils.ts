import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatInTimeZone } from "date-fns-tz";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const PH_TZ = "Asia/Manila";

/** Compact time for lists: "4:31 PM" today, "Tue" this week, "Nov 28" otherwise (Manila time). */
export function shortTime(input: string | Date, now: Date = new Date()): string {
  const d = new Date(input);
  const day = (x: Date) => formatInTimeZone(x, PH_TZ, "yyyy-MM-dd");
  if (day(d) === day(now)) return formatInTimeZone(d, PH_TZ, "h:mm a");
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return formatInTimeZone(d, PH_TZ, "EEE");
  return formatInTimeZone(d, PH_TZ, "MMM d");
}

export function fullTime(input: string | Date): string {
  return formatInTimeZone(new Date(input), PH_TZ, "MMM d, yyyy h:mm a");
}

export function formatPeso(amount: number | string): string {
  return `₱${Number(amount).toLocaleString("en-PH", { minimumFractionDigits: 0 })}`;
}

/** "2h 14m left" / "closed" for Meta's 24-hour reply window. */
export function windowLeft(endsAt: string | Date | null, now: Date = new Date()): string | null {
  if (!endsAt) return null;
  const ms = new Date(endsAt).getTime() - now.getTime();
  if (ms <= 0) return "closed";
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}
