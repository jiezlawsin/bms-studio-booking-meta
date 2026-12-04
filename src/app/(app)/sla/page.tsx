import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { formatDuration } from "@/lib/sla/engine";
import { loadSlaReport, REPORT_RANGES, type ReportRange } from "@/lib/sla/report";
import type { KindStats } from "@/lib/sla/summary";
import { cn } from "@/lib/utils";

export const metadata = { title: "Reply times · ANINAG" };
export const dynamic = "force-dynamic";

const dur = (s: number | null) => (s === null ? "–" : formatDuration(s));
const pct = (p: number | null) => (p === null ? "–" : `${p}%`);

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-lg border border-stone-200 p-3 dark:border-stone-800">
      <div className="text-xs text-stone-500">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "bad" && "text-red-600", tone === "good" && "text-emerald-600")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
    </div>
  );
}

function KindRow({ label, s }: { label: string; s: KindStats }) {
  return (
    <tr className="border-t border-stone-100 dark:border-stone-800">
      <td className="py-2 pr-3">{label}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{s.replies}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{dur(s.medianSeconds)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{dur(s.avgSeconds)}</td>
      <td className="py-2 text-right tabular-nums">{pct(s.onTimePercent)}</td>
    </tr>
  );
}

const Head = ({ first }: { first: string }) => (
  <thead>
    <tr className="text-left text-xs text-stone-500">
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
  const { summary: s, waiting, overdue } = await loadSlaReport(range);

  return (
    <div className="h-full overflow-y-auto"><div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Reply times</h1>
        <div className="ml-auto flex gap-1">
          {(Object.keys(REPORT_RANGES) as ReportRange[]).map((r) => (
            <Link key={r} href={`/sla?range=${r}`} className={cn("rounded-md px-2.5 py-1 text-xs font-medium", r === range ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800")}>
              {REPORT_RANGES[r]}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Waiting for a reply now" value={String(waiting)} hint={overdue ? `${overdue} overdue` : "none overdue"} tone={overdue ? "bad" : undefined} />
        <Card label="First reply (median)" value={dur(s.first.medianSeconds)} hint={`${pct(s.first.onTimePercent)} on time`} />
        <Card label="Later replies (median)" value={dur(s.subsequent.medianSeconds)} hint={`${pct(s.subsequent.onTimePercent)} on time`} />
        <Card label="Missed targets" value={String(s.breaches)} hint={s.resolvedWithoutReply ? `${s.resolvedWithoutReply} resolved without reply` : undefined} tone={s.breaches ? "bad" : "good"} />
      </div>

      <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
        <h2 className="mb-2 font-semibold">By reply type</h2>
        <table className="w-full text-sm">
          <Head first="Type" />
          <tbody>
            <KindRow label="First reply" s={s.first} />
            <KindRow label="Later replies" s={s.subsequent} />
            <KindRow label="All replies" s={s.all} />
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
        <h2 className="mb-2 font-semibold">By staff</h2>
        {s.byResponder.length === 0 ? (
          <p className="text-sm text-stone-500">No replies in this period yet.</p>
        ) : (
          <table className="w-full text-sm">
            <Head first="Replied by" />
            <tbody>
              {s.byResponder.map((r) => <KindRow key={r.key} label={r.label} s={r} />)}
            </tbody>
          </table>
        )}
      </section>

      <p className="text-xs text-stone-500">
        Times count only chat hours, so a message sent at night and answered right at opening is a fast reply. A wait opens with the customer&apos;s message and ends at the first human reply, from the inbox or Business Suite. Meta&apos;s automatic replies don&apos;t count. Targets and chat hours are in <Link href="/settings" className="underline">Settings</Link>.
      </p>
    </div></div>
  );
}
