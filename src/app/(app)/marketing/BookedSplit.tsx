import Link from "next/link";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/InfoTip";
import type { BookedFromChats } from "@/lib/attribution/booked-chats";

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: React.ReactNode; tone?: "accent" | "ok" }) {
  return (
    <div className="ticket animate-rise-in p-3">
      <div className="lbl text-card-muted">{label}</div>
      <div className={cn("num mt-1.5 text-[22px] font-extrabold leading-none tracking-tight", tone === "accent" && "text-accent", tone === "ok" && "text-ok")}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-card-muted">{hint}</div>}
    </div>
  );
}

/**
 * "Booked from chats": linked (a real booking, with revenue) vs booked, not linked (a label or
 * staff said booked; counted, never given money). Plus bookings still missing their chat.
 */
export function BookedSplit({ b, showSpend, money }: { b: BookedFromChats; showSpend: boolean; money: (n: number | null) => string }) {
  const n = (x: number) => x.toLocaleString("en-PH");
  const notLinked = b.notLinked.label + b.notLinked.staff;
  const total = b.linked + notLinked;
  const share = total ? Math.round((b.linked / total) * 100) : null;
  const unknown = Math.max(0, b.bookings.bookings - b.bookings.tied - b.bookings.noChat);
  return (
    <section className="surface p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-lg font-extrabold tracking-tight">Booked from chats</h2>
        <InfoTip className="text-muted" text="Linked = tied to a real booking (revenue from the booking app). Not linked = marked booked by a Page label or staff, no booking found yet: counted, no money. Revenue, ROAS and cost per booking only use linked bookings." />
      </div>
      <div className={cn("grid grid-cols-2 gap-3", showSpend ? "md:grid-cols-4" : "md:grid-cols-3")}>
        <Tile label="Booked from chats" value={n(total)} hint={`${n(b.linked)} linked · ${n(notLinked)} not linked`} tone="ok" />
        <Tile label="Linked share" value={share === null ? "–" : `${share}%`} hint="goal: as close to 100% as possible" />
        {showSpend && <Tile label="Revenue (linked)" value={money(b.linkedPaid)} hint="paid, from the booking app" />}
        <Tile
          label="Bookings, no chat"
          value={n(unknown)}
          tone={unknown ? "accent" : undefined}
          hint={
            <>
              {n(b.bookings.noChat)} marked not from a chat ·{" "}
              <Link href="/matches" className="font-semibold text-info hover:underline">
                match
              </Link>
            </>
          }
        />
      </div>
      {total > 0 && (
        <div className="mt-3 flex h-[22px] overflow-hidden rounded-[7px] bg-panel2 font-mono text-[10px] font-semibold">
          <span className="flex items-center overflow-hidden whitespace-nowrap bg-ok px-2 text-white" style={{ width: `${(b.linked / total) * 100}%` }}>
            {b.linked / total >= 0.15 ? `${n(b.linked)} linked` : ""}
          </span>
          <span
            className="flex items-center overflow-hidden whitespace-nowrap px-2 text-accent-ink"
            style={{ width: `${(notLinked / total) * 100}%`, background: "repeating-linear-gradient(135deg, rgb(var(--c-accent)) 0 6px, rgb(var(--c-accent) / .75) 6px 12px)" }}
          >
            {notLinked / total >= 0.08 ? n(notLinked) : ""}
          </span>
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-muted">
        <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-ok" /> Linked (with revenue)</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-accent" /> Booked, not linked (no revenue)</span>
      </div>
    </section>
  );
}
