"use client";
import { Fragment, useState } from "react";
import { ChevronRight, ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdsTreeAd, AdsTreeCampaign } from "@/lib/meta/ads-report";
import type { FunnelRow } from "@/lib/attribution/funnel";
import { InfoTip } from "@/components/InfoTip";
import { MiniSplit } from "./PlatformSplit";

const num = (n: number) => n.toLocaleString("en-PH");

const STATUS_DOT: Record<string, string> = { ACTIVE: "bg-ok", PAUSED: "bg-muted/60" };
function Status({ s }: { s: string | null }) {
  if (!s) return null;
  return <span title={s.replace(/_/g, " ").toLowerCase()} className={cn("inline-block h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[s] ?? "bg-accent")} />;
}

export function AdImage({ ad, size = 36 }: { ad: Pick<AdsTreeAd, "id" | "hasImage" | "thumbnailUrl">; size?: number }) {
  const [broken, setBroken] = useState(false);
  const src = ad.hasImage ? `/api/media/ad/${ad.id}` : ad.thumbnailUrl;
  if (!src || broken)
    return (
      <span className="flex shrink-0 items-center justify-center rounded-lg bg-panel2 text-muted" style={{ width: size, height: size }}>
        <ImageOff className="h-3.5 w-3.5" />
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="shrink-0 rounded-lg object-cover" style={{ width: size, height: size }} />;
}

/**
 * Campaign → ad set → ad. Meta's numbers (spend, chats started, cost per lead) at every level;
 * our own outcome numbers (chats here, bookings, paid revenue, ROAS) at campaign level, because a
 * booking is tied to the campaign of the last ad the customer messaged from.
 */
export function AdsTree({ tree, funnel, showSpend, currency, estimated = false }: { tree: AdsTreeCampaign[]; funnel: FunnelRow[]; showSpend: boolean; currency: string; estimated?: boolean }) {
  const est = estimated ? "≈" : "";
  const [open, setOpen] = useState<Set<string>>(() => new Set(tree.slice(0, 1).map((c) => c.id)));
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const money = (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-PH", { style: "currency", currency, maximumFractionDigits: n >= 1000 || n === 0 ? 0 : 2 }).format(n));
  const byCampaign = new Map(funnel.map((f) => [f.campaignId, f]));
  const maxSpend = Math.max(1, ...tree.map((c) => c.spend));

  const metaCells = (t: { spend: number; messagingStarted: number; costPerConversation: number | null; spendShares: AdsTreeCampaign["spendShares"] }) => (
    <>
      <td className="whitespace-nowrap px-2 py-2 text-right"><MiniSplit s={t.spendShares} /></td>
      {showSpend && <td className="num px-2 py-2 text-right">{money(t.spend)}</td>}
      <td className="num px-2 py-2 text-right">{num(t.messagingStarted)}</td>
      {showSpend && <td className="num px-2 py-2 text-right">{money(t.costPerConversation)}</td>}
    </>
  );
  const empty = (n: number) => Array.from({ length: n }).map((_, i) => <td key={i} className="px-2 py-2 text-right text-muted">·</td>);
  const outcomeCols = showSpend ? 7 : 4;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1120px] text-[11px]">
        <thead>
          <tr className="lbl text-left">
            <th className="px-2 pb-2 font-medium">Campaign / ad set / ad</th>
            <th className="px-2 pb-2 text-right font-medium">
              <span className="inline-flex items-center gap-1">FB · IG <InfoTip text="Share of spend by placement." /></span>
            </th>
            {showSpend && <th className="px-2 pb-2 text-right font-medium">Spend</th>}
            <th className="px-2 pb-2 text-right font-medium" title="Meta: new conversations started from the ad">Leads</th>
            {showSpend && <th className="px-2 pb-2 text-right font-medium" title="Spend ÷ leads">CPL</th>}
            <th className="px-2 pb-2 text-right font-medium" title="Bookings tied to chats from this campaign">Booked</th>
            <th className="px-2 pb-2 text-right font-medium" title="Booked ÷ ad chats in the inbox">Conv</th>
            <th className="bg-ok/[.06] px-2 pb-2 text-right font-medium">
              <span className="inline-flex items-center gap-1">Repeat <InfoTip text="Share of known ad chats that were past customers." /></span>
            </th>
            <th className="px-2 pb-2 text-right font-medium" title="Bookings that were the customer's first">New cust.</th>
            {showSpend && <th className="px-2 pb-2 text-right font-medium" title="Spend ÷ new customers">Cost / new</th>}
            {showSpend && <th className="px-2 pb-2 text-right font-medium">Revenue</th>}
            {showSpend && <th className="px-2 pb-2 text-right font-medium" title="Paid revenue ÷ spend">ROAS</th>}
          </tr>
        </thead>
        <tbody>
          {tree.map((c) => {
            const f = byCampaign.get(c.id);
            const isOpen = open.has(c.id);
            return (
              <Fragment key={c.id}>
                <tr className="cursor-pointer border-t border-line transition-colors hover:bg-panel2/60" onClick={() => toggle(c.id)}>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 text-muted transition-transform", isOpen && "rotate-90")} />
                      <Status s={c.status} />
                      <span className="truncate font-bold">{c.name}</span>
                      <span className="lbl ml-1 shrink-0">{c.sets.length} set{c.sets.length === 1 ? "" : "s"}</span>
                    </div>
                    {showSpend && (
                      <div className="ml-[22px] mt-1.5 h-1 max-w-[240px] overflow-hidden rounded-full bg-panel2">
                        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${(c.spend / maxSpend) * 100}%` }} />
                      </div>
                    )}
                  </td>
                  {metaCells(c)}
                  <td className="num px-2 py-2 text-right font-bold">{f ? `${est}${num(Math.round(f.bookings))}` : "0"}</td>
                  <td className="num px-2 py-2 text-right">{f?.bookingRate == null ? "–" : `${est}${f.bookingRate}%`}</td>
                  <td className="whitespace-nowrap bg-ok/[.06] px-2 py-2 text-right">
                    {f?.repeatShare == null ? (
                      <span className="text-muted">–</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5" title={`${Math.round(f.repeatChats)} of ${Math.round(f.knownChats)} known ad chats`}>
                        <span className="inline-flex h-1.5 w-12 overflow-hidden rounded-full bg-panel2"><i className="block h-full bg-ok" style={{ width: `${f.repeatShare}%` }} /></span>
                        <span className="font-mono text-[10px] text-muted">{Math.round(f.repeatShare)}%</span>
                      </span>
                    )}
                  </td>
                  <td className="num px-2 py-2 text-right">{f ? `${est}${num(Math.round(f.newBookings))}` : "0"}</td>
                  {showSpend && <td className="num px-2 py-2 text-right">{f?.costPerNew == null ? "–" : `${est}${money(f.costPerNew)}`}</td>}
                  {showSpend && <td className="num px-2 py-2 text-right">{est}{money(f?.paid ?? 0)}</td>}
                  {showSpend && (
                    <td className={cn("num px-2 py-2 text-right font-bold", f?.roas != null && (f.roas >= 1 ? "text-ok" : "text-danger"))}>{f?.roas == null ? "–" : `${est}${f.roas.toFixed(2)}×`}</td>
                  )}
                </tr>
                {isOpen &&
                  c.sets.map((s) => (
                    <Fragment key={s.id}>
                      <tr className="animate-drop-in border-t border-line/60 bg-panel2/30">
                        <td className="py-2 pl-9 pr-2">
                          <div className="flex items-center gap-2">
                            <Status s={s.status} />
                            <span className="truncate font-semibold">{s.name}</span>
                            <span className="lbl shrink-0">ad set</span>
                          </div>
                        </td>
                        {metaCells(s)}
                        {empty(outcomeCols)}
                      </tr>
                      {s.ads.map((a) => (
                        <tr key={a.id} className="animate-drop-in border-t border-line/40">
                          <td className="py-1.5 pl-14 pr-2">
                            <div className="flex items-center gap-2.5">
                              <AdImage ad={a} />
                              <Status s={a.status} />
                              <span className="truncate">{a.name}</span>
                            </div>
                          </td>
                          {metaCells(a)}
                          {empty(outcomeCols)}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
