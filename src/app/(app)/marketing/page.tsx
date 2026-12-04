import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { adsConfigured } from "@/lib/meta/ads-sync";
import { ADS_RANGES, loadAdsReport, PLATFORM_FILTERS, type AdsRange, type PlatformFilter } from "@/lib/meta/ads-report";
import { cn, fullTime } from "@/lib/utils";
import { SyncButton } from "./SyncButton";
import { loadFunnel } from "@/lib/attribution/report";
import { AdImage, AdsTree } from "./AdsTree";
import { PlatformDot, PlatformSplit, ShareChips } from "./PlatformSplit";
import { CustomerSplit } from "./CustomerSplit";
import { BookedSplit } from "./BookedSplit";
import { bookedFromChats } from "@/lib/attribution/booked-chats";

export const metadata = { title: "Ads (Meta) · ANINAG" };
export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("en-PH");
const pct = (n: number | null) => (n === null ? "–" : `${n.toFixed(2)}%`);

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "accent" | "ok" | "danger" }) {
  return (
    <div className="ticket animate-rise-in p-3.5">
      <div className="lbl text-card-muted">{label}</div>
      <div className={cn("num mt-1.5 text-[26px] font-extrabold leading-none tracking-tight", tone === "accent" && "text-accent", tone === "ok" && "text-ok", tone === "danger" && "text-danger")}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-card-muted">{hint}</div>}
    </div>
  );
}

export default async function MarketingPage({ searchParams }: { searchParams: { range?: string; p?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "marketing.view")) redirect("/inbox");
  const showSpend = hasPermission(session, "marketing.view_spend");
  const canSync = hasPermission(session, "inbox.manage_settings");
  const range: AdsRange = searchParams.range && searchParams.range in ADS_RANGES ? (searchParams.range as AdsRange) : "30d";
  const platform: PlatformFilter = searchParams.p && searchParams.p in PLATFORM_FILTERS ? (searchParams.p as PlatformFilter) : "all";
  const r = await loadAdsReport(range, platform);
  const [f, bookedChats] = await Promise.all([
    loadFunnel(r.window.from, r.window.to, r.spendByCampaign, r.campaignNames, { shares: r.shares, platform }),
    bookedFromChats(r.window.from, r.window.to),
  ]);
  const est = platform === "all" ? "" : "≈";
  const qs = (o: { range?: string; p?: string }) => {
    const q = new URLSearchParams({ range: o.range ?? range, ...((o.p ?? platform) !== "all" ? { p: o.p ?? platform } : {}) });
    return `/marketing?${q.toString()}`;
  };
  const cur = r.currency ?? "PHP";
  const money = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-PH", { style: "currency", currency: cur, maximumFractionDigits: n >= 1000 || n === 0 ? 0 : 2 }).format(n));
  const adRows = f.rows.filter((x) => x.campaignId !== "manual");
  const adBookings = Math.round(adRows.reduce((n, x) => n + x.bookings, 0));
  const adPaid = adRows.reduce((n, x) => n + x.paid, 0);
  const adChats = Math.round(adRows.reduce((n, x) => n + x.chats, 0));
  const roas = r.overall.spend > 0 ? adPaid / r.overall.spend : null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-5 p-4 md:p-7">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div className="text-[56px] font-extrabold leading-[.85] tracking-tighter text-accent">{showSpend ? money(r.overall.spend) : num(r.overall.messagingStarted)}</div>
          <div>
            <h1 className="text-[18px] font-extrabold tracking-tight">{showSpend ? "ad spend" : "leads from ads"}</h1>
            <p className="mt-0.5 text-[11px] text-muted">
              {ADS_RANGES[range]} · <b className="text-ink">{est}{num(adBookings)}</b> booking{adBookings === 1 ? "" : "s"} tied to ad chats
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-line bg-panel p-0.5" aria-label="Platform">
              {(Object.keys(PLATFORM_FILTERS) as PlatformFilter[]).map((k) => (
                <Link key={k} href={qs({ p: k })} className={cn("flex items-center gap-1.5 rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", k === platform ? "bg-ink text-bg" : "text-muted hover:text-ink")}>
                  {k !== "all" && <PlatformDot p={k} />}
                  {PLATFORM_FILTERS[k]}
                </Link>
              ))}
            </div>
            <div className="flex rounded-xl border border-line bg-panel p-0.5">
              {(Object.keys(ADS_RANGES) as AdsRange[]).map((k) => (
                <Link key={k} href={qs({ range: k })} className={cn("rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", k === range ? "bg-ink text-bg" : "text-muted hover:text-ink")}>
                  {k}
                </Link>
              ))}
            </div>
            {canSync && <SyncButton days={r.lastRun && r.hasPlatformData ? 7 : 90} />}
          </div>
        </div>

        {!adsConfigured() && (
          <p className="rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm">
            Ads sync isn&apos;t set up yet. Add <code>META_AD_ACCOUNT_ID</code> and <code>META_ADS_TOKEN</code> (a System User token with ads_read) in Vercel, redeploy, then press Sync.
          </p>
        )}

        <div className={cn("grid grid-cols-2 gap-3", showSpend ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-4")}>
          <Tile label="Leads (Meta)" value={num(r.overall.messagingStarted)} hint={`${est}${num(adChats)} ad chats in the inbox`} tone="accent" />
          {showSpend && <Tile label="Cost / lead" value={money(r.overall.costPerConversation)} hint={`CPM ${money(r.overall.cpm)}`} />}
          <Tile label="Booked" value={`${est}${num(adBookings)}`} hint={adChats ? `${Math.round((adBookings / adChats) * 100)}% of ad chats` : undefined} tone="ok" />
          {showSpend && <Tile label="Cost / booking" value={adBookings ? `${est}${money(r.overall.spend / adBookings)}` : "–"} />}
          {showSpend && <Tile label="Revenue" value={`${est}${money(adPaid)}`} hint="paid, from tied bookings" />}
          {showSpend && <Tile label="ROAS" value={roas === null ? "–" : `${est}${roas.toFixed(2)}×`} tone={roas === null ? undefined : roas >= 1 ? "ok" : "danger"} />}
          {!showSpend && <Tile label="Link clicks" value={num(r.overall.linkClicks)} hint={`CTR ${pct(r.overall.ctr)}`} />}
          {!showSpend && <Tile label="Impressions" value={num(r.overall.impressions)} />}
        </div>

        {r.hasPlatformData ? (
          <PlatformSplit
            meta={r.byPlatform}
            outcomes={{ bookings: f.byPlatform.bookings, paid: f.byPlatform.paid }}
            showSpend={showSpend}
            money={money}
          />
        ) : (
          <p className="rounded-xl border border-line bg-panel2 p-2.5 text-xs text-muted">Facebook vs Instagram shows after the next Sync of the last 90 days.</p>
        )}

        <BookedSplit b={bookedChats} showSpend={showSpend} money={money} />

        <CustomerSplit c={f.customers} spend={r.overall.spend} showSpend={showSpend} est={est} money={money} />

        <section className="surface p-4">
          <div className="mb-3 flex flex-wrap items-baseline gap-2">
            <h2 className="text-lg font-extrabold tracking-tight">Campaigns</h2>
            <span className="lbl">tap a campaign to open its ad sets and ads</span>
          </div>
          {r.tree.length === 0 ? <p className="lbl py-6 text-center">No ad results in this period yet</p> : <AdsTree tree={r.tree} funnel={f.rows} showSpend={showSpend} currency={cur} estimated={platform !== "all"} />}
          <p className="mt-3 text-xs text-muted">
            {f.bookingsInPeriod} booking{f.bookingsInPeriod === 1 ? "" : "s"} made in this period: {f.attributed} tied to a chat ({f.verified} verified by an ad or booking link, {f.matched} by the match finder, the rest by staff), {f.bookingsInPeriod - f.attributed} not tied yet. <Link href="/matches" className="font-semibold text-info underline-offset-2 hover:underline">Booking matches</Link> shows likely chats.
          </p>
        </section>

        {r.ads.length > 0 && (
          <section className="surface p-4">
            <div className="mb-3 flex items-baseline gap-2">
              <h2 className="text-lg font-extrabold tracking-tight">Top creatives</h2>
              <span className="lbl">by spend · images kept after the ad ends</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {r.ads.slice(0, 10).map((a, i) => (
                <div key={a.id} className="ticket animate-rise-in overflow-hidden" style={{ animationDelay: `${i * 40}ms` }}>
                  <div className="aspect-square w-full overflow-hidden bg-chip [&>*]:!h-full [&>*]:!w-full [&>*]:!rounded-none">
                    <AdImage ad={a} size={200} />
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-[11.5px] font-bold" title={a.name}>{a.name}</div>
                    <div className="truncate text-[10px] text-card-muted">{a.campaignName ?? "–"}</div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px]">
                      <span><b>{num(a.messagingStarted)}</b> leads</span>
                      {showSpend && <span className="text-card-muted">{money(a.costPerConversation)}/lead</span>}
                    </div>
                    <ShareChips s={a.leadShares} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <p className="text-xs text-muted">
          Spend, leads and cost per lead are Meta&apos;s own reporting, copied daily at 4 AM (last 3 days, plus the last 28 days every Sunday, because Meta corrects recent numbers). &ldquo;Leads&rdquo; is Meta&apos;s count of new conversations from an ad. Booked and revenue come from the booking app: a booking counts toward the last ad its customer messaged from, once it is tied to the chat. Trends and the lead-stage funnel are on <Link href="/analytics" className="font-semibold text-info hover:underline">Analytics</Link>.
          {r.lastRun && (
            <> Last sync: {r.lastRun.status}{r.lastRun.finishedAt ? `, ${fullTime(r.lastRun.finishedAt)}` : ""} ({r.lastRun.since} to {r.lastRun.until}){r.lastRun.error ? `: ${r.lastRun.error}` : ""}.</>
          )}
        </p>
      </div>
    </div>
  );
}
