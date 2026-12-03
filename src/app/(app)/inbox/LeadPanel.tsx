"use client";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { BellRing, Check, Link2, Pencil, RotateCcw, StickyNote, XCircle } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn, formatPeso, fullTime } from "@/lib/utils";
import { formatDuration, slaState } from "@/lib/sla/engine";
import { INTENTS, INTENT_LABEL, LEAD_FIELD_LABEL, type LeadFieldKey } from "@/lib/leads/fields";
import { BOOKING_STEP_LABEL, ladderIndex } from "@/lib/inbox/booking-progress";
import type { Detail } from "./types";
import type { DeskStats } from "./KpiBar";
import { CountUp, PriorityBadge, StageSteps, useNow } from "./bits";
import { ContactSidebar, StageEditor } from "./ContactSidebar";

const TZ = "Asia/Manila";

/** Tells the thread to do something (insert the booking link, note mode, jump to a message). */
const tell = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

async function putLead(id: string, body: unknown): Promise<boolean> {
  const res = await fetch(`/api/inbox/conversations/${id}/lead`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save");
  return res.ok;
}

/** "This chat" reply clock: waiting (in target), breach, or paused while we wait on the customer. */
function ReplyClock({ detail }: { detail: Detail }) {
  const now = useNow(1000);
  const c = detail.conversation;
  const first = (c.contact.name ?? "The customer").split(" ")[0];
  if (c.slaDueAt) {
    const due = new Date(c.slaDueAt);
    const state = slaState(now, c.slaWarnAt ? new Date(c.slaWarnAt) : null, due)!;
    const diff = Math.round((due.getTime() - now.getTime()) / 1000);
    const start = c.lastCustomerMessageAt ? new Date(c.lastCustomerMessageAt).getTime() : due.getTime() - 3600_000;
    const pct = Math.max(2, Math.min(100, ((now.getTime() - start) / Math.max(1, due.getTime() - start)) * 100));
    const breach = state === "overdue";
    return (
      <div className={cn("rounded-2xl border p-3", breach ? "border-danger/50 bg-danger/10" : "border-line bg-panel2")}>
        <div className="flex items-center gap-2">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em]", breach ? "bg-danger text-white" : "bg-accent/15 text-accent")}>
            {breach ? "▲ SLA breach" : state === "warning" ? "● Due soon" : "● Waiting · in target"}
          </span>
          <span className="lbl ml-auto">This chat</span>
        </div>
        <div className={cn("num mt-2 text-[34px] font-bold leading-none", breach ? "text-danger" : "text-accent")}>{breach ? `${formatDuration(-diff)} over` : diff > 3600 ? formatInTimeZone(due, TZ, "h:mm a") : formatDuration(diff)}</div>
        <p className="mt-1.5 text-[12.5px] text-muted">
          {breach ? "The reply target passed. This counts as a missed reply in Reply times." : `${first} is waiting. Reply by ${formatInTimeZone(due, TZ, "h:mm a")}${diff > 3600 ? " (chat hours)" : ""}.`}
        </p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line">
          <i className={cn("block h-full rounded-full transition-[width] duration-1000", breach ? "bg-danger" : "bg-accent")} style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  const paused = c.status !== "resolved" && !!c.lastStaffReplyAt;
  return (
    <div className="rounded-2xl border border-line bg-panel2 p-3">
      <div className="flex items-center gap-2">
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em]", paused ? "bg-info/15 text-info" : "bg-chip text-card-muted")}>
          {paused ? "❚❚ Paused · waiting on customer" : c.status === "resolved" ? "Resolved" : "No reply due"}
        </span>
        <span className="lbl ml-auto">This chat</span>
      </div>
      <p className="mt-2 text-[12.5px] text-muted">
        {paused ? `We replied last${c.lastStaffReplyAt ? ` (${formatInTimeZone(new Date(c.lastStaffReplyAt), TZ, "MMM d, h:mm a")})` : ""}. The reply clock starts again when ${first} writes.` : "Nothing waiting for a reply."}
      </p>
    </div>
  );
}

function FieldTile({ k, detail, onSaved, wide }: { k: LeadFieldKey; detail: Detail; onSaved: () => void; wide?: boolean }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const f = detail.lead.fields[k];
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(f?.value ?? "");
  const [flash, setFlash] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const prev = useRef(f?.value);
  useEffect(() => {
    if (prev.current !== f?.value && prev.current !== undefined) {
      setFlash(true);
      setTimeout(() => setFlash(false), 1000);
    }
    prev.current = f?.value;
    if (!editing) setVal(f?.value ?? "");
  }, [f?.value, editing]);

  async function save() {
    setEditing(false);
    if (val.trim() === (f?.value ?? "")) return;
    if (await putLead(detail.conversation.id, { field: k, value: val })) onSaved();
  }
  const empty = !f || !f.value.trim();
  return (
    <div className={cn("group relative rounded-[10px] border border-card-line px-2.5 py-2 transition hover:border-info", wide && "col-span-2", flash && "animate-flash border-info")}>
      <div className="flex items-center gap-1">
        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-card-muted">{LEAD_FIELD_LABEL[k]}</span>
        {f?.by === "auto" && <span className="ml-auto font-mono text-[8.5px] tracking-[0.06em] text-info">auto</span>}
        {f?.by === "staff" && (
          <span className="ml-auto inline-flex items-center gap-1 font-mono text-[8.5px] tracking-[0.04em] text-[#a24b0b]" title={`Edited ${fullTime(f.at)}`}>
            edited · {f.byName ?? "staff"}
            {canEdit && (
              <button onClick={async () => { if (await putLead(detail.conversation.id, { field: k, auto: true })) onSaved(); }} title="Back to automatic" className="opacity-60 hover:opacity-100">
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </span>
        )}
      </div>
      {editing ? (
        <input
          ref={input}
          autoFocus
          value={val}
          maxLength={120}
          onChange={(e) => setVal(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") { setVal(f?.value ?? ""); setEditing(false); }
          }}
          className="mt-1 w-full border-b-[1.5px] border-info bg-transparent text-[13.5px] font-bold text-card-ink outline-none"
          placeholder={`Type the ${LEAD_FIELD_LABEL[k].toLowerCase()}`}
        />
      ) : (
        <button disabled={!canEdit} onClick={() => setEditing(true)} className="mt-1 flex w-full items-center gap-1 text-left text-[13.5px] font-bold disabled:cursor-default" title={canEdit ? "Click to correct" : undefined}>
          <span className={cn("truncate", empty && "font-medium text-card-muted")}>{empty ? (f?.by === "staff" ? "None" : "Not mentioned yet") : f!.value}</span>
          {canEdit && <Pencil className="ml-auto h-3 w-3 shrink-0 text-card-muted opacity-0 transition group-hover:opacity-100" />}
        </button>
      )}
      {f?.by === "auto" && f.evidence && (
        <button
          onClick={() => f.messageId && tell("inbox:focus-message", f.messageId)}
          disabled={!f.messageId}
          className="mt-0.5 block w-full truncate text-left text-[10.5px] italic text-card-muted hover:text-info disabled:hover:text-card-muted"
          title={f.messageId ? `From the customer's message: ${f.evidence} (click to show it)` : f.evidence}
        >
          “{f.evidence.replace(/^…|…$/g, "")}”
        </button>
      )}
    </div>
  );
}

function FollowUpControl({ detail, onSaved }: { detail: Detail; onSaved: () => void }) {
  const fu = detail.lead.followUp;
  const [editing, setEditing] = useState(false);
  const c = detail.conversation;
  const closed = c.leadStage === "booked" || c.leadStage === "lost";
  const due = fu ? new Date(fu.at) : null;
  const overdue = due ? due <= new Date() : false;
  const defaultVal = formatInTimeZone(new Date(Date.now() + 86_400_000), TZ, "yyyy-MM-dd'T'10:00");
  return (
    <div className={cn("mt-2.5 flex flex-wrap items-center gap-2 rounded-[10px] px-2.5 py-2 text-[12.5px]", closed ? "bg-chip text-card-muted" : overdue ? "bg-[#ffd9da] text-[#8f1d22]" : "bg-[#fff1e4] text-[#8a3f08]")}>
      <BellRing className="h-3.5 w-3.5 shrink-0" />
      {closed ? (
        <span>No follow-up: this lead is {c.leadStage === "booked" ? "booked" : "lost"}.</span>
      ) : editing ? (
        <form
          className="flex flex-1 items-center gap-1.5"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = (e.currentTarget.elements.namedItem("at") as HTMLInputElement).value;
            if (!v) return;
            const iso = new Date(`${v}:00+08:00`).toISOString();
            if (await putLead(c.id, { followUpAt: iso })) { setEditing(false); onSaved(); }
          }}
        >
          <input name="at" type="datetime-local" defaultValue={fu ? formatInTimeZone(new Date(fu.at), TZ, "yyyy-MM-dd'T'HH:mm") : defaultVal} className="min-w-0 flex-1 rounded-md border border-current/30 bg-white/60 px-1.5 py-0.5 text-xs text-[#1d1714]" />
          <button className="rounded-md bg-[#1d1714] px-2 py-0.5 text-xs font-semibold text-white">Set</button>
          <button type="button" onClick={() => setEditing(false)} className="text-xs underline">Cancel</button>
        </form>
      ) : fu ? (
        <>
          <span>
            Follow up <b>{formatInTimeZone(new Date(fu.at), TZ, "EEE MMM d, h:mm a")}</b>
            <span className="opacity-70"> · {fu.by === "auto" ? "auto, a day after our reply" : `set by ${fu.byName ?? "staff"}`}</span>
          </span>
          <span className="ml-auto flex gap-2">
            <button onClick={() => setEditing(true)} className="underline">Change</button>
            <button onClick={async () => { if (await putLead(c.id, { followUpAt: null })) onSaved(); }} className="underline">Clear</button>
          </span>
        </>
      ) : (
        <>
          <span>No follow-up set</span>
          <button onClick={() => setEditing(true)} className="ml-auto underline">Set one</button>
        </>
      )}
    </div>
  );
}

function BookingLinkCard({ detail }: { detail: Detail }) {
  const bl = detail.bookingLink;
  const b = bl?.booking ?? null;
  const idx = bl ? (bl.sentAt ? Math.max(ladderIndex(b?.step ?? null), 0) : -1) : -1;
  const dropped = b?.step === "dropped";
  const steps = [
    { label: "Link sent in chat", at: bl?.sentAt ? formatInTimeZone(new Date(bl.sentAt), TZ, "MMM d, h:mm a") : bl ? "Made, not sent yet" : "—" },
    { label: b ? `Booking made · ${b.referenceCode}` : "Booking made on the website", at: b ? formatInTimeZone(new Date(b.madeAt), TZ, "MMM d, h:mm a") : "—" },
    { label: b ? (b.paid >= b.totalAmount && b.totalAmount > 0 ? `Paid in full · ${formatPeso(b.paid)}` : b.paid > 0 ? `Deposit paid · ${formatPeso(b.paid)} of ${formatPeso(b.totalAmount)}` : "Payment · not yet") : "Payment verified", at: b && b.paid > 0 ? "verified" : "—" },
    { label: b ? `Confirmed · ${b.packageName}, ${formatInTimeZone(new Date(b.sessionDate), TZ, "MMM d")}` : "Booking confirmed", at: b && (b.step === "confirmed" || b.step === "done") ? b.status.replace(/_/g, " ") : "—" },
  ];
  const state = !bl ? "Not sent" : dropped ? "Cancelled" : !b ? (bl.sentAt ? "Sent · waiting" : "Not sent") : BOOKING_STEP_LABEL[b.step].split(" · ")[0];
  const tone = !bl || (!b && !bl.sentAt) ? "bg-[#e3f4fa] text-[#0e7194]" : dropped ? "bg-[#ffd9da] text-[#b4232a]" : !b ? "bg-[#fff1e4] text-[#a24b0b]" : "bg-[#d9f2e4] text-[#1d7a4c]";
  return (
    <section className="ticket p-3.5">
      <div className="flex items-center gap-2">
        <span className="lbl !text-card-muted">Booking link</span>
        <span className={cn("pill ml-auto", tone)}>{state}</span>
      </div>
      {bl ? (
        <div className="mt-2 break-all rounded-lg bg-chip px-2.5 py-1.5 font-mono text-[11.5px] dark:bg-chip">{bl.url.replace(/^https?:\/\//, "")}</div>
      ) : (
        <p className="mt-2 text-[12.5px] text-card-muted">No link yet. Sending one gives this chat its own code, so the booking ties back here by itself.</p>
      )}
      <ol className="mt-2.5">
        {steps.map((s, i) => (
          <li key={i} className={cn("grid grid-cols-[14px_1fr_auto] items-start gap-2 py-1 text-[12.5px]", i <= idx ? "text-card-ink" : "text-card-muted")}>
            <i
              className={cn(
                "mt-1 h-2.5 w-2.5 rounded-full border-[1.5px] transition-all duration-500",
                dropped && i > 0 ? "border-danger bg-danger" : i < idx || (i === idx && i === 3) ? "border-ok bg-ok shadow-[0_0_0_4px_rgb(var(--c-ok)/.2)]" : i === idx ? "border-info bg-info" : "border-card-line"
              )}
            />
            <span>{s.label}</span>
            <em className="font-mono text-[10px] not-italic">{s.at}</em>
          </li>
        ))}
      </ol>
      <p className="mt-1.5 font-mono text-[9px] uppercase leading-relaxed tracking-[0.08em] text-card-muted">
        Opens the booking page with the code saved. The booking app keeps it on the booking; the inbox ties it back within minutes, verified, and moves the stage to Booked.
      </p>
    </section>
  );
}

function AdSourceCard({ detail }: { detail: Detail }) {
  const ad = detail.adChain;
  if (!ad) {
    return (
      <section className="ticket p-3.5">
        <span className="lbl !text-card-muted">Source</span>
        <p className="mt-1.5 text-[12.5px] text-card-muted">Direct message. Meta sent no ad data for this customer.</p>
      </section>
    );
  }
  const s = ad.stats;
  const cpl = s && s.metaLeads ? s.spend / s.metaLeads : null;
  const conv = s && s.leads ? Math.round((s.booked / s.leads) * 100) : null;
  const roas = s && s.spend ? s.revenue / s.spend : null;
  return (
    <section className="ticket p-3.5">
      <div className="flex items-center gap-2">
        <span className="lbl !text-card-muted">Ad source</span>
        <span className={cn("pill ml-auto", ad.platform === "instagram" ? "bg-[#ffe0ee] text-[#b72a6b]" : "bg-[#dfe8ff] text-[#2851c9]")}>{ad.platform === "instagram" ? "Instagram" : "Facebook"} ad</span>
      </div>
      <div className="mt-2.5 flex gap-3">
        {ad.hasImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/media/ad/${ad.adId}`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} className="h-[72px] w-[72px] shrink-0 rounded-lg bg-chip object-cover" />
        )}
        <dl className="min-w-0 flex-1 text-[12.5px]">
          {[
            ["Campaign", ad.campaignName],
            ["Ad set", ad.adsetName],
            ["Ad", ad.adName],
          ].map(([k, v]) => (
            <div key={k} className="grid grid-cols-[58px_1fr] gap-2 border-t border-card-line py-1 first:border-t-0 first:pt-0">
              <dt className="font-mono text-[9px] uppercase leading-[1.9] tracking-[0.1em] text-card-muted">{k}</dt>
              <dd className="truncate" title={v ?? undefined}>{v ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
      {s && (
        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          {[
            ["CPL", cpl === null ? "–" : formatPeso(Math.round(cpl))],
            ["Conv.", conv === null ? "–" : `${conv}%`],
            ["ROAS", roas === null ? "–" : `${roas.toFixed(1)}×`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-chip px-2 py-1.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-card-muted">{k}</span>
              <b className="num block text-[15px]">{v}</b>
            </div>
          ))}
          <p className="col-span-3 font-mono text-[9px] uppercase tracking-[0.08em] text-card-muted">Whole campaign, last 30 days</p>
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-card-muted">First came from this ad {formatInTimeZone(new Date(ad.receivedAt), TZ, "MMM d, h:mm a")}</p>
    </section>
  );
}

function TeamCard({ stats }: { stats: DeskStats | null }) {
  const t = stats?.team;
  const min = (s: number | null | undefined) => (s === null || s === undefined ? null : Math.max(0, Math.round(s / 60)));
  const tiles: { label: string; value: number | null; unit: string; tone?: "danger" | "accent" }[] = [
    { label: "First response · median", value: min(t?.firstMedianSeconds), unit: "min today" },
    { label: "Avg response · all", value: min(t?.avgSeconds), unit: "min today" },
    { label: "Unanswered", value: t?.waiting ?? null, unit: "waiting now" },
    { label: "Due soon", value: t?.dueSoon ?? null, unit: "in warning", tone: "accent" },
    { label: "Overdue · breach", value: t?.overdue ?? null, unit: "past target", tone: "danger" },
    { label: "On time", value: t?.onTimePercent7d ?? null, unit: "% · 7 days" },
  ];
  return (
    <section className="rounded-2xl border border-line bg-panel2 p-3">
      <div className="flex items-center"><span className="lbl">Team · today</span></div>
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {tiles.map((x) => (
          <div key={x.label} className="rounded-[10px] bg-panel px-2.5 py-2">
            <span className="lbl block text-[9px]">{x.label}</span>
            <b className={cn("num mt-1.5 block text-xl font-bold", x.tone === "danger" && x.value ? "text-danger" : x.tone === "accent" && x.value ? "text-accent" : "")}>
              {x.value === null ? "–" : <CountUp value={x.value} />}
            </b>
            <span className="lbl text-[9px]">{x.unit}</span>
          </div>
        ))}
      </div>
      <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
        <b className="text-ink">Waiting</b> means the customer wrote last and we&apos;re still inside the target. <b className="text-ink">Breach</b> means the target passed. <b className="text-ink">Waiting on customer</b> means we replied last, so the clock is paused.
      </p>
    </section>
  );
}

export function LeadPanel({ detail, stats, onChanged, onDeleted }: { detail: Detail; stats: DeskStats | null; onChanged: () => void; onDeleted: () => void }) {
  const { data: session } = useSession();
  const canReply = session?.user.permissions.includes("inbox.reply") ?? false;
  const c = detail.conversation;
  const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
  const repeat = detail.bookings.some((b) => !detail.bookingLink?.booking || b.id !== detail.bookingLink.booking.id);
  const intents = new Set(detail.lead.intents);
  const [stageOpen, setStageOpen] = useState(false);
  const lastInquiry = c.lastCustomerMessageAt;

  return (
    <div className="space-y-3 p-3.5">
      <ReplyClock detail={detail} />

      <section className="ticket p-3.5">
        <div className="flex items-center gap-1.5">
          <span className="lbl !text-card-muted">Lead</span>
          <span className="ml-auto" />
          <PriorityBadge priority={c.leadPriority} />
          {repeat && <span className="pill bg-[#d9f2e4] text-[#1d7a4c]">Repeat</span>}
          {c.leadStage === "booked" && <span className="pill animate-drop-in bg-ok text-white">Booked ✓</span>}
        </div>
        <h3 className="mt-1.5 truncate text-lg font-extrabold tracking-tight">{name}</h3>
        <StageSteps stage={c.leadStage} maxRank={c.leadMaxRank} />
        {(c.leadStage === "quiet" || c.leadStage === "lost") && <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#b4232a]">{c.leadStage === "lost" ? "Marked lost" : "Went quiet"}</p>}

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-card-muted">Intent</span>
          {INTENTS.map((i) => (
            <span key={i} className={cn("rounded-full px-2 py-0.5 text-[11.5px] transition", intents.has(i) ? "bg-[#e3f4fa] text-[#0e7194]" : "border border-dashed border-card-line text-card-muted")}>
              {intents.has(i) && <Check className="mr-0.5 inline h-3 w-3" />}
              {INTENT_LABEL[i]}
            </span>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <FieldTile k="package" detail={detail} onSaved={onChanged} />
          <FieldTile k="date" detail={detail} onSaved={onChanged} />
          <FieldTile k="people" detail={detail} onSaved={onChanged} />
          <FieldTile k="budget" detail={detail} onSaved={onChanged} />
          <FieldTile k="requests" detail={detail} onSaved={onChanged} wide />
          <div className="rounded-[10px] border border-card-line px-2.5 py-2">
            <div className="flex"><span className="font-mono text-[9px] uppercase tracking-[0.12em] text-card-muted">Last inquiry</span><span className="ml-auto font-mono text-[8.5px] text-info">live</span></div>
            <div className="mt-1 text-[13.5px] font-bold">{lastInquiry ? formatInTimeZone(new Date(lastInquiry), TZ, "MMM d, h:mm a") : "—"}</div>
          </div>
          <div className="rounded-[10px] border border-card-line px-2.5 py-2">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-card-muted">First contact</span>
            <div className="mt-1 text-[13.5px] font-bold">{formatInTimeZone(new Date(c.createdAt), TZ, "MMM d, yyyy")}</div>
          </div>
        </div>
        <p className="mt-2 font-mono text-[9px] uppercase leading-relaxed tracking-[0.08em] text-card-muted">Click a field to correct it. Auto fields keep updating from new messages until edited; the quote shows the message it came from.</p>

        <FollowUpControl detail={detail} onSaved={onChanged} />

        {canReply && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button onClick={() => tell("inbox:insert-link")} className="inline-flex items-center gap-1 rounded-full bg-info px-3 py-1.5 text-xs font-semibold text-info-ink transition hover:-translate-y-px">
              <Link2 className="h-3 w-3" /> {detail.bookingLink ? "Insert booking link" : "Send booking link"}
            </button>
            <button onClick={() => tell("inbox:note")} className="inline-flex items-center gap-1 rounded-full border border-card-line px-3 py-1.5 text-xs font-semibold transition hover:border-info">
              <StickyNote className="h-3 w-3" /> Note
            </button>
            <button onClick={() => setStageOpen((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-card-line px-3 py-1.5 text-xs font-semibold transition hover:border-info">
              <XCircle className="h-3 w-3" /> Stage / lost
            </button>
          </div>
        )}
        {stageOpen && <div className="mt-3 animate-rise-in rounded-[10px] border border-card-line p-2.5"><StageEditor detail={detail} onChanged={onChanged} /></div>}
      </section>

      <BookingLinkCard detail={detail} />
      <AdSourceCard detail={detail} />
      <TeamCard stats={stats} />
      <ContactSidebar detail={detail} onChanged={onChanged} onDeleted={onDeleted} />
    </div>
  );
}
