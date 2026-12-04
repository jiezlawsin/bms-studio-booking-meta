"use client";
import { cn } from "@/lib/utils";
import type { DeskStats } from "@/lib/inbox/desk-stats";
import { CountUp } from "./bits";

export type { DeskStats };

const min = (s: number | null | undefined) => (s === null || s === undefined ? null : Math.max(0, Math.round(s / 60)));

/** Team stats for today along the bottom of the inbox (Manila day). No money here: that lives on Ads. */
export function KpiBar({ stats }: { stats: DeskStats | null }) {
  const t = stats?.today;
  const tm = stats?.team;
  const cells: { label: string; value: React.ReactNode; title: string; tone?: "accent" | "danger" | "ok" }[] = [
    { label: "First reply", value: min(tm?.firstMedianSeconds) === null ? "–" : `${min(tm?.firstMedianSeconds)}m`, title: "Median time to the first reply today (chat hours)" },
    { label: "Avg reply", value: min(tm?.avgSeconds) === null ? "–" : `${min(tm?.avgSeconds)}m`, title: "Average time to any reply today (chat hours)" },
    { label: "Waiting", value: tm ? <CountUp value={tm.waiting} /> : "–", title: "Customers waiting for a reply now" },
    { label: "Due soon", value: tm ? <CountUp value={tm.dueSoon} /> : "–", title: "Past the warning time, not yet late", tone: tm?.dueSoon ? "accent" : undefined },
    { label: "Breach", value: tm ? <CountUp value={tm.overdue} /> : "–", title: "Past the reply target now", tone: tm?.overdue ? "danger" : undefined },
    { label: "On time · 7d", value: tm?.onTimePercent7d == null ? "–" : `${tm.onTimePercent7d}%`, title: "Replies inside the target, last 7 days" },
    { label: "Leads", value: t ? <CountUp value={t.leads} /> : "–", title: "New chats today (imports excluded)" },
    { label: "Repeat", value: t ? <CountUp value={t.repeat} /> : "–", title: "Of today's new chats, customers who booked with us before", tone: t?.repeat ? "ok" : undefined },
    { label: "Links sent", value: t ? <CountUp value={t.linksSent} /> : "–", title: "Chats that got their booking link today" },
    { label: "Booked", value: t ? <CountUp value={t.booked} /> : "–", title: "Bookings tied to a chat today" },
  ];

  return (
    <div className="flex items-center gap-x-5 overflow-x-auto border-t border-line bg-panel px-4 py-1.5 [scrollbar-width:none]">
      <span className="lbl shrink-0 text-[9px] text-ink">Team · today</span>
      {cells.map((c, i) => (
        <div key={c.label} className={cn("flex shrink-0 items-baseline gap-1.5", i === 6 && "ml-auto border-l border-line pl-5")} title={c.title}>
          <span className="lbl text-[9px]">{c.label}</span>
          <b className={cn("num text-[11.5px] font-bold", c.tone === "accent" && "text-accent", c.tone === "danger" && "text-danger", c.tone === "ok" && "text-ok")}>{c.value}</b>
        </div>
      ))}
    </div>
  );
}
