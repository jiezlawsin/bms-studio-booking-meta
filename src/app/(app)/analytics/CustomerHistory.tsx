import type { CustomerMonth } from "@/lib/customers/history";
import { InfoTip } from "@/components/InfoTip";
import { CustomerDot } from "../marketing/CustomerSplit";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const ORDER = ["new", "repeat", "unknown"] as const;
const FILL = { new: "fill-accent", repeat: "fill-ok", unknown: "fill-muted/50" } as const;
const NAME = { new: "New", repeat: "Repeat", unknown: "Not known yet" } as const;

/** Ad chats per month stacked New (bottom) → Repeat → Not known yet. */
export function CustomerHistory({ rows, currentMonth }: { rows: CustomerMonth[]; currentMonth: string }) {
  if (!rows.length) return null;
  const total = (m: CustomerMonth) => m.new + m.repeat + m.unknown;
  const max = Math.max(1, ...rows.map(total));
  const w = 100 / rows.length;
  return (
    <section className="surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-extrabold tracking-tight">Ad chats by customer</h2>
        <span className="lbl">monthly</span>
        <InfoTip className="text-muted" text="Customers who messaged from an ad, by whether they had booked before. Starts when the inbox started." />
        <span className="ml-auto flex gap-3 text-[10px] text-muted">
          {ORDER.map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <CustomerDot k={k} />
              {NAME[k]}
            </span>
          ))}
        </span>
      </div>
      <figure className="min-w-0">
        <figcaption className="mb-1 flex justify-end text-xs text-muted"><span className="num">max {max.toLocaleString("en-PH")}</span></figcaption>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-32 w-full" role="img" aria-label="Ad chats by month and customer type">
          <line x1="0" y1="40" x2="100" y2="40" className="stroke-line" strokeWidth="0.3" />
          {rows.map((m, i) => {
            let y = 40;
            return (
              <g key={m.month} className={m.month === currentMonth ? "opacity-40" : undefined}>
                <title>{`${label(m.month)}${m.month === currentMonth ? " (so far)" : ""}: ${ORDER.map((k) => `${NAME[k]} ${m[k]}`).join(" · ")}`}</title>
                <rect x={i * w} y="0" width={w} height="40" fill="transparent" />
                {ORDER.map((k) => {
                  const h = (m[k] / max) * 38;
                  if (h <= 0) return null;
                  y -= h;
                  return <rect key={k} x={i * w + w * 0.18} y={y} width={w * 0.64} height={h} className={FILL[k]} />;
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
    </section>
  );
}
