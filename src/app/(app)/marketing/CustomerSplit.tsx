import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/InfoTip";
import type { FunnelReport } from "@/lib/attribution/report";

/** New = accent (amber), Repeat = ok (green), Not known yet = muted. Shared by Ads and Analytics. */
export const CUSTOMER_COLOR = { new: "bg-accent", repeat: "bg-ok", unknown: "bg-muted/50" } as const;
const NAME = { new: "New", repeat: "Repeat", unknown: "Not known yet" } as const;
type Kind = keyof typeof CUSTOMER_COLOR;

export function CustomerDot({ k }: { k: Kind }) {
  return <span className={cn("inline-block h-[7px] w-[7px] shrink-0 rounded-full", CUSTOMER_COLOR[k])} />;
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "accent" | "ok" }) {
  return (
    <div className="ticket animate-rise-in p-3">
      <div className="lbl text-card-muted">{label}</div>
      <div className={cn("num mt-1.5 text-[22px] font-extrabold leading-none tracking-tight", tone === "accent" && "text-accent", tone === "ok" && "text-ok")}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-card-muted">{hint}</div>}
    </div>
  );
}

/**
 * "New vs repeat" on the Ads page: ad chats (new / repeat / not known yet), bookings and paid
 * revenue from ad chats by customer type, cost per new customer, and two plain insights.
 */
export function CustomerSplit({ c, spend, showSpend, est, money }: { c: FunnelReport["customers"]; spend: number; showSpend: boolean; est: string; money: (n: number | null) => string }) {
  const n = (x: number) => Math.round(x).toLocaleString("en-PH");
  const known = c.chats.new + c.chats.repeat;
  const repShare = known > 0 ? Math.round((c.chats.repeat / known) * 100) : null;
  const paidTotal = c.paid.new + c.paid.repeat;
  const rows: Array<{ label: string; v: Record<Kind, number>; fmt: (x: number) => string }> = [
    { label: "Ad chats", v: { new: c.chats.new, repeat: c.chats.repeat, unknown: c.chats.unknown }, fmt: n },
    { label: "Booked", v: { new: c.bookings.new, repeat: c.bookings.repeat, unknown: 0 }, fmt: n },
    ...(showSpend ? [{ label: "Revenue", v: { new: c.paid.new, repeat: c.paid.repeat, unknown: 0 }, fmt: (x: number) => money(x) }] : []),
  ];
  const insights: string[] = [];
  const others = c.chats.new + c.chats.unknown;
  if (c.chats.repeat >= 5 && others > 0) {
    const rRate = (c.repeatBooked / c.chats.repeat) * 100;
    const oRate = ((c.bookings.new + c.bookings.repeat - c.repeatBooked) / others) * 100;
    insights.push(`Past customers book at ${rRate.toFixed(1)}% from an ad chat vs ${oRate.toFixed(1)}% for everyone else.`);
  }
  if (repShare !== null && known >= 10)
    insights.push(repShare >= 15 ? `${repShare}% of known ad chats were past customers: worth a retargeting audience instead of paying for them in prospecting ads.` : `${repShare}% of known ad chats were past customers, so ads are mostly reaching new people.`);

  return (
    <section className="surface p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-lg font-extrabold tracking-tight">New vs repeat</h2>
        <InfoTip className="text-muted" text="Ad chats in the period, split by whether the customer had booked before. Booked and revenue are bookings tied to those ad chats; revenue is paid, from the booking app. Not known yet = no email or phone so far." />
      </div>
      <div className={cn("grid grid-cols-2 gap-3", showSpend ? "md:grid-cols-4" : "md:grid-cols-2")}>
        <Tile label="Repeat ad chats" value={`${est}${n(c.chats.repeat)}`} hint={`${repShare === null ? "–" : `${repShare}%`} of known · ${est}${n(c.chats.unknown)} not known yet`} tone="ok" />
        <Tile label="New customers" value={`${est}${n(c.bookings.new)}`} hint={`booked from ads · ${est}${n(c.bookings.repeat)} repeat`} tone="accent" />
        {showSpend && <Tile label="Cost / new customer" value={c.bookings.new >= 0.5 ? `${est}${money(spend / c.bookings.new)}` : "–"} hint="spend ÷ new customers" />}
        {showSpend && <Tile label="Repeat revenue" value={`${est}${money(c.paid.repeat)}`} hint={paidTotal > 0 ? `${Math.round((c.paid.repeat / paidTotal) * 100)}% of ad revenue` : undefined} />}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-[1.35fr_1fr]">
        <div className="grid content-start gap-2.5">
          {rows.map((r) => {
            const t = r.v.new + r.v.repeat + r.v.unknown;
            return (
              <div key={r.label} className="grid grid-cols-[74px_minmax(0,1fr)] items-center gap-2.5">
                <span className="lbl">{r.label}</span>
                <div className="flex h-[22px] overflow-hidden rounded-[7px] bg-panel2">
                  {t > 0 &&
                    (["new", "repeat", "unknown"] as Kind[]).map((k) => {
                      const w = (r.v[k] / t) * 100;
                      if (w <= 0) return null;
                      return (
                        <span
                          key={k}
                          title={`${NAME[k]}: ${r.fmt(r.v[k])}`}
                          className={cn("flex items-center overflow-hidden whitespace-nowrap px-[7px] font-mono text-[10px] font-semibold transition-[width] duration-700", CUSTOMER_COLOR[k], k === "new" ? "text-accent-ink" : "text-white")}
                          style={{ width: `${w}%` }}
                        >
                          {w >= 12 ? `${Math.round(w)}%` : ""}
                        </span>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid content-start gap-2">
          {insights.map((t) => (
            <p key={t} className="border-l-2 border-ok py-0.5 pl-2.5 text-[11.5px]">{t}</p>
          ))}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-muted">
        {(["new", "repeat", "unknown"] as Kind[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <CustomerDot k={k} />
            {NAME[k]}
          </span>
        ))}
      </div>
    </section>
  );
}
