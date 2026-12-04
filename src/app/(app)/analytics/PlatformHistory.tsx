import type { PlatformGroup } from "@/lib/meta/ads-map";
import type { HistoryReport } from "@/lib/marketing/history";
import { PLATFORM_FILL, PlatformDot } from "../marketing/PlatformSplit";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const ORDER: PlatformGroup[] = ["facebook", "instagram", "other"];
const NAME: Record<PlatformGroup, string> = { facebook: "FB", instagram: "IG", other: "Other" };

type Month = HistoryReport["platformMonths"][number];

/** Monthly bars stacked Facebook (bottom) → Instagram → Other. */
function Stacked({ title, rows, value, format, partial }: { title: string; rows: Month[]; value: (m: Month) => Record<PlatformGroup, number>; format: (n: number) => string; partial: string }) {
  const total = (m: Month) => ORDER.reduce((n, p) => n + value(m)[p], 0);
  const max = Math.max(1, ...rows.map(total));
  const w = 100 / rows.length;
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between text-xs text-muted">
        <span className="lbl text-ink">{title}</span>
        <span className="num">max {format(max)}</span>
      </figcaption>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-32 w-full" role="img" aria-label={`${title} by month and platform`}>
        <line x1="0" y1="40" x2="100" y2="40" className="stroke-line" strokeWidth="0.3" />
        {rows.map((m, i) => {
          const v = value(m);
          const tip = `${label(m.month)}${m.month === partial ? " (so far)" : ""}: ${ORDER.map((p) => `${NAME[p]} ${format(v[p])}`).join(" · ")}`;
          let y = 40;
          return (
            <g key={m.month} className={m.month === partial ? "opacity-40" : undefined}>
              <title>{tip}</title>
              <rect x={i * w} y="0" width={w} height="40" fill="transparent" />
              {ORDER.map((p) => {
                const h = (v[p] / max) * 38;
                if (h <= 0) return null;
                y -= h;
                return <rect key={p} x={i * w + w * 0.18} y={y} width={w * 0.64} height={h} className={PLATFORM_FILL[p]} />;
              })}
            </g>
          );
        })}
      </svg>
      <div className="mt-0.5 flex justify-between text-[10px] text-muted">
        <span>{label(rows[0].month)}</span>
        <span>{label(rows[rows.length - 1].month)}</span>
      </div>
    </figure>
  );
}

export function PlatformHistory({ h, showSpend, money }: { h: HistoryReport; showSpend: boolean; money: (n: number | null) => string }) {
  if (!h.platformMonths.length) return null;
  const num = (n: number) => Math.round(n).toLocaleString("en-PH");
  return (
    <section className="surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-extrabold tracking-tight">{showSpend ? "Spend by platform" : "Leads by platform"}</h2>
        <span className="lbl">monthly</span>
        <span className="ml-auto flex gap-3 text-[10px] text-muted">
          {ORDER.map((p) => (
            <span key={p} className="inline-flex items-center gap-1">
              <PlatformDot p={p} />
              {NAME[p]}
            </span>
          ))}
        </span>
      </div>
      <div className={showSpend ? "grid gap-4 md:grid-cols-2" : "grid gap-4"}>
        {showSpend && <Stacked title="Spend" rows={h.platformMonths} value={(m) => m.spend} format={(n) => money(n)} partial={h.currentMonth} />}
        <Stacked title="Leads (Meta)" rows={h.platformMonths} value={(m) => m.leads} format={num} partial={h.currentMonth} />
      </div>
    </section>
  );
}
