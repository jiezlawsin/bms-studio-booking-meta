import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { prisma } from "@/lib/prisma";
import { listActiveStaff } from "@/lib/booking-read";
import { formatDuration } from "@/lib/sla/engine";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/InfoTip";
import { firstWeek, getWeek } from "@/lib/weekly/server";
import { addWeeks, averageTiles, DAY_NAMES, isWeek, lastCompleteWeek, tileValues, weekLabel, type TileKey, type WeekStats } from "@/lib/weekly/week";
import { takeaways, type Takeaway } from "@/lib/weekly/takeaways";
import { AdImage } from "../marketing/AdsTree";
import { PlatformDot } from "../marketing/PlatformSplit";
import { WeeklySeen } from "./WeeklySeen";

export const metadata = { title: "Weekly · ANINAG" };
export const dynamic = "force-dynamic";

const n = (x: number) => Math.round(x).toLocaleString("en-PH");
const dur = (s: number | null) => (s === null ? "–" : formatDuration(s));
const pctOf = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%` : "–");

type Money = (x: number | null) => string;

/** Change against the comparison value, and whether it is good news. */
function delta(key: TileKey, cur: number | null, base: number | null, money: Money): { text: string; good: boolean | null } | null {
  if (cur === null || base === null) return null;
  const d = key === "costPerBooking" && Math.abs(cur - base) < 0.5 ? 0 : cur - base;
  const lowerIsBetter = key === "firstReply" || key === "costPerBooking";
  const good = Math.abs(d) < 1e-9 ? null : lowerIsBetter ? d < 0 : d > 0;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  switch (key) {
    case "firstReply":
      return { text: `${sign}${formatDuration(Math.abs(d))}`, good };
    case "onTime":
      return { text: `${sign}${Math.abs(Math.round(d))} pts`, good };
    case "costPerBooking":
      return { text: `${sign}${money(Math.abs(d))}`, good };
    case "roas":
      return { text: `${sign}${Math.abs(d).toFixed(1)}`, good };
    default:
      if (base === 0) return { text: `${sign}${n(Math.abs(d))}`, good };
      return { text: `${sign}${Math.abs(Math.round((d / base) * 100))}%`, good };
  }
}

function Tile({ label, value, d, hint, money }: { label: string; value: string; d: ReturnType<typeof delta>; hint?: string; money?: boolean }) {
  return (
    <div className="ticket animate-rise-in p-3">
      <div className="lbl text-card-muted">
        {label}
        {money && " ₱"}
      </div>
      <div className="num mt-1.5 text-[22px] font-extrabold leading-none tracking-tight">{value}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-card-muted">
        {d && <b className={cn("font-mono", d.good === true && "text-ok", d.good === false && "text-danger")}>{d.text}</b>}
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}

const ICON: Record<Takeaway["tone"], { ch: string; cls: string }> = {
  good: { ch: "↑", cls: "bg-ok/15 text-ok" },
  warn: { ch: "!", cls: "bg-danger/15 text-danger" },
  info: { ch: "≈", cls: "bg-accent/15 text-accent" },
};

function TakeawayCard({ t, i }: { t: Takeaway; i: number }) {
  const body = (
    <>
      <span className={cn("grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[7px] font-mono text-[12px] font-extrabold", ICON[t.tone].cls)}>{ICON[t.tone].ch}</span>
      <div className="text-[12px] leading-snug">
        <b>{t.title}</b> {t.detail}
        <span className="mt-1.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-card-muted">{t.action}</span>
      </div>
    </>
  );
  const cls = "ticket animate-rise-in flex items-start gap-2.5 p-3";
  return t.href ? (
    <Link href={t.href} className={cn(cls, "transition hover:-translate-y-px")} style={{ animationDelay: `${i * 40}ms` }}>
      {body}
    </Link>
  ) : (
    <div className={cls} style={{ animationDelay: `${i * 40}ms` }}>
      {body}
    </div>
  );
}

function Stack({ parts }: { parts: Array<{ v: number; label: string; cls: string; style?: React.CSSProperties }> }) {
  const t = parts.reduce((s, p) => s + p.v, 0);
  if (!t) return <div className="mt-2 h-[22px] rounded-[7px] bg-panel2" />;
  return (
    <div className="mt-2 flex h-[22px] overflow-hidden rounded-[7px] bg-panel2 font-mono text-[10px] font-semibold">
      {parts.map((p, k) => (
        <span key={k} className={cn("flex items-center overflow-hidden whitespace-nowrap px-2", p.cls)} style={{ width: `${(p.v / t) * 100}%`, ...p.style }}>
          {p.v / t >= 0.12 ? p.label : ""}
        </span>
      ))}
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="mt-2.5 flex justify-between gap-3 text-[11.5px]">
    <span className="lbl text-card-muted">{label}</span>
    <b className="num">{value}</b>
  </div>
);

export default async function WeeklyPage({ searchParams }: { searchParams: { w?: string; c?: string; ads?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "marketing.view")) redirect("/inbox");
  const showSpend = hasPermission(session, "marketing.view_spend");
  const last = lastCompleteWeek();
  const week = isWeek(searchParams.w) && searchParams.w <= last ? searchParams.w : last;
  const cmp = searchParams.c === "avg" ? "avg" : "prev";
  const adsView = searchParams.ads === "look" ? "look" : "best";
  const first = (await firstWeek()) ?? week;

  // This week and up to 4 before it (saved rows; computed once when missing or stale).
  const earlier = [1, 2, 3, 4].map((k) => addWeeks(week, -k)).filter((w) => w >= first);
  const [cur, ...before] = await Promise.all([getWeek(week), ...earlier.map((w) => getWeek(w))]);
  const prev: WeekStats | null = before[0] ?? null;

  const adIds = Array.from(new Set([...cur.adRows.map((a) => a.id), ...(prev?.adRows.map((a) => a.id) ?? [])]));
  const [ads, account, staff] = await Promise.all([
    adIds.length ? prisma.metaAd.findMany({ where: { id: { in: adIds } }, select: { id: true, name: true, thumbnailUrl: true, imagePath: true } }) : Promise.resolve([]),
    prisma.metaAdAccount.findFirst({ select: { currency: true } }),
    listActiveStaff().catch(() => []),
  ]);
  const adById = new Map(ads.map((a) => [a.id, a]));
  const adName = (id: string) => adById.get(id)?.name ?? "Unknown ad";
  const staffName = new Map(staff.map((s) => [s.id, s.name ?? s.email]));
  const cur$ = account?.currency ?? "PHP";
  const money: Money = (x) => (x === null ? "–" : new Intl.NumberFormat("en-PH", { style: "currency", currency: cur$, maximumFractionDigits: 0 }).format(x));
  const short = (x: number) => (x >= 100_000 ? `${money(x / 1000).replace(/\.\d+$/, "")}k` : money(x));

  const tips = takeaways(cur, prev, { showSpend, money: (x) => money(x), adName });
  const v = tileValues(cur);
  const base = cmp === "avg" ? (before.length ? averageTiles(before) : null) : prev ? tileValues(prev) : null;
  const d = (k: TileKey) => (base ? delta(k, v[k], base[k], money) : null);
  const booked = cur.booked.linked + cur.booked.notLinked;
  const maxDay = Math.max(1, ...cur.days.map((x) => x.chats));
  const href = (o: { w?: string; c?: string; ads?: string }) => {
    const q = new URLSearchParams({ w: o.w ?? week, ...((o.c ?? cmp) === "avg" ? { c: "avg" } : {}), ...((o.ads ?? adsView) === "look" ? { ads: "look" } : {}) });
    return `/weekly?${q.toString()}`;
  };

  const best = cur.adRows
    .filter((a) => a.bookings > 0)
    .sort((a, b) => (showSpend ? a.spend / a.bookings - b.spend / b.bookings : b.bookings - a.bookings))
    .slice(0, 3);
  const look = cur.adRows
    .map((a) => {
      const p = prev?.adRows.find((x) => x.id === a.id);
      const cpl = a.leads > 0 ? a.spend / a.leads : null;
      const pcpl = p && p.leads > 0 ? p.spend / p.leads : null;
      const jump = cpl !== null && pcpl !== null && pcpl > 0 && a.leads >= 5 && cpl >= pcpl * 1.3 ? Math.round((cpl / pcpl - 1) * 100) : null;
      return { a, cpl, pcpl, jump };
    })
    .filter((x) => (x.a.bookings === 0 && x.a.leads > 0) || x.jump !== null)
    .sort((x, y) => y.a.spend - x.a.spend)
    .slice(0, 3);
  const split = (s: number | null) => (s === null ? null : `FB ${Math.round(s * 100)}% · IG ${100 - Math.round(s * 100)}%`);

  return (
    <div className="h-full overflow-y-auto">
      <WeeklySeen week={week} latest={last} />
      <div className="mx-auto w-full max-w-6xl space-y-5 p-4 md:p-7">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div className="text-[56px] font-extrabold leading-[.85] tracking-tighter text-accent">{n(booked)}</div>
          <div>
            <h1 className="text-[18px] font-extrabold tracking-tight">booked this week</h1>
            <p className="mt-0.5 text-[11px] text-muted">
              <b className="text-ink">{n(cur.booked.linked)}</b> linked · {n(cur.booked.notLinked)} not linked · from <b className="text-ink">{n(cur.chats)}</b> chats
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {week > first ? (
              <Link href={href({ w: addWeeks(week, -1) })} className="btn px-2.5" aria-label="Week before">‹</Link>
            ) : (
              <span className="btn px-2.5 opacity-40">‹</span>
            )}
            <span className="rounded-[10px] border border-line bg-panel px-2.5 py-1 font-mono text-[11px] font-semibold">{weekLabel(week)}</span>
            {week < last ? (
              <Link href={href({ w: addWeeks(week, 1) })} className="btn px-2.5" aria-label="Week after">›</Link>
            ) : (
              <span className="btn px-2.5 opacity-40">›</span>
            )}
            <div className="flex rounded-xl border border-line bg-panel p-0.5" aria-label="Compare with">
              {(["prev", "avg"] as const).map((k) => (
                <Link key={k} href={href({ c: k })} className={cn("rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", k === cmp ? "bg-ink text-bg" : "text-muted hover:text-ink")}>
                  {k === "prev" ? "vs last wk" : "vs 4-wk avg"}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {tips.length > 0 && (
          <section>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-[16px] font-extrabold tracking-tight">Takeaways</h2>
              <InfoTip className="text-muted" text="Picked by fixed rules from this week's numbers: best and weakest ads, Facebook vs Instagram, reply-time slips, booked chats still missing a booking, and big changes on last week. Up to 5, most useful first." />
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {tips.map((t, i) => (
                <TakeawayCard key={t.id} t={t} i={i} />
              ))}
            </div>
          </section>
        )}

        <div className={cn("grid grid-cols-2 gap-2.5", showSpend ? "md:grid-cols-4" : "md:grid-cols-5")}>
          <Tile label="Chats" value={n(v.chats)} d={d("chats")} hint={prev && cmp === "prev" ? `vs ${n(prev.chats)}` : undefined} />
          <Tile label="Ad chats" value={n(v.adChats)} d={d("adChats")} hint={v.chats ? `${pctOf(Math.min(v.adChats, v.chats), v.chats)} of chats` : undefined} />
          <Tile label="First reply" value={dur(v.firstReply)} d={d("firstReply")} hint="median, chat hours" />
          <Tile label="On time" value={v.onTime === null ? "–" : `${v.onTime}%`} d={d("onTime")} hint={`${n(cur.reply.pastTarget)} went past target`} />
          <Tile label="Booked" value={n(v.booked)} d={d("booked")} hint={`${n(cur.booked.linked)} linked · ${n(cur.booked.notLinked)} not`} />
          {showSpend && <Tile label="Revenue" money value={short(v.revenue)} d={d("revenue")} hint="linked bookings only" />}
          {showSpend && <Tile label="Cost / booking" money value={v.costPerBooking === null ? "–" : money(v.costPerBooking)} d={d("costPerBooking")} hint="ad bookings" />}
          {showSpend && <Tile label="ROAS" money value={v.roas === null ? "–" : `${v.roas.toFixed(1)}×`} d={d("roas")} hint={`${short(cur.ads.spend)} spend`} />}
        </div>

        <div className="grid gap-3.5 lg:grid-cols-[1.2fr_1fr]">
          <div className="ticket p-3.5">
            <div className="mb-1 flex items-center gap-2">
              <h3 className="text-[12px] font-extrabold">Leads &amp; replies by day</h3>
              <InfoTip className="text-card-muted" text="New chats per day (all sources, imported history left out). Green = booked that day (linked + not linked). Under each bar: median first reply in chat hours." />
            </div>
            <div className="mt-2 grid h-[130px] grid-cols-7 items-end gap-2">
              {cur.days.map((x, i) => (
                <div key={i} className="flex h-full flex-col items-center justify-end gap-1">
                  <span className="font-mono text-[10px] font-semibold text-card-muted">{n(x.chats)}</span>
                  <div className="relative w-full max-w-[34px] rounded-t-md rounded-b-sm bg-accent/85" style={{ height: `${Math.max(2, (x.chats / maxDay) * 80)}%` }}>
                    {x.booked > 0 && <i className="absolute inset-x-0 bottom-0 rounded-b-sm bg-ok" style={{ height: `${Math.min(100, Math.max(6, x.chats ? (x.booked / x.chats) * 100 : 100))}%` }} title={`${x.booked} booked`} />}
                  </div>
                  <span className="font-mono text-[10px] font-semibold uppercase text-card-muted">{DAY_NAMES[i]}</span>
                  <span className={cn("font-mono text-[10px] font-semibold", x.firstReplySeconds !== null && cur.reply.firstMedian !== null && x.firstReplySeconds > cur.reply.firstMedian * 1.5 ? "text-danger" : "text-card-muted")}>
                    {dur(x.firstReplySeconds)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-card-muted">
              <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-accent" /> New chats</span>
              <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-ok" /> Booked</span>
              <span className="font-mono">min = median first reply</span>
            </div>
          </div>

          <div className="ticket p-3.5">
            <div className="mb-1 flex items-center gap-2">
              <h3 className="text-[12px] font-extrabold">Reply times by staff</h3>
              <InfoTip className="text-card-muted" text="Chat hours only, same as Reply times. On time = within the target in Settings." />
            </div>
            {cur.staff.length === 0 ? (
              <p className="lbl py-6 text-center text-card-muted">No replies this week</p>
            ) : (
              <table className="w-full text-[11.5px]">
                <thead>
                  <tr className="lbl text-card-muted">
                    <th className="pb-1 text-left font-medium">Staff</th>
                    <th className="pb-1 text-right font-medium">Replies</th>
                    <th className="pb-1 text-right font-medium">Median</th>
                    <th className="pb-1 text-right font-medium">On time</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.staff.slice(0, 8).map((s) => (
                    <tr key={s.key} className="border-t border-card-line">
                      <td className="py-1.5 font-bold">{s.key === "business_suite" ? "Business Suite" : s.key === "unknown" ? "Unknown staff" : staffName.get(s.key) ?? "Former staff"}</td>
                      <td className="num py-1.5 text-right">{n(s.replies)}</td>
                      <td className="num py-1.5 text-right">{dur(s.median)}</td>
                      <td className={cn("num py-1.5 text-right", s.onTimePct !== null && s.onTimePct >= 90 && "text-ok", s.onTimePct !== null && s.onTimePct < 80 && "text-danger")}>{s.onTimePct === null ? "–" : `${s.onTimePct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Row label="Went past target" value={n(cur.reply.pastTarget)} />
          </div>
        </div>

        <div className="grid gap-3.5 lg:grid-cols-2">
          <div className="ticket p-3.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[12px] font-extrabold">Bookings</h3>
              <InfoTip className="text-card-muted" text="Booked = linked to a real booking + marked booked (label or staff) with no booking yet. Revenue only from linked bookings: paid minus refunds, from the booking app." />
            </div>
            <Stack
              parts={[
                { v: cur.booked.linked, label: `${n(cur.booked.linked)} linked`, cls: "bg-ok text-white" },
                { v: cur.booked.notLinked, label: n(cur.booked.notLinked), cls: "text-accent-ink", style: { background: "repeating-linear-gradient(135deg, rgb(var(--c-accent)) 0 6px, rgb(var(--c-accent) / .75) 6px 12px)" } },
              ]}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-card-muted">
              <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-ok" /> Linked{showSpend ? ` · ${money(cur.booked.paid)}` : ""}</span>
              <span className="flex items-center gap-1.5"><span className="inline-block h-[7px] w-[7px] rounded-full bg-accent" /> Not linked · no revenue</span>
            </div>
            <div className="mt-3 flex justify-between gap-3">
              <span className="lbl text-card-muted">New vs repeat (booked)</span>
              <span className="font-mono text-[10px]">{n(cur.booked.new)} new · {n(cur.booked.repeat)} repeat</span>
            </div>
            <Stack
              parts={[
                { v: cur.booked.new, label: `${n(cur.booked.new)} new`, cls: "bg-accent text-accent-ink" },
                { v: cur.booked.repeat, label: `${n(cur.booked.repeat)} repeat`, cls: "bg-ok text-white" },
              ]}
            />
            <Row label="Repeat chats that booked" value={`${n(cur.customers.repeatBooked)} of ${n(cur.customers.repeatChats)} · ${pctOf(cur.customers.repeatBooked, cur.customers.repeatChats)}`} />
            <Row label="New chats that booked" value={`${n(cur.customers.newBooked)} of ${n(cur.customers.newChats)} · ${pctOf(cur.customers.newBooked, cur.customers.newChats)}`} />
            <Row label="Bookings, no chat" value={n(cur.booked.bookingsNoChat)} />
          </div>

          <div className="ticket p-3.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[12px] font-extrabold">Facebook vs Instagram</h3>
              <InfoTip className="text-card-muted" text="Spend and leads are Meta's. Booked and revenue are split by each ad's lead share per placement, so they are estimates (≈)." />
            </div>
            {cur.platform ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {(["facebook", "instagram"] as const).map((p) => {
                    const x = cur.platform![p];
                    return (
                      <div key={p}>
                        <div className="lbl mt-2.5 flex items-center gap-1.5 text-card-muted">
                          <PlatformDot p={p} />
                          {p === "facebook" ? "Facebook" : "Instagram"}
                        </div>
                        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 text-[11px]">
                          {showSpend && (<><dt className="text-card-muted">Spend</dt><dd className="num text-right font-bold">{money(x.spend)}</dd></>)}
                          <dt className="text-card-muted">Leads</dt><dd className="num text-right font-bold">{n(x.leads)}</dd>
                          {showSpend && (<><dt className="text-card-muted">Cost / lead</dt><dd className="num text-right font-bold">{x.leads ? money(x.spend / x.leads) : "–"}</dd></>)}
                          <dt className="text-card-muted">Booked</dt><dd className="num text-right font-bold">≈{n(x.booked)}</dd>
                          {showSpend && (<><dt className="text-card-muted">ROAS</dt><dd className={cn("num text-right font-bold", x.spend > 0 && x.paid / x.spend >= 1 && "text-ok")}>{x.spend > 0 ? `≈${(x.paid / x.spend).toFixed(1)}×` : "–"}</dd></>)}
                        </dl>
                      </div>
                    );
                  })}
                </div>
                {showSpend ? (
                  <Stack
                    parts={[
                      { v: cur.platform.facebook.spend, label: `FB ${pctOf(cur.platform.facebook.spend, cur.platform.facebook.spend + cur.platform.instagram.spend)} spend`, cls: "bg-accent text-accent-ink" },
                      { v: cur.platform.instagram.spend, label: `IG ${pctOf(cur.platform.instagram.spend, cur.platform.facebook.spend + cur.platform.instagram.spend)}`, cls: "bg-info text-info-ink" },
                    ]}
                  />
                ) : (
                  <Stack
                    parts={[
                      { v: cur.platform.facebook.leads, label: `FB ${pctOf(cur.platform.facebook.leads, cur.platform.facebook.leads + cur.platform.instagram.leads)} leads`, cls: "bg-accent text-accent-ink" },
                      { v: cur.platform.instagram.leads, label: `IG ${pctOf(cur.platform.instagram.leads, cur.platform.facebook.leads + cur.platform.instagram.leads)}`, cls: "bg-info text-info-ink" },
                    ]}
                  />
                )}
              </>
            ) : (
              <p className="lbl py-6 text-center text-card-muted">No placement data this week</p>
            )}
          </div>
        </div>

        <div className="ticket p-3.5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="text-[12px] font-extrabold">Ads this week</h3>
            <InfoTip className="text-card-muted" text={showSpend ? "Best = lowest cost per linked booking. Needs a look = leads but no booking (most spend first), or cost per lead up 30%+ on last week." : "Best = most linked bookings. Needs a look = leads but no booking."} />
            <div className="ml-auto flex rounded-xl border border-card-line p-0.5">
              {(["best", "look"] as const).map((k) => (
                <Link key={k} href={href({ ads: k })} scroll={false} className={cn("rounded-[10px] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase", k === adsView ? "bg-card-ink text-card" : "text-card-muted hover:text-card-ink")}>
                  {k === "best" ? "Best" : "Needs a look"}
                </Link>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            {(adsView === "best" ? best.length === 0 : look.length === 0) && <p className="lbl py-4 text-center text-card-muted">{adsView === "best" ? "No ad bookings linked this week" : "Nothing stands out"}</p>}
            {adsView === "best" &&
              best.map((a) => {
                const meta = adById.get(a.id);
                return (
                  <div key={a.id} className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5">
                    <AdImage ad={{ id: a.id, hasImage: !!meta?.imagePath, thumbnailUrl: meta?.thumbnailUrl ?? null }} size={40} />
                    <div className="min-w-0">
                      <div className="truncate text-[11.5px] font-bold">{adName(a.id)}</div>
                      <div className="truncate font-mono text-[10px] text-card-muted">
                        {[split(a.fbShare), `${n(a.bookings)} booked`, showSpend ? `${money(a.spend / a.bookings)} each` : `${n(a.leads)} leads`].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <span className="pill bg-ok/15 text-ok">{showSpend ? `${short(a.paid)} rev` : `${n(a.bookings)} booked`}</span>
                  </div>
                );
              })}
            {adsView === "look" &&
              look.map(({ a, cpl, pcpl, jump }) => {
                const meta = adById.get(a.id);
                return (
                  <div key={a.id} className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5">
                    <AdImage ad={{ id: a.id, hasImage: !!meta?.imagePath, thumbnailUrl: meta?.thumbnailUrl ?? null }} size={40} />
                    <div className="min-w-0">
                      <div className="truncate text-[11.5px] font-bold">{adName(a.id)}</div>
                      <div className="truncate font-mono text-[10px] text-card-muted">
                        {[
                          split(a.fbShare),
                          showSpend && jump !== null && a.bookings > 0 ? `Cost / lead ${money(cpl)} (was ${money(pcpl)})` : null,
                          a.bookings === 0 ? [showSpend ? `${money(a.spend)} spent` : null, `${n(a.leads)} leads`, "0 booked"].filter(Boolean).join(" · ") : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <span className="pill bg-danger/15 text-danger">{a.bookings === 0 ? "0 booked" : showSpend && jump !== null ? `+${jump}% CPL` : ""}</span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
