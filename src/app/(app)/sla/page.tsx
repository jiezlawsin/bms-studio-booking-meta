import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { formatDuration } from "@/lib/sla/engine";
import { loadSlaReport, REPORT_RANGES, type ReportRange } from "@/lib/sla/report";
import type { KindStats } from "@/lib/sla/summary";
import { cn } from "@/lib/utils";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Reply times · ANINAG" };
export const dynamic = "force-dynamic";

const dur = (s: number | null) => (s === null ? "–" : formatDuration(s));
const pct = (p: number | null) => (p === null ? "–" : `${p}%`);

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "bad" | "good" | "warn" }) {
  return (
    <div className="ticket animate-rise-in p-3.5">
      <div className="lbl text-card-muted">{label}</div>
      <div className={cn("num mt-1.5 text-[26px] font-extrabold leading-none tracking-tight", tone === "bad" && "text-danger", tone === "good" && "text-ok", tone === "warn" && "text-accent")}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-card-muted">{hint}</div>}
    </div>
  );
}

/** On-time share as a bar: green part on time, red part missed. */
function OnTimeBar({ p }: { p: number | null }) {
  if (p === null) return <span className="text-muted">–</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-danger/30">
        <span className="block h-full rounded-full bg-ok" style={{ width: `${p}%` }} />
      </span>
      <span className="num w-9 text-right">{p}%</span>
    </span>
  );
}

function KindRow({ label, s }: { label: string; s: KindStats }) {
  return (
    <tr className="border-t border-line">
      <td className="py-2 pr-3">{label}</td>
      <td className="py-2 pr-3 text-right num">{s.replies}</td>
      <td className="py-2 pr-3 text-right num">{dur(s.medianSeconds)}</td>
      <td className="py-2 pr-3 text-right num">{dur(s.avgSeconds)}</td>
      <td className="py-2 text-right"><OnTimeBar p={s.onTimePercent} /></td>
    </tr>
  );
}

const Head = ({ first }: { first: string }) => (
  <thead>
    <tr className="lbl text-left">
      <th className="pb-1 pr-3 font-medium">{first}</th>
      <th className="pb-1 pr-3 text-right font-medium">Replies</th>
      <th className="pb-1 pr-3 text-right font-medium">Median</th>
      <th className="pb-1 pr-3 text-right font-medium">Average</th>
      <th className="pb-1 text-right font-medium">On time</th>
    </tr>
  </thead>
);

export default async function SlaPage({ searchParams }: { searchParams: { range?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "inbox.manage_settings")) redirect("/inbox");
  const range: ReportRange = searchParams.range && searchParams.range in REPORT_RANGES ? (searchParams.range as ReportRange) : "7d";
  const now = new Date();
  const [{ summary: s, waiting, overdue }, dueSoon, onCustomer] = await Promise.all([
    loadSlaReport(range),
    // Due soon: past the warning time but not the target yet.
    prisma.conversation.count({ where: { status: { not: "resolved" }, slaDueAt: { gt: now }, slaWarnAt: { lte: now } } }),
    // Paused: we replied last, so the clock waits for the customer.
    prisma.conversation.count({ where: { status: { not: "resolved" }, slaDueAt: null, lastStaffReplyAt: { not: null }, leadStage: { notIn: ["booked", "lost"] } } }),
  ]);

  return (
    <div className="h-full overflow-y-auto"><div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-7">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <div className={cn("text-[56px] font-extrabold leading-[.85] tracking-tighter", overdue ? "text-danger" : "text-accent")}>{waiting}</div>
        <div>
          <h1 className="text-[18px] font-extrabold tracking-tight">waiting for a reply</h1>
          <p className="mt-0.5 text-[11px] text-muted">
            <b className={overdue ? "text-danger" : "text-ink"}>{overdue}</b> in breach · <b className="text-ink">{dueSoon}</b> due soon · <b className="text-ink">{onCustomer}</b> paused (waiting on the customer)
          </p>
        </div>
        <div className="ml-auto flex rounded-xl border border-line bg-panel p-0.5">
          {(Object.keys(REPORT_RANGES) as ReportRange[]).map((r) => (
            <Link key={r} href={`/sla?range=${r}`} className={cn("rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", r === range ? "bg-ink text-bg" : "text-muted hover:text-ink")}>
              {REPORT_RANGES[r]}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="In breach now" value={String(overdue)} hint={`${waiting - overdue} still within target`} tone={overdue ? "bad" : "good"} />
        <Card label="First reply (median)" value={dur(s.first.medianSeconds)} hint={`${pct(s.first.onTimePercent)} on time`} />
        <Card label="Later replies (median)" value={dur(s.subsequent.medianSeconds)} hint={`${pct(s.subsequent.onTimePercent)} on time`} />
        <Card label="Missed targets" value={String(s.breaches)} hint={s.resolvedWithoutReply ? `${s.resolvedWithoutReply} resolved without reply` : undefined} tone={s.breaches ? "bad" : "good"} />
      </div>

      <section className="surface p-4">
        <h2 className="mb-2 text-lg font-extrabold tracking-tight">By reply type</h2>
        <table className="w-full text-sm">
          <Head first="Type" />
          <tbody>
            <KindRow label="First reply" s={s.first} />
            <KindRow label="Later replies" s={s.subsequent} />
            <KindRow label="All replies" s={s.all} />
          </tbody>
        </table>
      </section>

      <section className="surface p-4">
        <h2 className="mb-2 text-lg font-extrabold tracking-tight">By staff</h2>
        {s.byResponder.length === 0 ? (
          <p className="text-sm text-muted">No replies in this period yet.</p>
        ) : (
          <table className="w-full text-sm">
            <Head first="Replied by" />
            <tbody>
              {s.byResponder.map((r) => <KindRow key={r.key} label={r.label} s={r} />)}
            </tbody>
          </table>
        )}
      </section>

      <p className="text-xs text-muted">
        The clock runs only while the customer is waiting: once we reply it pauses, and it starts again when they write. Breach = the reply target has passed; due soon = past the warning time. Times count only chat hours, so a message sent at night and answered right at opening is a fast reply. A wait opens with the customer&apos;s message and ends at the first human reply, from the inbox or Business Suite. Meta&apos;s automatic replies don&apos;t count. Targets and chat hours are in <Link href="/settings" className="underline">Settings</Link>.
      </p>
    </div></div>
  );
}
