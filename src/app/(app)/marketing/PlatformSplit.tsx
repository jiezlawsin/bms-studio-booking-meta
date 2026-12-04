import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/InfoTip";
import type { PlatformGroup, Totals } from "@/lib/meta/ads-map";
import type { Shares } from "@/lib/meta/platform-split";

/** Facebook = accent (amber), Instagram = info (cyan), Other = muted. Shared by Ads and Analytics. */
export const PLATFORM_COLOR: Record<PlatformGroup, string> = { facebook: "bg-accent", instagram: "bg-info", other: "bg-muted/60" };
export const PLATFORM_FILL: Record<PlatformGroup, string> = { facebook: "fill-accent", instagram: "fill-info", other: "fill-muted/60" };
const NAME: Record<PlatformGroup, string> = { facebook: "Facebook", instagram: "Instagram", other: "Other" };
const ORDER: PlatformGroup[] = ["facebook", "instagram", "other"];

export function PlatformDot({ p, className }: { p: PlatformGroup; className?: string }) {
  return <span className={cn("inline-block h-[7px] w-[7px] shrink-0 rounded-full", PLATFORM_COLOR[p], className)} />;
}

/** Small FB·IG spend bar for table rows; "–" before the first placement sync. */
export function MiniSplit({ s }: { s: Shares | null }) {
  const t = s ? s.facebook + s.instagram : 0;
  if (!s || t <= 0) return <span className="text-muted">–</span>;
  const fb = Math.round((s.facebook / t) * 100);
  return (
    <span className="inline-flex items-center gap-1.5" title={`Facebook ${fb}% · Instagram ${100 - fb}% of spend`}>
      <span className="inline-flex h-1.5 w-14 overflow-hidden rounded-full bg-panel2">
        <i className="block h-full bg-accent" style={{ width: `${fb}%` }} />
        <i className="block h-full bg-info" style={{ width: `${100 - fb}%` }} />
      </span>
      <span className="font-mono text-[10px] text-muted">
        {fb}·{100 - fb}
      </span>
    </span>
  );
}

/** Per-creative FB / IG chips (lead share). */
export function ShareChips({ s }: { s: Shares | null }) {
  const t = s ? s.facebook + s.instagram : 0;
  if (!s || t <= 0) return null;
  const fb = Math.round((s.facebook / t) * 100);
  return (
    <div className="mt-1.5 flex gap-1">
      {([["facebook", fb], ["instagram", 100 - fb]] as const).map(([p, v]) => (
        <span key={p} className="inline-flex items-center gap-1 rounded-md bg-chip px-1.5 py-0.5 font-mono text-[9.5px] font-semibold">
          <PlatformDot p={p} />
          {v}%
        </span>
      ))}
    </div>
  );
}

export interface PlatformOutcomes {
  bookings: Shares;
  paid: Shares;
}

/**
 * "Facebook vs Instagram": share bars (spend, leads, booked ≈, revenue ≈) and a card per platform.
 * Spend and leads are Meta's placement report; booked and revenue are split by each ad's lead share.
 */
export function PlatformSplit({ meta, outcomes, showSpend, money }: {
  meta: Record<PlatformGroup, Totals>;
  outcomes: PlatformOutcomes;
  showSpend: boolean;
  money: (n: number | null) => string;
}) {
  const rows: Array<{ label: string; v: Shares; fmt: (n: number) => string }> = [
    ...(showSpend ? [{ label: "Spend", v: { facebook: meta.facebook.spend, instagram: meta.instagram.spend, other: meta.other.spend }, fmt: (n: number) => money(n) }] : []),
    { label: "Leads", v: { facebook: meta.facebook.messagingStarted, instagram: meta.instagram.messagingStarted, other: meta.other.messagingStarted }, fmt: (n) => Math.round(n).toLocaleString("en-PH") },
    { label: "Booked ≈", v: outcomes.bookings, fmt: (n) => Math.round(n).toLocaleString("en-PH") },
    ...(showSpend ? [{ label: "Revenue ≈", v: outcomes.paid, fmt: (n: number) => money(n) }] : []),
  ];
  const card = (p: "facebook" | "instagram") => {
    const m = meta[p];
    const b = outcomes.bookings[p];
    const paid = outcomes.paid[p];
    const roas = m.spend > 0 ? paid / m.spend : null;
    return (
      <div key={p} className="ticket animate-rise-in p-3">
        <div className="flex items-center gap-1.5 text-[13px] font-extrabold">
          <PlatformDot p={p} />
          {NAME[p]}
        </div>
        {showSpend ? (
          <>
            <div className={cn("num mt-2 text-[20px] font-extrabold leading-none", roas !== null && (roas >= 1 ? "text-ok" : "text-danger"))}>{roas === null ? "–" : `≈${roas.toFixed(2)}×`}</div>
            <div className="lbl mt-1 text-card-muted">ROAS</div>
          </>
        ) : (
          <>
            <div className="num mt-2 text-[20px] font-extrabold leading-none">{m.messagingStarted.toLocaleString("en-PH")}</div>
            <div className="lbl mt-1 text-card-muted">Leads</div>
          </>
        )}
        <dl className="mt-2.5 grid grid-cols-[auto_auto] gap-x-2.5 gap-y-1 text-[11px]">
          {showSpend && (
            <>
              <dt className="text-card-muted">CPL</dt>
              <dd className="num text-right font-semibold">{money(m.costPerConversation)}</dd>
              <dt className="text-card-muted">Cost / booking</dt>
              <dd className="num text-right font-semibold">{b >= 0.5 ? `≈${money(m.spend / b)}` : "–"}</dd>
            </>
          )}
          <dt className="text-card-muted">Leads → booked</dt>
          <dd className="num text-right font-semibold">{m.messagingStarted ? `≈${((b / m.messagingStarted) * 100).toFixed(1)}%` : "–"}</dd>
        </dl>
      </div>
    );
  };
  return (
    <section className="surface p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-lg font-extrabold tracking-tight">Facebook vs Instagram</h2>
        <InfoTip
          className="text-muted"
          text="Where the ad was shown (Meta's placement report). Booked and revenue are split by each ad's Facebook/Instagram share of Meta leads, since Meta can't say which placement one chat came from."
        />
      </div>
      <div className="grid gap-4 md:grid-cols-[1.35fr_1fr]">
        <div className="grid content-center gap-2.5">
          {rows.map((r) => {
            const t = r.v.facebook + r.v.instagram + r.v.other;
            return (
              <div key={r.label} className="grid grid-cols-[74px_minmax(0,1fr)] items-center gap-2.5">
                <span className="lbl">{r.label}</span>
                <div className="flex h-[22px] overflow-hidden rounded-[7px] bg-panel2">
                  {t > 0 &&
                    ORDER.map((p) => {
                      const w = (r.v[p] / t) * 100;
                      if (w <= 0) return null;
                      return (
                        <span
                          key={p}
                          title={`${NAME[p]}: ${r.fmt(r.v[p])}`}
                          className={cn("flex items-center overflow-hidden whitespace-nowrap px-[7px] font-mono text-[10px] font-semibold transition-[width] duration-700", PLATFORM_COLOR[p], p === "instagram" ? "text-info-ink" : "text-accent-ink")}
                          style={{ width: `${w}%` }}
                        >
                          {w >= 14 ? `${Math.round(w)}%` : ""}
                        </span>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">{card("facebook")}{card("instagram")}</div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-muted">
        {ORDER.map((p) => (
          <span key={p} className="inline-flex items-center gap-1">
            <PlatformDot p={p} />
            {NAME[p]}
            {p === "other" && <InfoTip text="Messenger inbox, Audience Network, Threads." />}
          </span>
        ))}
        <span className="ml-auto">≈ estimated split</span>
      </div>
    </section>
  );
}
