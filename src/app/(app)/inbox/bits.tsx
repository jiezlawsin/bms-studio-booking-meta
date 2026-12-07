"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDuration, slaState } from "@/lib/sla/engine";
import { shortTime } from "@/lib/utils";
import type { Platform } from "./types";
import { FUNNEL_STEPS, STAGE_LABEL, type LeadPriority, type LeadStage } from "@/lib/leads/stages";

/**
 * Customer photo: our stored copy through /api/media (Meta's links expire), falling back to
 * initials. `contactId` + `hasPhoto` use the stored copy; `src` is for other images.
 */
export function Avatar({ name, src, contactId, hasPhoto, size = 32, className }: { name: string | null; src?: string | null; contactId?: string; hasPhoto?: boolean; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const initials = (name ?? "?").replace(/^@/, "").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const url = contactId && hasPhoto !== false ? `/api/media/contact/${contactId}` : src ?? null;
  return url && !broken ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} className={cn("shrink-0 rounded-full bg-chip object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-chip font-mono text-[10px] font-semibold text-card-muted", className)} style={{ width: size, height: size }}>
      {initials || "?"}
    </span>
  );
}

export function PlatformBadge({ platform, className }: { platform: Platform; className?: string }) {
  return (
    <span className={cn("pill", platform === "messenger" ? "bg-[#dfe8ff] text-[#2851c9]" : "bg-[#ffe0ee] text-[#b72a6b]", className)} title={platform === "messenger" ? "Facebook Messenger" : "Instagram"}>
      {platform === "messenger" ? "FB" : "IG"}
    </span>
  );
}

export const STATUS_STYLE: Record<string, string> = {
  open: "bg-ok/15 text-ok",
  pending: "bg-accent/15 text-accent",
  resolved: "bg-chip text-card-muted",
};

const TAG_STYLE: Record<string, string> = {
  stone: "bg-[#ece4d9] text-[#5b4f46]",
  red: "bg-[#ffd9da] text-[#b4232a]",
  orange: "bg-[#ffe4cc] text-[#a24b0b]",
  amber: "bg-[#fdebc8] text-[#8a5a06]",
  emerald: "bg-[#d9f2e4] text-[#1d7a4c]",
  sky: "bg-[#d7eef7] text-[#0e6f8f]",
  violet: "bg-[#e9e1fb] text-[#5b3fb0]",
  pink: "bg-[#fde0ee] text-[#b72a6b]",
};

export function TagChip({ name, color, className }: { name: string; color: string; className?: string }) {
  return <span className={cn("pill normal-case tracking-normal", TAG_STYLE[color] ?? TAG_STYLE.stone, className)}>{name}</span>;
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
  ok: "bg-[#ece4d9] text-[#5b4f46]",
  warning: "bg-[#fde3c8] text-[#9a4a0c]",
  overdue: "bg-danger text-white",
} as const;

/**
 * Reply countdown for a waiting customer, computed in the browser from the due time the server
 * already sent (no polling). "Breach" once the target has passed. Long waits (e.g. overnight,
 * outside chat hours) show the due time. With `pausedLabel`, a chat where we replied last shows
 * that the clock is paused.
 */
export function SlaChip({ dueAt, warnAt, now, paused, className }: { dueAt: string | null; warnAt: string | null; now: Date; paused?: boolean; className?: string }) {
  if (!dueAt) {
    return paused ? (
      <span className={cn("shrink-0 whitespace-nowrap rounded-md border border-dashed border-card-line px-1.5 py-[3px] font-mono text-[10px] font-medium leading-none text-card-muted", className)} title="We replied last. The reply clock starts again when the customer writes.">
        Paused
      </span>
    ) : null;
  }
  const due = new Date(dueAt);
  const state = slaState(now, warnAt ? new Date(warnAt) : null, due)!;
  const diff = Math.round((due.getTime() - now.getTime()) / 1000);
  const label = state === "overdue" ? `Breach · ${formatDuration(-diff)} over` : diff > 3600 ? `Reply by ${shortTime(due, now)}` : `Reply in ${formatDuration(diff)}`;
  return (
    <span className={cn("shrink-0 whitespace-nowrap rounded-md px-1.5 py-[3px] font-mono text-[10px] font-semibold leading-none", SLA_STYLE[state], className)} title={`Reply target: ${due.toLocaleString()}`}>
      {label}
    </span>
  );
}

export function StageChip({ stage, byStaff, className }: { stage: LeadStage; byStaff?: boolean; className?: string }) {
  const tone =
    stage === "booked" ? "border-transparent bg-[#d9f2e4] text-[#1d7a4c]" : stage === "lost" ? "border-transparent bg-[#ffd9da] text-[#b4232a]" : stage === "quiet" ? "border-card-line text-card-muted opacity-70" : "border-card-line text-card-muted";
  return (
    <span className={cn("pill border bg-transparent", tone, className)} title={byStaff ? "Stage set by staff" : "Stage set automatically"}>
      {STAGE_LABEL[stage] ?? stage}
      {byStaff && <span aria-hidden>&nbsp;✎</span>}
    </span>
  );
}

const PRIORITY_STYLE: Record<LeadPriority, string> = {
  hot: "bg-[#ef5a5f] text-white",
  warm: "bg-[#f6b04a] text-[#3a2104]",
  cold: "bg-[#cfeaf3] text-[#155a72]",
};
const PRIORITY_HINT: Record<LeadPriority, string> = {
  hot: "Asked price, got the booking link or came from an ad recently: follow up first",
  warm: "Active in the last 7 days",
  cold: "Quiet for a while",
};

export function PriorityBadge({ priority, className }: { priority: LeadPriority | null; className?: string }) {
  if (!priority) return null;
  return (
    <span className={cn("pill", PRIORITY_STYLE[priority], className)} title={PRIORITY_HINT[priority]}>
      {priority}
    </span>
  );
}

const STEP_SHORT: Record<(typeof FUNNEL_STEPS)[number], string> = { new: "New", engaged: "Engaged", asked_price: "Asked price", link_sent: "Link sent", booked: "Booked" };

/** New → Engaged → Asked price → Link sent → Booked, with the current step pulsing. */
export function StageSteps({ stage, maxRank }: { stage: LeadStage; maxRank: number }) {
  const idx = FUNNEL_STEPS.indexOf(stage as (typeof FUNNEL_STEPS)[number]);
  const reached = idx >= 0 ? idx : maxRank;
  return (
    <div>
      <div className="mt-2.5 grid grid-cols-5 gap-1">
        {FUNNEL_STEPS.map((s, i) => (
          <i
            key={s}
            style={{ transitionDelay: `${i * 90}ms` }}
            className={cn(
              "h-1.5 rounded-full transition-colors duration-500",
              i < reached || (i === reached && s === "booked") ? "bg-info" : i === reached && idx >= 0 ? "animate-soft-blink bg-info" : "bg-card-line"
            )}
          />
        ))}
      </div>
      <div className="mt-1 grid grid-cols-5 gap-1 font-mono text-[8.5px] uppercase leading-tight tracking-[0.04em] text-card-muted">
        {FUNNEL_STEPS.map((s, i) => (
          <span key={s} className={cn(i <= reached && "text-card-ink")}>{STEP_SHORT[s]}</span>
        ))}
      </div>
    </div>
  );
}

/** Animated number (count-up on first show and on change). */
export function CountUp({ value, format = (n: number) => n.toLocaleString(), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const from = shown;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 800);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(from + (value - from) * e);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <span className={className}>{format(Math.round(shown))}</span>;
}

/**
 * A pill-shaped dropdown whose label is always centred: a plain span shows the value and an
 * invisible native select on top handles the choice (Safari ignores text-align on selects).
 */
export function PillSelect<T extends string>({ value, options, onChange, className, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string; label: string }) {
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <span className={cn("btn relative justify-center gap-1 px-3", className)}>
      <span>{current}</span>
      <svg viewBox="0 0 10 10" className="h-2 w-2 opacity-60" aria-hidden><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label} className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </span>
  );
}

export type CustomerType = "new" | "repeat" | "maybe";

/**
 * New vs repeat customer chip (src/lib/customers/customer-type.ts). In lists only Repeat and
 * Repeat? show (showNew adds New, e.g. on booked cards), so the list stays quiet.
 */
export function CustomerBadge({ type, past, showNew, className }: { type: string | null | undefined; past?: number; showNew?: boolean; className?: string }) {
  if (type === "repeat")
    return (
      <span className={cn("pill bg-[#e4f3ea] text-[#1d7a4c]", className)} title="Booked with us before this inquiry">
        Repeat{past && past > 1 ? ` ×${past}` : ""}
      </span>
    );
  if (type === "maybe")
    return (
      <span className={cn("pill border border-dashed border-[#1d7a4c] text-[#1d7a4c]", className)} title="Same name as a past booking: confirm in the lead panel">
        Repeat?
      </span>
    );
  if (type === "new" && showNew)
    return (
      <span className={cn("pill bg-accent/15 text-accent", className)} title="First booking with us">
        New
      </span>
    );
  return null;
}

const VISIT_STYLE: Record<string, [string, string]> = {
  walkin: ["Walk-in", "bg-[#2f8f5f] text-white"],
  reserve: ["Reserve", "bg-[#1e7fa0] text-white"],
  either: ["Walk-in or reserve", "border border-[#2f8f5f] bg-white text-[#1b1513]"],
  unsure: ["Not sure", "bg-chip text-card-muted"],
};

/** Walk-in / Reserve / Either chip (nothing when not known). `short` shows "Either". */
export function VisitChip({ plan, short, className }: { plan: string | null | undefined; short?: boolean; className?: string }) {
  const s = plan ? VISIT_STYLE[plan] : null;
  if (!s) return null;
  return <span className={cn("pill", s[1], className)}>{short && plan === "either" ? "Either" : s[0]}</span>;
}

const dayDiff = (day: string, today: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/**
 * Preferred shoot date chip: Today (amber), Tmrw, a weekday within the week, a date later on, red
 * once passed. `time` adds the time part of the label ("Today · 4 PM").
 */
export function ShootDateChip({ day, kind, label, today, time = false, className }: { day: string | null; kind: string | null; label?: string | null; today: string; time?: boolean; className?: string }) {
  if (!kind) return null;
  if (kind !== "day" || !day) {
    const text = kind === "none" ? "No date yet" : (label ?? "").split(" · ")[0] || "—";
    return <span className={cn("pill bg-chip text-card-muted", className)}>{text}</span>;
  }
  const d = dayDiff(day, today);
  const at = new Date(`${day}T04:00:00Z`);
  const t = time && label?.includes(" · ") ? ` · ${label.split(" · ").pop()}` : "";
  const text =
    d === 0 ? "Today" : d === 1 ? "Tmrw" : d === -1 ? "Yesterday" : d > 1 && d < 7 ? at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const tone = d === 0 ? "bg-accent text-accent-ink" : d < 0 ? "bg-danger text-white" : d <= 2 ? "bg-[#fdebc8] text-[#8a5a06]" : "bg-chip text-card-ink";
  return <span className={cn("pill", tone, className)} title={label ?? undefined}>{text}{t}</span>;
}
