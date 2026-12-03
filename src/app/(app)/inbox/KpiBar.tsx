"use client";
import { formatPeso } from "@/lib/utils";
import type { DeskStats } from "@/lib/inbox/desk-stats";
import { CountUp } from "./bits";

export type { DeskStats };

/** Today's business numbers along the bottom of the inbox (Manila day). */
export function KpiBar({ stats }: { stats: DeskStats | null }) {
  const t = stats?.today;
  const conv = t && t.leads ? Math.round((t.booked / t.leads) * 100) : null;
  const cpl = t && t.adSpend !== null && t.fromAds ? t.adSpend / t.fromAds : null;
  const cells: { label: string; value: React.ReactNode; title?: string }[] = [
    { label: "Leads", value: t ? <CountUp value={t.leads} /> : "–", title: "New chats today (imports excluded)" },
    { label: "From ads", value: t ? <CountUp value={t.fromAds} /> : "–", title: "Customers who came from a Meta ad today" },
    { label: "Links sent", value: t ? <CountUp value={t.linksSent} /> : "–", title: "Chats that got their booking link today" },
    { label: "Booked", value: t ? <CountUp value={t.booked} /> : "–", title: "Bookings tied to a chat today (link, ad or staff)" },
    { label: "Conversion", value: conv === null ? "–" : `${conv}%`, title: "Booked ÷ leads, today" },
  ];
  if (t?.revenue !== null && t?.revenue !== undefined) cells.push({ label: "Revenue", value: <CountUp value={t.revenue} format={(n) => formatPeso(n)} />, title: "Paid on today's chat bookings (from the booking app)" });
  if (t?.adSpend !== null && t?.adSpend !== undefined) {
    cells.push({ label: "Ad spend", value: formatPeso(Math.round(t.adSpend)), title: "Today's Meta spend, as of the last ads sync" });
    cells.push({ label: "Cost / lead", value: cpl === null ? "–" : formatPeso(Math.round(cpl)), title: "Ad spend ÷ customers from ads" });
  }
  cells.push({ label: "On time · 7d", value: stats?.team.onTimePercent7d === null || !stats ? "–" : `${stats.team.onTimePercent7d}%`, title: "Replies inside the target, last 7 days" });

  return (
    <div className="flex items-center gap-x-6 gap-y-1 overflow-x-auto border-t border-line bg-panel px-4 py-2 [scrollbar-width:none]">
      <span className="lbl shrink-0 text-ink">Today</span>
      {cells.map((c) => (
        <div key={c.label} className="flex shrink-0 items-baseline gap-2" title={c.title}>
          <span className="lbl">{c.label}</span>
          <b className="num text-[15px] font-bold">{c.value}</b>
        </div>
      ))}
    </div>
  );
}
