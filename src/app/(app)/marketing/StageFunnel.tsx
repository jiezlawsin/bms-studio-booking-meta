import { stepRate, type FunnelStep, type StageFunnel } from "@/lib/leads/funnel";
import { FUNNEL_STEPS, LOST_REASONS, LOST_REASON_LABEL, STAGE_LABEL } from "@/lib/leads/stages";

const num = (n: number) => n.toLocaleString("en-PH");

function Bars({ title, f }: { title: string; f: Record<FunnelStep, number> }) {
  const top = Math.max(1, f.new);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-stone-500">{title}</div>
      <div className="space-y-1">
        {FUNNEL_STEPS.map((s) => {
          const rate = stepRate(f, s);
          return (
            <div key={s} className="flex items-center gap-2 text-xs">
              <span className="w-24 shrink-0 text-stone-600 dark:text-stone-300">{STAGE_LABEL[s]}</span>
              <div className="h-4 min-w-0 flex-1 rounded bg-stone-100 dark:bg-stone-800">
                <div className="h-4 rounded bg-orange-500/80" style={{ width: `${(f[s] / top) * 100}%` }} />
              </div>
              <span className="w-20 shrink-0 text-right tabular-nums">
                {num(f[s])}
                {s !== "new" && rate !== null && <span className="text-stone-500"> · {rate}%</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Where chats drop off: each chat counts for every step it reached. */
export function StageFunnelSection({ f, periodLabel }: { f: StageFunnel; periodLabel: string }) {
  const lostTotal = LOST_REASONS.reduce((n, r) => n + f.lost[r], 0) + f.lost.unknown;
  return (
    <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
      <h2 className="font-semibold">Chats → bookings (lead stages)</h2>
      <p className="mb-3 text-xs text-stone-500">
        Chats started in the {periodLabel.toLowerCase()}, by the furthest stage each one reached. Percent = share of all chats that got that far.
      </p>
      {f.all.new === 0 ? (
        <p className="text-sm text-stone-500">No new chats in this period yet.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Bars title="All chats" f={f.all} />
            <Bars title="From an ad" f={f.ads} />
            <Bars title="Not from an ad" f={f.other} />
          </div>
          <p className="mt-3 text-xs text-stone-500">
            Now: {num(f.quiet)} went quiet, {num(lostTotal)} lost
            {lostTotal > 0 &&
              ` (${[...LOST_REASONS.filter((r) => f.lost[r] > 0).map((r) => `${LOST_REASON_LABEL[r]} ${f.lost[r]}`), ...(f.lost.unknown ? [`no reason ${f.lost.unknown}`] : [])].join(", ")})`}
            . Filter the inbox by stage or &ldquo;To follow up&rdquo; to work on them.
          </p>
        </>
      )}
    </section>
  );
}
