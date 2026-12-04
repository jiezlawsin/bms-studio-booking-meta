"use client";
import { useEffect, useState } from "react";
import { cn, shortTime } from "@/lib/utils";
import { formatDuration, slaState } from "@/lib/sla/engine";
import type { Platform } from "./types";
import { STAGE_LABEL, type LeadPriority, type LeadStage } from "@/lib/leads/stages";

export function Avatar({ name, src, size = 36 }: { name: string | null; src: string | null; size?: number }) {
  const initials = (name ?? "?").replace(/^@/, "").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-stone-200 text-xs font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300" style={{ width: size, height: size }}>
      {initials || "?"}
    </span>
  );
}

export function PlatformBadge({ platform, className }: { platform: Platform; className?: string }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 text-[10px] font-semibold uppercase tracking-wide",
        platform === "messenger" ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300" : "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
        className
      )}
      title={platform === "messenger" ? "Facebook Messenger" : "Instagram"}
    >
      {platform === "messenger" ? "FB" : "IG"}
    </span>
  );
}

export const STATUS_STYLE: Record<string, string> = {
  open: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  resolved: "bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
};

const TAG_STYLE: Record<string, string> = {
  stone: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-200",
  red: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  pink: "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
};

export function TagChip({ name, color, className }: { name: string; color: string; className?: string }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-medium", TAG_STYLE[color] ?? TAG_STYLE.stone, className)}>{name}</span>;
}

/** Re-renders every `ms` so countdowns move without refetching. */
export function useNow(ms = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const SLA_STYLE = {
  ok: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  overdue: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
} as const;

/**
 * Reply countdown for a waiting customer, computed in the browser from the due time the server
 * already sent (no polling). Long waits (e.g. overnight, outside chat hours) show the due time.
 */
export function SlaChip({ dueAt, warnAt, now, className }: { dueAt: string | null; warnAt: string | null; now: Date; className?: string }) {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  const state = slaState(now, warnAt ? new Date(warnAt) : null, due)!;
  const diff = Math.round((due.getTime() - now.getTime()) / 1000);
  const label =
    state === "overdue" ? `Overdue ${formatDuration(-diff)}` : diff > 3600 ? `Reply by ${shortTime(due, now)}` : `Reply in ${formatDuration(diff)}`;
  return (
    <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", SLA_STYLE[state], className)} title={`Reply target: ${due.toLocaleString()}`}>
      {label}
    </span>
  );
}

const STAGE_STYLE: Record<string, string> = {
  new: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
  engaged: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  asked_price: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  link_sent: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  booked: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  quiet: "bg-stone-200 text-stone-500 dark:bg-stone-800 dark:text-stone-400",
  lost: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
};

export function StageChip({ stage, byStaff, className }: { stage: LeadStage; byStaff?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-medium", STAGE_STYLE[stage] ?? STAGE_STYLE.new, className)} title={byStaff ? "Stage set by staff" : "Stage set automatically"}>
      {STAGE_LABEL[stage] ?? stage}
      {byStaff && <span aria-hidden> ·✎</span>}
    </span>
  );
}

const PRIORITY_STYLE: Record<LeadPriority, string> = {
  hot: "bg-red-600 text-white",
  warm: "bg-amber-400 text-amber-950",
  cold: "bg-sky-200 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
};
const PRIORITY_LABEL: Record<LeadPriority, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };
const PRIORITY_HINT: Record<LeadPriority, string> = {
  hot: "Asked price, got the booking link or came from an ad recently: follow up first",
  warm: "Active in the last 7 days",
  cold: "Quiet for a while",
};

export function PriorityBadge({ priority, className }: { priority: LeadPriority | null; className?: string }) {
  if (!priority) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold", PRIORITY_STYLE[priority], className)} title={PRIORITY_HINT[priority]}>
      {PRIORITY_LABEL[priority]}
    </span>
  );
}
