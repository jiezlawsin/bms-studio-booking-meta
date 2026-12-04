import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { adsConfigured } from "@/lib/meta/ads-sync";
import { ADS_RANGES, loadAdsReport, type AdsRange } from "@/lib/meta/ads-report";
import type { Totals } from "@/lib/meta/ads-map";
import { cn, fullTime } from "@/lib/utils";
import { SyncButton } from "./SyncButton";
import { loadFunnel } from "@/lib/attribution/report";
import { HISTORY_RANGES, loadHistory, type HistoryRange } from "@/lib/marketing/history";
import { HistorySection } from "./HistorySection";
import { StageFunnelSection } from "./StageFunnel";
import { loadStageFunnel } from "@/lib/leads/server";

export const metadata = { title: "Ads (Meta) · ANINAG" };
export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("en-PH");
const pct = (n: number | null) => (n === null ? "–" : `${n.toFixed(2)}%`);

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 p-3 dark:border-stone-800">
      <div className="text-xs text-stone-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  PAUSED: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
};
const Status = ({ s }: { s: string | null }) =>
  s ? <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", STATUS_STYLE[s] ?? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>{s.replace(/_/g, " ").toLowerCase()}</span> : null;

export default async function MarketingPage({ searchParams }: { searchParams: { range?: string; hist?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "marketing.view")) redirect("/inbox");
  const showSpend = hasPermission(session, "marketing.view_spend");
  const canSync = hasPermission(session, "inbox.manage_settings");
  const range: AdsRange = searchParams.range && searchParams.range in ADS_RANGES ? (searchParams.range as AdsRange) : "30d";
  const r = await loadAdsReport(range);
  const [f, stages] = await Promise.all([loadFunnel(r.window.from, r.window.to, r.spendByCampaign, r.campaignNames), loadStageFunnel(r.window.from, r.window.to)]);
  const cur = r.currency ?? "PHP";
  const money = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-PH", { style: "currency", currency: cur, maximumFractionDigits: n >= 1000 || n === 0 ? 0 : 2 }).format(n));
  const cols: Array<{ label: string; spend?: boolean; get: (t: Totals) => string }> = [
    { label: "Spend", spend: true, get: (t) => money(t.spend) },
    { label: "Impressions", get: (t) => num(t.impressions) },
    { label: "Link clicks", get: (t) => num(t.linkClicks) },
    { label: "CTR", get: (t) => pct(t.ctr) },
    { label: "Chats started", get: (t) => num(t.messagingStarted) },
    { label: "Cost / chat", spend: true, get: (t) => money(t.costPerConversation) },
  ];
  const hist: HistoryRange = searchParams.hist && searchParams.hist in HISTORY_RANGES ? (searchParams.hist as HistoryRange) : "12";
  const h = await loadHistory(hist, (n) => money(n));
  const visible = cols.filter((c) => showSpend || !c.spend);

  return (
    <div className="h-full overflow-y-auto"><div className="mx-auto w-full max-w-5xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Ads (Meta)</h1>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {(Object.keys(ADS_RANGES) as AdsRange[]).map((k) => (
            <Link key={k} href={`/marketing?range=${k}&hist=${hist}`} className={cn("rounded-md px-2.5 py-1 text-xs font-medium", k === range ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800")}>
              {ADS_RANGES[k]}
            </Link>
          ))}
          {canSync && <SyncButton days={r.lastRun ? 7 : 90} />}
        </div>
      </div>

      {!adsConfigured() && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Ads sync isn&apos;t set up yet. Add <code>META_AD_ACCOUNT_ID</code> and <code>META_ADS_TOKEN</code> (a System User token with ads_read) in Vercel, redeploy, then press Sync.
        </p>
      )}

      <HistorySection h={h} hist={hist} range={range} showSpend={showSpend} money={money} />

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-stone-500">{ADS_RANGES[range]} in Meta</h2>
      <div className={cn("grid grid-cols-2 gap-3", showSpend ? "md:grid-cols-4" : "md:grid-cols-3")}>
        {showSpend && <Card label="Spend" value={money(r.overall.spend)} hint={`CPM ${money(r.overall.cpm)}`} />}
        <Card label="Chats started from ads" value={num(r.overall.messagingStarted)} hint={showSpend ? `${money(r.overall.costPerConversation)} per chat` : undefined} />
        <Card label="Link clicks" value={num(r.overall.linkClicks)} hint={`CTR ${pct(r.overall.ctr)}`} />
        <Card label="Impressions" value={num(r.overall.impressions)} />
      </div>

      <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
        <h2 className="mb-2 font-semibold">Campaigns</h2>
        {r.campaigns.length === 0 ? (
          <p className="text-sm text-stone-500">No ad results in this period yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-stone-500">
                  <th className="pb-1 pr-3 font-medium">Campaign</th>
                  {visible.map((c) => <th key={c.label} className="pb-1 pr-3 text-right font-medium">{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {r.campaigns.map((c) => (
                  <tr key={c.id} className="border-t border-stone-100 dark:border-stone-800">
                    <td className="py-2 pr-3"><span className="mr-2">{c.name}</span><Status s={c.status} /></td>
                    {visible.map((col) => <td key={col.label} className="py-2 pr-3 text-right tabular-nums">{col.get(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
        <h2 className="font-semibold">Ads → bookings</h2>
        <p className="mb-2 text-xs text-stone-500">
          {f.bookingsInPeriod} booking{f.bookingsInPeriod === 1 ? "" : "s"} created in this period: {f.attributed} tied to a chat ({f.verified} verified by an ad or booking link, {f.matched} by the match finder, the rest by staff), {f.bookingsInPeriod - f.attributed} not tied yet. See Booking matches for likely chats.
        </p>
        {f.rows.length === 0 ? (
          <p className="text-sm text-stone-500">No ad chats or attributed bookings in this period yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs text-stone-500">
                  <th className="pb-1 pr-3 font-medium">Campaign</th>
                  <th className="pb-1 pr-3 text-right font-medium" title="Customers who messaged from an ad (Meta referral on the chat)">Ad chats</th>
                  <th className="pb-1 pr-3 text-right font-medium">Qualified</th>
                  <th className="pb-1 pr-3 text-right font-medium">Bookings</th>
                  <th className="pb-1 pr-3 text-right font-medium">Booking rate</th>
                  {showSpend && <th className="pb-1 pr-3 text-right font-medium">Paid revenue</th>}
                  {showSpend && <th className="pb-1 pr-3 text-right font-medium">Cost / booking</th>}
                  {showSpend && <th className="pb-1 text-right font-medium" title="Paid revenue ÷ spend">ROAS</th>}
                </tr>
              </thead>
              <tbody>
                {f.rows.map((row) => (
                  <tr key={row.campaignId} className="border-t border-stone-100 dark:border-stone-800">
                    <td className="py-2 pr-3">{row.name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{num(row.chats)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{num(row.qualified)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{num(row.bookings)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.bookingRate === null ? "–" : `${row.bookingRate}%`}</td>
                    {showSpend && <td className="py-2 pr-3 text-right tabular-nums">{money(row.paid)}</td>}
                    {showSpend && <td className="py-2 pr-3 text-right tabular-nums">{money(row.costPerBooking)}</td>}
                    {showSpend && <td className="py-2 text-right tabular-nums">{row.roas === null ? "–" : `${row.roas.toFixed(2)}×`}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <StageFunnelSection f={stages} periodLabel={ADS_RANGES[range]} />

      <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
        <h2 className="mb-2 font-semibold">Top ads</h2>
        {r.ads.length === 0 ? (
          <p className="text-sm text-stone-500">No ad results in this period yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-stone-500">
                  <th className="pb-1 pr-3 font-medium">Ad</th>
                  {visible.map((c) => <th key={c.label} className="pb-1 pr-3 text-right font-medium">{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {r.ads.map((a) => (
                  <tr key={a.id} className="border-t border-stone-100 dark:border-stone-800">
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        {a.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.thumbnailUrl} alt="" className="h-9 w-9 shrink-0 rounded object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <div className="h-9 w-9 shrink-0 rounded bg-stone-100 dark:bg-stone-800" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate">{a.name} <Status s={a.status} /></div>
                          {a.campaignName && <div className="truncate text-xs text-stone-500">{a.campaignName}</div>}
                        </div>
                      </div>
                    </td>
                    {visible.map((col) => <td key={col.label} className="py-2 pr-3 text-right tabular-nums">{col.get(a)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs text-stone-500">
        All figures are Meta&apos;s own reporting, copied daily at 4 AM (last 3 days, plus the last 28 days every Sunday, because Meta corrects recent numbers). &ldquo;Chats started&rdquo; is Meta&apos;s count of new conversations from an ad. Bookings and paid revenue come from the booking app; a booking counts toward the last ad its customer messaged from before booking, only after staff tie it to the chat.
        {r.lastRun && (
          <> Last sync: {r.lastRun.status}{r.lastRun.finishedAt ? `, ${fullTime(r.lastRun.finishedAt)}` : ""} ({r.lastRun.since} to {r.lastRun.until}){r.lastRun.error ? `: ${r.lastRun.error}` : ""}.</>
        )}
      </p>
    </div></div>
  );
}
