import Link from "next/link";
import { cn } from "@/lib/utils";
import { HISTORY_RANGES, type HistoryRange, type HistoryReport } from "@/lib/marketing/history";
import type { BlendedMonth } from "@/lib/marketing/blended";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const num = (n: number) => n.toLocaleString("en-PH");

const TONE: Record<string, string> = {
  good: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  warn: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  info: "border-stone-200 bg-stone-50 text-stone-800 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200",
};
const TONE_WORD: Record<string, string> = { good: "Good", warn: "Look at this", info: "Note" };

/** One single-series monthly bar chart (one axis, no legend: the title names it). */
function Bars({ title, rows, value, format, partial, className }: {
  title: string;
  rows: BlendedMonth[];
  value: (r: BlendedMonth) => number;
  format: (n: number) => string;
  partial: string;
  className: string;
}) {
  const max = Math.max(1, ...rows.map(value));
  const w = 100 / rows.length;
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between text-xs text-stone-500">
        <span className="font-medium text-stone-700 dark:text-stone-300">{title}</span>
        <span className="tabular-nums">max {format(max)}</span>
      </figcaption>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label={`${title} by month`}>
        <line x1="0" y1="40" x2="100" y2="40" className="stroke-stone-300 dark:stroke-stone-700" strokeWidth="0.3" />
        {rows.map((r, i) => {
          const h = (value(r) / max) * 38;
          return (
            <g key={r.month}>
              <rect x={i * w} y="0" width={w} height="40" fill="transparent">
                <title>{`${label(r.month)}${r.month === partial ? " (so far)" : ""}: ${format(value(r))}`}</title>
              </rect>
              {h > 0 && (
                <rect x={i * w + w * 0.18} y={40 - h} width={w * 0.64} height={h} rx="0.6" className={cn(className, r.month === partial && "opacity-40")}>
                  <title>{`${label(r.month)}${r.month === partial ? " (so far)" : ""}: ${format(value(r))}`}</title>
                </rect>
              )}
            </g>
          );
        })}
      </svg>
      <div className="mt-0.5 flex justify-between text-[10px] text-stone-500">
        <span>{label(rows[0].month)}</span>
        <span>{label(rows[rows.length - 1].month)}</span>
      </div>
    </figure>
  );
}

function Stat({ label: l, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 p-3 dark:border-stone-800">
      <div className="text-xs text-stone-500">{l}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
    </div>
  );
}

export function HistorySection({ h, hist, range, showSpend, money }: {
  h: HistoryReport;
  hist: HistoryRange;
  range: string;
  showSpend: boolean;
  money: (n: number | null) => string;
}) {
  const s = h.summary;
  const t = s.totals;
  const noSpend = s.monthsWithSpend === 0;
  return (
    <section className="space-y-4 rounded-lg border border-stone-200 p-4 dark:border-stone-800">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="font-semibold">Ads vs real bookings</h2>
          <p className="text-xs text-stone-500">Meta ad spend per month next to the booking app&apos;s confirmed bookings and received payments. Works for history too: no tagging needed.</p>
        </div>
        <div className="ml-auto flex gap-1">
          {(Object.keys(HISTORY_RANGES) as HistoryRange[]).map((k) => (
            <Link key={k} href={`/marketing?range=${range}&hist=${k}`} className={cn("rounded-md px-2.5 py-1 text-xs font-medium", k === hist ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800")}>
              {HISTORY_RANGES[k]}
            </Link>
          ))}
        </div>
      </div>

      {noSpend && (
        <p className="rounded-md border border-stone-200 bg-stone-50 p-2 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300">
          No monthly ad spend loaded yet. Press Sync (the first sync loads up to 3 years) to compare with bookings.
        </p>
      )}

      <div className={cn("grid grid-cols-2 gap-3", showSpend ? "md:grid-cols-4" : "md:grid-cols-3")}>
        {showSpend && <Stat label="Paid revenue per ₱1 of ads" value={t.revenuePerPeso === null ? "–" : `₱${t.revenuePerPeso.toFixed(2)}`} hint={`${money(t.paid)} received ÷ ${money(t.spend)} spent`} />}
        {showSpend && <Stat label="Ad spend per new customer" value={money(t.costPerNewCustomer)} hint={s.targets.costPerNewCustomer !== null ? `Best months: ${money(s.targets.costPerNewCustomer)}` : undefined} />}
        <Stat label="New customers" value={num(t.newCustomers)} hint={`${num(t.repeatBookings)} repeat bookings · ${num(t.bookings)} total`} />
        <Stat label="Average booking" value={money(s.avgBookingValue)} hint={t.cancelled ? `${num(t.cancelled)} cancelled` : undefined} />
      </div>

      {s.insights.length > 0 && (
        <ul className="space-y-1.5">
          {s.insights
            .filter((i) => showSpend || !/₱/.test(i.text))
            .map((i, n) => (
              <li key={n} className={cn("rounded-md border px-3 py-2 text-sm", TONE[i.tone])}>
                <span className="mr-1.5 text-xs font-semibold uppercase tracking-wide opacity-70">{TONE_WORD[i.tone]}</span>
                {i.text}
              </li>
            ))}
        </ul>
      )}

      <div className={cn("grid gap-4", showSpend ? "md:grid-cols-3" : "md:grid-cols-1")}>
        {showSpend && <Bars title="Ad spend" rows={h.rows} value={(r) => r.spend} format={(n) => money(n)} partial={h.currentMonth} className="fill-stone-500 dark:fill-stone-400" />}
        <Bars title="New customers" rows={h.rows} value={(r) => r.newCustomers} format={num} partial={h.currentMonth} className="fill-sky-600 dark:fill-sky-400" />
        {showSpend && <Bars title="Paid revenue" rows={h.rows} value={(r) => r.paid} format={(n) => money(n)} partial={h.currentMonth} className="fill-emerald-600 dark:fill-emerald-400" />}
      </div>

      <details>
        <summary className="cursor-pointer text-xs font-medium text-stone-600 dark:text-stone-300">Month by month table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-500">
                <th className="pb-1 pr-3 font-medium">Month</th>
                {showSpend && <th className="pb-1 pr-3 text-right font-medium">Ad spend</th>}
                <th className="pb-1 pr-3 text-right font-medium">Ad chats</th>
                <th className="pb-1 pr-3 text-right font-medium">Bookings</th>
                <th className="pb-1 pr-3 text-right font-medium">New</th>
                <th className="pb-1 pr-3 text-right font-medium">Repeat</th>
                {showSpend && <th className="pb-1 pr-3 text-right font-medium">Paid revenue</th>}
                {showSpend && <th className="pb-1 pr-3 text-right font-medium">Per new customer</th>}
                {showSpend && <th className="pb-1 text-right font-medium" title="Paid revenue ÷ ad spend">Revenue per ₱1</th>}
              </tr>
            </thead>
            <tbody>
              {[...h.rows].reverse().map((r) => (
                <tr key={r.month} className="border-t border-stone-100 dark:border-stone-800">
                  <td className="py-1.5 pr-3">{label(r.month)}{r.month === h.currentMonth && <span className="ml-1 text-xs text-stone-500">so far</span>}</td>
                  {showSpend && <td className="py-1.5 pr-3 text-right tabular-nums">{money(r.spend)}</td>}
                  <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.chats)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.bookings)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.newCustomers)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.repeatBookings)}</td>
                  {showSpend && <td className="py-1.5 pr-3 text-right tabular-nums">{money(r.paid)}</td>}
                  {showSpend && <td className="py-1.5 pr-3 text-right tabular-nums">{money(r.costPerNewCustomer)}</td>}
                  {showSpend && <td className="py-1.5 text-right tabular-nums">{r.revenuePerPeso === null ? "–" : `₱${r.revenuePerPeso.toFixed(2)}`}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="text-xs text-stone-500">
        Bookings = confirmed, completed or no-show, by the date they were made. New = the customer&apos;s first such booking ever (matched by email, else phone). Paid revenue = payments received that month minus refunds. These are blended numbers: they show whether bookings move with ad spend, not which ad made each booking.
      </p>
    </section>
  );
}
