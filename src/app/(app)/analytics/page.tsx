import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { ADS_RANGES, type AdsRange } from "@/lib/meta/ads-report";
import { HISTORY_RANGES, loadHistory, type HistoryRange } from "@/lib/marketing/history";
import { loadStageFunnel } from "@/lib/leads/server";
import { stepRate } from "@/lib/leads/funnel";
import { cn } from "@/lib/utils";
import { HistorySection } from "./HistorySection";
import { StageFunnelSection } from "./StageFunnel";
import { PlatformHistory } from "./PlatformHistory";
import { CustomerHistory } from "./CustomerHistory";
import { monthlyAdChatsByCustomer } from "@/lib/customers/history";

export const metadata = { title: "Analytics · ANINAG" };
export const dynamic = "force-dynamic";

const DAYS: Record<AdsRange, number> = { "7d": 7, "30d": 30, "90d": 90 };

export default async function AnalyticsPage({ searchParams }: { searchParams: { range?: string; hist?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "marketing.view")) redirect("/inbox");
  const showSpend = hasPermission(session, "marketing.view_spend");
  const range: AdsRange = searchParams.range && searchParams.range in ADS_RANGES ? (searchParams.range as AdsRange) : "30d";
  const hist: HistoryRange = searchParams.hist && searchParams.hist in HISTORY_RANGES ? (searchParams.hist as HistoryRange) : "12";
  const to = new Date();
  const from = new Date(to.getTime() - DAYS[range] * 86_400_000);
  const money = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: n >= 1000 || n === 0 ? 0 : 2 }).format(n));
  const [stages, h, cust] = await Promise.all([loadStageFunnel(from, to), loadHistory(hist, (n) => money(n)), monthlyAdChatsByCustomer().catch(() => [])]);
  const rate = stepRate(stages.all, "booked");

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-5 p-4 md:p-7">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div className="text-[56px] font-extrabold leading-[.85] tracking-tighter text-accent">{rate === null ? "–" : `${rate}%`}</div>
          <div>
            <h1 className="text-[18px] font-extrabold tracking-tight">chats to bookings</h1>
            <p className="mt-0.5 text-[11px] text-muted">
              {ADS_RANGES[range]} · <b className="text-ink">{stages.all.booked.toLocaleString("en-PH")}</b> of {stages.all.new.toLocaleString("en-PH")} chats booked
            </p>
          </div>
          <div className="ml-auto flex rounded-xl border border-line bg-panel p-0.5">
            {(Object.keys(ADS_RANGES) as AdsRange[]).map((k) => (
              <Link key={k} href={`/analytics?range=${k}&hist=${hist}`} className={cn("rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", k === range ? "bg-ink text-bg" : "text-muted hover:text-ink")}>
                {k}
              </Link>
            ))}
          </div>
        </div>
        <StageFunnelSection f={stages} periodLabel={ADS_RANGES[range]} />
        <HistorySection h={h} hist={hist} range={range} showSpend={showSpend} money={money} />
        <PlatformHistory h={h} showSpend={showSpend} money={money} />
        <CustomerHistory rows={cust} currentMonth={h.currentMonth} />
      </div>
    </div>
  );
}
