"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { ChevronDown, RefreshCw } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn, shortTime } from "@/lib/utils";
import { addDays, followedUpToday, sectionsFor, sortFollowUps, type FollowUpData, type FollowUpRow } from "@/lib/leads/follow-ups";
import { STAGE_LABEL, type LeadStage } from "@/lib/leads/stages";
import { InfoTip } from "@/components/InfoTip";
import { Avatar, CountUp, PlatformBadge, PriorityBadge, ShootDateChip, VisitChip } from "../inbox/bits";

const TZ = "Asia/Manila";
const dayLabel = (day: string, f: string) => formatInTimeZone(new Date(`${day}T04:00:00Z`), TZ, f);

/** Whose turn it is, or that someone already followed up today. */
function Turn({ r, today, now, due }: { r: FollowUpRow; today: string; now: Date; due?: boolean }) {
  if (followedUpToday(r, today)) return <span className="pill bg-[#2f8f5f] text-white">✓ Followed up {formatInTimeZone(new Date(r.lastStaffReplyAt!), TZ, "h:mm a")}</span>;
  if (r.slaDueAt) return <span className={cn("pill", new Date(r.slaDueAt) < now ? "bg-danger text-white" : "bg-[#fde3c8] text-[#9a4a0c]")}>Needs reply</span>;
  if (due && r.followUpAt) return <span className="pill border border-[#e6c9a0] bg-[#fff8ef] text-[#8a5a1a]">Due {formatInTimeZone(new Date(r.followUpAt), TZ, "h:mm a")}</span>;
  if (r.lastStaffReplyAt && (!r.lastCustomerMessageAt || r.lastStaffReplyAt > r.lastCustomerMessageAt))
    return <span className="pill bg-chip text-card-muted">We replied {shortTime(r.lastStaffReplyAt, now)}</span>;
  return <span className="pill bg-chip text-card-muted">{STAGE_LABEL[r.stage as LeadStage] ?? r.stage}</span>;
}

function Row({ r, today, now, due }: { r: FollowUpRow; today: string; now: Date; due?: boolean }) {
  const done = followedUpToday(r, today);
  return (
    <Link
      href={`/inbox?chat=${r.id}`}
      className={cn(
        "ticket grid animate-rise-in items-center gap-x-3 gap-y-1.5 px-3 py-2 transition hover:-translate-y-px hover:shadow-lift",
        "grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(160px,220px)_120px_110px_minmax(0,140px)_minmax(0,1fr)_auto]",
        done && "opacity-55"
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Avatar name={r.name} contactId={r.contactId} hasPhoto={r.hasPhoto} size={26} />
        <b className="truncate text-[12px]">{r.name}</b>
        <PlatformBadge platform={r.platform} />
        <PriorityBadge priority={r.priority as never} />
      </span>
      <span className="justify-self-end lg:hidden"><Turn r={r} today={today} now={now} due={due} /></span>
      <span className="flex flex-wrap gap-1 lg:contents">
        <span><ShootDateChip day={r.day} kind={r.dateKind} label={r.dateLabel} today={today} time /></span>
        <span><VisitChip plan={r.visit} short /></span>
        <span className="truncate text-[11px] text-card-muted">{r.lead || "—"}</span>
      </span>
      <span className="col-span-2 truncate text-[11px] text-card-muted lg:col-span-1" title={r.dateEvidence ?? r.preview ?? undefined}>
        {r.dateEvidence ? `“${r.dateEvidence}”` : r.preview ?? ""} <span className="font-mono text-[10px]">· {shortTime(r.lastMessageAt, now)}</span>
      </span>
      <span className="hidden justify-self-end lg:block"><Turn r={r} today={today} now={now} due={due} /></span>
    </Link>
  );
}

function Section({ title, tip, rows, today, now, due, fold = false, empty }: { title: string; tip: string; rows: FollowUpRow[]; today: string; now: Date; due?: boolean; fold?: boolean; empty?: string }) {
  const [open, setOpen] = useState(!fold);
  if (!rows.length && !empty) return null;
  return (
    <section className="space-y-1.5">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
        <span className="lbl text-ink">{title}</span>
        <span className="rounded-full bg-line px-1.5 py-px font-mono text-[9.5px]">{rows.length}</span>
        <InfoTip className="text-muted" text={tip} />
        <ChevronDown className={cn("ml-auto h-3.5 w-3.5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (rows.length ? rows.map((r) => <Row key={r.id} r={r} today={today} now={now} due={due} />) : <p className="lbl py-3 text-center">{empty}</p>)}
    </section>
  );
}

export function FollowUps() {
  const { data: session } = useSession();
  const [data, setData] = useState<FollowUpData | null>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string>("today");
  const [mine, setMine] = useState(false);
  const [walkins, setWalkins] = useState(false);
  const now = useMemo(() => new Date(), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/leads/follow-ups", { cache: "no-store" });
    setLoading(false);
    if (!res.ok) return void toast.error("Couldn't load follow-ups");
    setData((await res.json()) as FollowUpData);
  }, []);
  useEffect(() => void load(), [load]);

  const keep = useCallback(
    (rows: FollowUpRow[]) => rows.filter((r) => (!mine || r.assignedUserId === session?.user.id) && (!walkins || r.visit === "walkin" || r.visit === "either")),
    [mine, walkins, session?.user.id]
  );

  if (!data) return <div className="p-6"><div className="surface h-40 animate-pulse opacity-50" /></div>;
  const today = data.today;
  const rows = keep(data.rows);
  const selected = sel === "today" ? today : sel;
  const s = sel === "later" || sel === "noday" ? null : sectionsFor(rows, selected, today);
  const todo = sectionsFor(rows, today, today);
  const open = [...todo.shoot, ...todo.due, ...todo.passed].filter((r) => !followedUpToday(r, today)).length;
  const doneCount = rows.filter((r) => followedUpToday(r, today)).length;

  const tile = (key: string, top: string, count: number, sub: string, subTone = "text-muted") => (
    <button
      key={key}
      onClick={() => setSel(key)}
      className={cn("flex min-w-0 flex-col gap-0.5 rounded-[14px] border px-3 py-2 text-left transition hover:-translate-y-px", sel === key ? "border-accent bg-accent/10" : "border-line bg-panel")}
    >
      <span className={cn("lbl truncate", sel === key && "!text-accent")}>{top}</span>
      <b className={cn("num text-[18px] leading-tight", !count && "text-muted")}>{count}</b>
      <span className={cn("truncate font-mono text-[9px] uppercase tracking-[0.1em]", subTone)}>{sub}</span>
    </button>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-b border-line px-5 pb-3.5 pt-5">
        <div className="text-[56px] font-extrabold leading-[.85] tracking-tighter text-accent"><CountUp value={open} /></div>
        <div>
          <h1 className="text-[18px] font-extrabold tracking-tight">to follow up today</h1>
          <p className="mt-0.5 text-[11px] text-muted">
            {dayLabel(today, "EEE, MMM d")} · <b className="text-ink">{todo.shoot.length}</b> shoot today · <b className="text-ink">{todo.due.length}</b> due · <b className="text-ink">{todo.passed.length}</b> date passed · <b className="text-ok">{doneCount}</b> done
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={() => setMine((v) => !v)} className={cn("btn", mine && "btn-primary")}>Mine</button>
          <button onClick={() => setWalkins((v) => !v)} className={cn("btn", walkins && "btn-primary")}>Walk-ins only</button>
          <button onClick={() => void load()} disabled={loading} className="btn" title="Refresh"><RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /></button>
        </div>
      </div>

      <div className="space-y-5 p-4 md:p-5">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 xl:grid-cols-9">
          {data.strip.map((d, i) => {
            const n = keep(data.rows).filter((r) => r.dateKind === "day" && r.day === d.day);
            const w = n.filter((r) => r.visit === "walkin" || r.visit === "either").length;
            return tile(i === 0 ? "today" : d.day, i === 0 ? `Today · ${dayLabel(d.day, "EEE d")}` : dayLabel(d.day, "EEE d"), n.length, w ? `${w} walk-in` : "—", w ? "text-ok" : "text-muted");
          })}
          {tile("later", "Later", data.later, dayLabel(addDays(today, 7), "MMM d") + " +")}
          {tile("noday", "No date yet", data.noDay, "hot / warm")}
        </div>

        {s && sel === "today" && (
          <>
            <Section title="Shoot date today" tip="Preferred date is today and the chat isn't booked. Followed up = any staff message today." rows={s.shoot} today={today} now={now} empty="No shoot dates today" />
            <Section title="Follow-up due" tip="Reminders set by staff, or 24h after price or link with no answer." rows={s.due} today={today} now={now} due />
            <Section title="Date passed, not booked" tip="Preferred date was in the last 2 days and no booking is tied. Ask if they came or want a new date." rows={s.passed} today={today} now={now} />
            <Section title={`Coming up · ${dayLabel(addDays(today, 1), "EEE")} to ${dayLabel(addDays(today, 2), "EEE")}`} tip="Preferred date in the next 2 days." rows={s.coming} today={today} now={now} fold />
          </>
        )}
        {s && sel !== "today" && <Section title={`Shoot date ${dayLabel(selected, "EEE, MMM d")}`} tip="Preferred date on this day, not booked yet." rows={s.shoot} today={today} now={now} empty="None" />}
        {sel === "later" && <Section title="Later" tip="Preferred date after this week (first 80)." rows={keep(data.laterRows)} today={today} now={now} empty="None" />}
        {sel === "noday" && <Section title="No date yet · hot and warm" tip="No exact day yet (no date, a week or a month). Hot and warm chats from the last 30 days (first 80)." rows={sortFollowUps(keep(data.noDayRows), today)} today={today} now={now} empty="None" />}
      </div>
    </div>
  );
}
