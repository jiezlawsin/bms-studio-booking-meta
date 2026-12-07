"use client";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { BellRing, Check, ChevronDown, Copy, ImageOff, Link2, RotateCcw, StickyNote, XCircle } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn, formatPeso } from "@/lib/utils";
import { formatDuration, slaState } from "@/lib/sla/engine";
import { INTENTS, INTENT_LABEL, LEAD_FIELD_KEYS, LEAD_FIELD_LABEL, VISIT_LABEL, VISIT_PLANS, visitPlanOf, type LeadFieldKey } from "@/lib/leads/fields";
import { manilaDay } from "@/lib/leads/follow-ups";
import { ladderIndex } from "@/lib/inbox/booking-progress";
import type { Detail } from "./types";
import { CustomerBadge, PriorityBadge, ShootDateChip, StageSteps, useNow } from "./bits";
import { BookingHistory, ContactSidebar, StageEditor, TagRow } from "./ContactSidebar";

const TZ = "Asia/Manila";
const t = (d: string | Date, f: string) => formatInTimeZone(new Date(d), TZ, f);

/** Tells the thread to do something (insert the booking link, note mode, jump to a message). */
const tell = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

async function putLead(id: string, body: unknown): Promise<boolean> {
  const res = await fetch(`/api/inbox/conversations/${id}/lead`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save");
  return res.ok;
}

export { InfoTip } from "@/components/InfoTip";
import { InfoTip } from "@/components/InfoTip";
import { Finder, type BookingHit } from "../matches/MatchQueues";

const TAG = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-[5px] font-mono text-[9.5px] font-semibold uppercase leading-none tracking-[0.1em]";

/** "This chat": a short state tag, one big number, one line, a bar (explanations live in the ⓘ). */
function ReplyClock({ detail }: { detail: Detail }) {
  const now = useNow(1000);
  const c = detail.conversation;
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
          <span className={cn(TAG, breach ? "bg-danger text-white" : "bg-accent/15 text-accent")}>
            <i className={cn("h-1.5 w-1.5 rounded-full bg-current", !breach && "animate-soft-blink")} />
            {breach ? "Breach" : state === "warning" ? "Due soon" : "Waiting"}
          </span>
          <span className="lbl ml-auto">This chat</span>
          <InfoTip className="text-muted" text="The customer wrote last. The target counts chat hours only. It turns red (Breach) once the target passes, and counts as a missed reply." />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <b className={cn("num text-[30px] font-bold leading-none tracking-tight", breach ? "text-danger" : "text-accent")}>
            {breach ? formatDuration(-diff) : diff > 3600 ? t(due, "h:mm a") : formatDuration(diff)}
          </b>
          <span className="text-[11.5px] text-muted">{breach ? "over target" : diff > 3600 ? "reply by (chat hours)" : `left · by ${t(due, "h:mm a")}`}</span>
        </div>
        <div className="mt-2.5 h-[5px] overflow-hidden rounded-full bg-line">
          <i className={cn("block h-full rounded-full transition-[width] duration-1000", breach ? "animate-stripe-slide bg-[repeating-linear-gradient(-45deg,#ef5a5f_0_5px,#f6a3a6_5px_10px)] bg-[length:200%_100%]" : "bg-accent")} style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  const booked = c.leadStage === "booked";
  const paused = !booked && c.status !== "resolved" && !!c.lastStaffReplyAt;
  const since = c.lastStaffReplyAt ? Math.max(0, Math.round((now.getTime() - new Date(c.lastStaffReplyAt).getTime()) / 1000)) : null;
  const session = detail.bookingLink?.booking?.sessionDate ?? null;
  return (
    <div className="rounded-2xl border border-line bg-panel2 p-3">
      <div className="flex items-center gap-2">
        <span className={cn(TAG, booked ? "bg-ok/15 text-ok" : paused ? "bg-info/15 text-info" : "bg-line text-muted")}>
          {booked ? "✓ Booked" : paused ? "❚❚ Paused" : c.status === "resolved" ? "Resolved" : "Nothing due"}
        </span>
        <span className="lbl ml-auto">This chat</span>
        <InfoTip
          className="text-muted"
          text={booked ? "Booked chats get no follow-ups. The reply clock starts again if the customer writes." : "We replied last, so no reply clock runs. It starts again when the customer writes."}
        />
      </div>
      {booked && session ? (
        <div className="mt-2 flex items-baseline gap-2">
          <b className="num text-[22px] font-bold leading-none tracking-tight">{t(session, "MMM d")}</b>
          <span className="text-[11.5px] text-muted">session</span>
        </div>
      ) : paused && since !== null ? (
        <>
          <div className="mt-2 flex items-baseline gap-2">
            <b className="num text-[30px] font-bold leading-none tracking-tight text-muted">{formatDuration(since)}</b>
            <span className="text-[11.5px] text-muted">since our reply</span>
          </div>
          <div className="mt-2.5 h-[5px] rounded-full bg-line" />
        </>
      ) : null}
    </div>
  );
}

/** One compact field row: label (fixed), value, and a small marker (A = auto, ✎ = edited by staff). */
function FieldRow({ k, detail, onSaved }: { k: LeadFieldKey; detail: Detail; onSaved: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const f = detail.lead.fields[k];
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(f?.value ?? "");
  const [flash, setFlash] = useState(false);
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
  async function revert() {
    setEditing(false);
    if (await putLead(detail.conversation.id, { field: k, auto: true })) onSaved();
  }
  const empty = !f || !f.value.trim();
  const tip =
    f?.by === "auto"
      ? `Auto${f.evidence ? ` · from “${f.evidence.replace(/^…|…$/g, "")}”` : ""}${f.messageId ? ". Click A to show the message." : ""}`
      : f?.by === "staff"
        ? `Edited by ${f.byName ?? "staff"} · ${t(f.at, "MMM d, h:mm a")}. Auto updates are off for this field.`
        : "";

  return (
    <div
      className={cn(
        "grid grid-cols-[78px_minmax(0,1fr)_18px] items-center gap-2 rounded-md border-b border-card-line px-1 py-[6px] transition",
        editing ? "bg-[#fffaf4] outline outline-[1.5px] outline-accent" : canEdit && "cursor-text hover:bg-black/[.04]",
        flash && "animate-flash"
      )}
      onClick={() => canEdit && !editing && setEditing(true)}
    >
      <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-card-muted">{LEAD_FIELD_LABEL[k]}</span>
      {editing ? (
        <input
          autoFocus
          value={val}
          maxLength={120}
          onChange={(e) => setVal(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") { setVal(f?.value ?? ""); setEditing(false); }
          }}
          className="w-full bg-transparent text-[12px] font-semibold text-card-ink outline-none placeholder:font-normal placeholder:text-card-muted"
          placeholder="Type to correct"
        />
      ) : (
        <span className={cn("flex min-w-0 items-center gap-1.5 text-[12px]", empty ? "text-card-muted opacity-70" : "font-semibold")} title={empty ? undefined : f!.value}>
          <span className="truncate">{empty ? "—" : f!.value}</span>
          {k === "date" && f?.kind === "day" && <ShootDateChip day={f.day ?? null} kind="day" today={manilaDay(new Date())} />}
        </span>
      )}
      {editing && f?.by === "staff" ? (
        <button onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); void revert(); }} title="Back to auto" className="grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-accent/15 text-accent">
          <RotateCcw className="h-2.5 w-2.5" />
        </button>
      ) : f?.by === "auto" ? (
        <button
          onClick={(e) => { e.stopPropagation(); if (f.messageId) tell("inbox:focus-message", f.messageId); }}
          title={tip}
          className="grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-info/15 font-mono text-[9px] font-bold text-info"
        >
          A
        </button>
      ) : f?.by === "staff" ? (
        <span title={tip} className="grid h-[18px] w-[18px] cursor-help place-items-center rounded-[5px] bg-accent/15 text-[10px] text-accent">✎</span>
      ) : (
        <span />
      )}
    </div>
  );
}

const VISIT_TONE: Record<string, string> = {
  walkin: "border-[#2f8f5f] text-[#2f8f5f]",
  reserve: "border-[#1e7fa0] text-[#1e7fa0]",
  either: "border-card-muted text-card-ink",
  unsure: "border-card-muted text-card-muted",
};
const VISIT_ON: Record<string, string> = { walkin: "bg-[#2f8f5f] text-white border-[#2f8f5f]", reserve: "bg-[#1e7fa0] text-white border-[#1e7fa0]", either: "bg-card-ink text-card border-card-ink", unsure: "bg-card-ink text-card border-card-ink" };

/** Visit: Walk-in / Reserve / Either / Not sure. Auto from the customer's words; a tap locks it. */
function VisitRow({ detail, onSaved }: { detail: Detail; onSaved: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const f = detail.lead.fields.visit;
  const plan = visitPlanOf(f?.value);
  const pick = async (p: string) => {
    const body = f?.by === "staff" && plan === p ? { field: "visit", auto: true } : { field: "visit", value: VISIT_LABEL[p as keyof typeof VISIT_LABEL] };
    if (await putLead(detail.conversation.id, body)) onSaved();
  };
  return (
    <div className="grid grid-cols-[78px_minmax(0,1fr)_18px] items-center gap-2 border-b border-card-line px-1 py-[6px]">
      <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-card-muted">{LEAD_FIELD_LABEL.visit}</span>
      <span className="flex flex-wrap gap-1">
        {VISIT_PLANS.map((p) => (
          <button
            key={p}
            disabled={!canEdit}
            onClick={() => void pick(p)}
            title={f?.by === "staff" && plan === p ? "Back to auto" : undefined}
            className={cn("pill border bg-transparent transition disabled:cursor-default", plan === p ? VISIT_ON[p] : cn(VISIT_TONE[p], "opacity-60 hover:opacity-100"))}
          >
            {VISIT_LABEL[p]}
          </button>
        ))}
      </span>
      {f?.by === "auto" ? (
        <button
          onClick={() => f.messageId && tell("inbox:focus-message", f.messageId)}
          title={`Auto${f.evidence ? ` · from “${f.evidence.replace(/^…|…$/g, "")}”` : ""}`}
          className="grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-info/15 font-mono text-[9px] font-bold text-info"
        >
          A
        </button>
      ) : f?.by === "staff" ? (
        <span title={`Set by ${f.byName ?? "staff"} · ${t(f.at, "MMM d, h:mm a")}. Tap it again for auto.`} className="grid h-[18px] w-[18px] cursor-help place-items-center rounded-[5px] bg-accent/15 text-[10px] text-accent">✎</span>
      ) : (
        <span />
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
    <div
      className={cn(
        "mt-2.5 flex items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-[11px]",
        closed || (!fu && !editing) ? "border border-dashed border-card-line text-card-muted" : overdue ? "bg-[#ffd9da] text-[#8f1d22]" : "bg-[#fff1e4] text-[#8a3f08]"
      )}
    >
      <BellRing className="h-3 w-3 shrink-0" />
      {closed ? (
        <span>No follow-ups ({c.leadStage})</span>
      ) : editing ? (
        <form
          className="flex flex-1 items-center gap-1.5"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = (e.currentTarget.elements.namedItem("at") as HTMLInputElement).value;
            if (!v) return;
            if (await putLead(c.id, { followUpAt: new Date(`${v}:00+08:00`).toISOString() })) { setEditing(false); onSaved(); }
          }}
        >
          <input name="at" type="datetime-local" defaultValue={fu ? t(fu.at, "yyyy-MM-dd'T'HH:mm") : defaultVal} className="min-w-0 flex-1 rounded-md border border-card-line bg-white/70 px-1.5 py-0.5 text-[11px] text-[#1d1714]" />
          <button className="rounded-md bg-[#1d1714] px-2 py-0.5 text-[11px] font-semibold text-white">Set</button>
          <button type="button" onClick={() => setEditing(false)} className="text-[11px] underline">Cancel</button>
        </form>
      ) : fu ? (
        <>
          <span className="truncate" title={fu.by === "auto" ? "Set automatically a day after our reply" : `Set by ${fu.byName ?? "staff"}`}>
            Follow up <b>{t(fu.at, "EEE h:mm a")}</b>
          </span>
          <span className="ml-auto flex shrink-0 gap-2 font-semibold">
            <button onClick={() => setEditing(true)}>Change</button>
            <button onClick={async () => { if (await putLead(c.id, { followUpAt: null })) onSaved(); }}>Clear</button>
          </span>
        </>
      ) : (
        <>
          <span>No follow-up</span>
          <button onClick={() => setEditing(true)} className="ml-auto font-semibold text-accent">Set</button>
        </>
      )}
    </div>
  );
}

const LADDER = ["Sent", "Made", "Paid", "Confirmed"] as const;

function BookingLinkCard({ detail }: { detail: Detail }) {
  const bl = detail.bookingLink;
  const b = bl?.booking ?? null;
  const dropped = b?.step === "dropped";
  const idx = bl ? (bl.sentAt || b ? Math.max(ladderIndex(b?.step ?? null), 0) : -1) : -1;
  const reached = (i: number) => (b && (b.step === "confirmed" || b.step === "done") ? true : i <= idx && !(i === idx && i > 0 && !b));
  const at = [
    bl?.sentAt ? t(bl.sentAt, "MMM d") : "—",
    b ? t(b.madeAt, "MMM d") : "—",
    b && b.paid > 0 ? (b.paid >= b.totalAmount && b.totalAmount > 0 ? "in full" : `${formatPeso(b.paid)}`) : "—",
    b && (b.step === "confirmed" || b.step === "done") ? (b.step === "done" ? "done" : t(b.sessionDate, "MMM d")) : "—",
  ];
  const state = !bl || (!bl.sentAt && !b) ? "Not sent" : dropped ? "Cancelled" : !b ? "Sent" : b.step === "made" ? "Made" : b.step === "deposit" ? "Deposit" : b.step === "paid" ? "Paid" : b.step === "done" ? "Done" : "Confirmed";
  const tone = state === "Not sent" ? "bg-info/15 text-info" : dropped ? "bg-danger/15 text-danger" : state === "Sent" || state === "Made" ? "bg-accent/15 text-accent" : "bg-ok/15 text-ok";
  const filled = Math.max(0, [0, 1, 2, 3].filter(reached).length - 1);
  return (
    <section className="rounded-2xl border border-line bg-panel2 p-3">
      <div className="flex items-center gap-2">
        <span className="lbl">Booking link</span>
        <span className={cn(TAG, "ml-auto", tone)}>{state}</span>
        <InfoTip className="text-muted" text="Opens the booking page with this chat's code. A booking made with it ties back here by itself (verified) and moves the stage to Booked. Made, Paid and Confirmed come from the booking app." />
      </div>
      {bl && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 font-mono text-[11px]">
          <span className="truncate">{bl.url.replace(/^https?:\/\//, "").replace(bl.code, "")}<b className="text-accent">{bl.code}</b></span>
          <button onClick={() => void navigator.clipboard?.writeText(bl.url).then(() => toast.success("Link copied"))} title="Copy link" className="ml-auto text-muted hover:text-ink">
            <Copy className="h-3 w-3" />
          </button>
        </div>
      )}
      {idx >= 0 && (
        <div className="relative mt-3 grid grid-cols-4">
          <span className="absolute left-[12.5%] right-[12.5%] top-[6px] h-0.5 bg-line" />
          <span className={cn("absolute left-[12.5%] top-[6px] h-0.5 transition-[width] duration-700", dropped ? "bg-danger" : "bg-ok")} style={{ width: `${filled * 25}%` }} />
          {LADDER.map((s, i) => {
            const ok = reached(i);
            const now = !ok && i === filled + 1 && !dropped;
            return (
              <div key={s} className="relative flex flex-col items-center gap-1 text-center">
                <i className={cn("h-3.5 w-3.5 rounded-full border-2", ok ? (dropped && i > 0 ? "border-danger bg-danger" : "border-ok bg-ok") : now ? "border-accent bg-panel shadow-[0_0_0_4px_rgb(var(--c-accent)/.15)]" : "border-line bg-panel")} />
                <span className={cn("font-mono text-[9px] uppercase tracking-[0.06em]", ok ? "text-ink" : "text-muted")}>{s}</span>
                <em className="font-mono text-[9.5px] not-italic text-muted">{at[i]}</em>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Fold({ label, aside, count, open: initial = false, children }: { label: string; aside?: string; count?: number; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="rounded-2xl border border-line bg-panel2">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        <span className="lbl">{label}</span>
        {count !== undefined && <span className="rounded-full bg-line px-1.5 py-px font-mono text-[9.5px]">{count}</span>}
        {aside && <span className="truncate text-[11px] text-muted">{aside}</span>}
        <ChevronDown className={cn("ml-auto h-3.5 w-3.5 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="animate-rise-in px-3 pb-3">{children}</div>}
    </section>
  );
}

function AdSource({ detail }: { detail: Detail }) {
  const ad = detail.adChain!;
  const s = ad.stats;
  const cpl = s && s.metaLeads ? s.spend / s.metaLeads : null;
  const conv = s && s.leads ? Math.round((s.booked / s.leads) * 100) : null;
  const roas = s && s.spend ? s.revenue / s.spend : null;
  return (
    <>
      <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2.5">
        {ad.hasImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/media/ad/${ad.adId}`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} className="h-[52px] w-[52px] rounded-[10px] bg-line object-cover" />
        ) : (
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[10px] border border-line bg-panel2 text-muted"><ImageOff className="h-4 w-4" /></span>
        )}
        <div className="min-w-0 text-[11px] leading-snug">
          <b className="block truncate text-[12px]" title={ad.adName ?? undefined}>{ad.adName ?? "Meta ad"}</b>
          <span className="block truncate text-muted">{ad.campaignName ?? "—"}</span>
          <span className="block truncate text-muted">{ad.adsetName ?? "—"}</span>
        </div>
      </div>
      {s && (
        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          {[
            ["CPL", cpl === null ? "–" : formatPeso(Math.round(cpl))],
            ["Conv", conv === null ? "–" : `${conv}%`],
            ["ROAS", roas === null ? "–" : `${roas.toFixed(1)}×`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-[9px] border border-line bg-panel px-2 py-1.5">
              <span className="lbl block text-[9px]">{k}</span>
              <b className="num mt-0.5 block text-[13px]">{v}</b>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

async function postCustomer(id: string, action: string): Promise<boolean> {
  const res = await fetch(`/api/inbox/conversations/${id}/customer-type`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
  if (!res.ok) toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save");
  return res.ok;
}

const CUSTOMER_LABEL = { new: "New", repeat: "Repeat", maybe: "Repeat?" } as const;

/** New / Repeat pill with its menu (auto, mark new, mark repeat). Not known yet = a quiet "Customer ▾". */
function CustomerMenu({ detail, canEdit, onChanged }: { detail: Detail; canEdit: boolean; onChanged: () => void }) {
  const c = detail.conversation;
  const [open, setOpen] = useState(false);
  const past = c.customerPast?.length ?? 0;
  const pill = c.customerType ? <CustomerBadge type={c.customerType} past={past} showNew /> : <span className="pill border border-card-line text-card-muted" title="Not known yet: no email or phone">Customer</span>;
  if (!canEdit) return pill;
  const pick = async (action: string) => {
    setOpen(false);
    if (await postCustomer(c.id, action)) onChanged();
  };
  const auto = c.customerTypeBy === "auto";
  return (
    <span className="relative">
      <button onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-0.5" aria-expanded={open}>
        {pill}
        <ChevronDown className="h-3 w-3 text-card-muted" />
      </button>
      {open && (
        <div className="absolute right-0 top-6 z-20 w-[180px] animate-rise-in rounded-[10px] border border-line bg-panel p-1 text-[11.5px] text-ink shadow-lift">
          <div className="lbl px-2 pb-0.5 pt-1 text-[9px]">Customer</div>
          {([
            ["auto", `Auto${auto && c.customerType ? ` · ${CUSTOMER_LABEL[c.customerType]}` : auto ? " · not known" : ""}`, auto],
            ["new", "Mark as new", !auto && c.customerType === "new"],
            ["repeat", "Mark as repeat", !auto && c.customerType === "repeat"],
          ] as const).map(([a, label, sel]) => (
            <button key={a} onClick={() => void pick(a)} className={cn("flex w-full items-center justify-between rounded-[7px] px-2 py-1 text-left hover:bg-panel2", sel && "bg-panel2 font-bold")}>
              {label}
              {sel && <Check className="h-3 w-3" />}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** Past bookings behind Repeat, or the name match behind Repeat? with Same person / Not them. */
function CustomerPast({ detail, canEdit, onChanged }: { detail: Detail; canEdit: boolean; onChanged: () => void }) {
  const c = detail.conversation;
  const past = c.customerPast ?? [];
  const [busy, setBusy] = useState(false);
  if (!past.length) return null;
  const last = past[past.length - 1];
  if (c.customerType === "maybe") {
    const act = async (a: string) => {
      setBusy(true);
      if (await postCustomer(c.id, a)) onChanged();
      setBusy(false);
    };
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-[10px] border border-dashed border-[#1d7a4c] px-2.5 py-2 text-[11px]">
        <span>
          <b>{last.name}</b> booked {t(last.at, "MMM d, yyyy")} <InfoTip text="Same name as a past booking. Same person links that booking's email and phone to this chat." />
        </span>
        {canEdit && (
          <span className="ml-auto flex gap-1.5">
            <button disabled={busy} onClick={() => void act("confirm")} className="rounded-[8px] bg-[#1d7a4c] px-2 py-[3px] font-semibold text-white disabled:opacity-50">Same person</button>
            <button disabled={busy} onClick={() => void act("dismiss")} className="rounded-[8px] border border-card-line px-2 py-[3px] font-semibold disabled:opacity-50">Not them</button>
          </span>
        )}
      </div>
    );
  }
  if (c.customerType !== "repeat") return null;
  const paid = past.reduce((n, b) => n + b.paid, 0);
  return (
    <div className="mt-2.5 rounded-[10px] border border-card-line px-2.5 py-2">
      <span className="lbl !text-card-muted">Past bookings <InfoTip text="Bookings by this customer before this inquiry. Paid is from the booking app." /></span>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px]">
        <dt className="text-card-muted">Bookings</dt><dd className="num text-right font-semibold">{past.length}</dd>
        <dt className="text-card-muted">Last</dt><dd className="num truncate text-right font-semibold">{t(last.at, "MMM d, yyyy")}{last.pkg ? ` · ${last.pkg}` : ""}</dd>
        <dt className="text-card-muted">Lifetime paid</dt><dd className="num text-right font-semibold">{formatPeso(paid)}</dd>
      </dl>
    </div>
  );
}

/** Booked (label or staff) with no booking tied: counts as booked, no revenue, until linked. */
function BookedNotLinked({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { data: session } = useSession();
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState(false);
  const perms = session?.user.permissions ?? [];
  if (detail.conversation.leadStage !== "booked" || detail.attribution.attributions.length > 0 || !perms.includes("inbox.reply")) return null;
  const id = detail.conversation.id;
  async function send(url: string, body: unknown, ok: string) {
    setBusy(true);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast.error(json.error ?? "Couldn't update");
    toast.success(ok);
    setFinding(false);
    window.dispatchEvent(new Event("matches-changed"));
    onChanged();
  }
  return (
    <div className="mt-2.5 animate-rise-in rounded-[10px] border border-dashed border-accent p-2.5 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <b>No booking linked</b>
        <InfoTip text="Marked booked (Page label or stage) but not tied to a booking yet. Counts as booked, with no revenue, until linked." />
        <span className="ml-auto flex gap-1.5">
          {perms.includes("inbox.view_all") && (
            <button disabled={busy} onClick={() => setFinding((v) => !v)} className="rounded-lg bg-ok px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
              Link booking
            </button>
          )}
          <button disabled={busy} onClick={() => void send(`/api/matches/booked-chat/${id}`, { action: "not_booked" }, "Marked not booked")} className="rounded-lg border border-card-line px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50">
            Not booked
          </button>
        </span>
      </div>
      {finding && (
        <div className="mt-2">
          <Finder<BookingHit>
            kind="bookings"
            placeholder="Search bookings: name, ref, phone…"
            render={(h) => (
              <span className="min-w-0">
                <b>{h.clientName}</b> · {h.referenceCode}
                <span className="block font-mono text-[10px] text-card-muted">
                  {h.packageName} · session {t(h.sessionDate, "MMM d")}
                  {h.tied ? " · linked to another chat" : ""}
                </span>
              </span>
            )}
            onPick={(h) => {
              if (h.tied && !window.confirm("That booking is linked to another chat. Move it to this one?")) return;
              void send("/api/matches/link", { conversationId: id, bookingId: h.id }, "Booking linked");
            }}
          />
        </div>
      )}
    </div>
  );
}

export function LeadPanel({ detail, onChanged, onDeleted }: { detail: Detail; onChanged: () => void; onDeleted: () => void }) {
  const { data: session } = useSession();
  const canReply = session?.user.permissions.includes("inbox.reply") ?? false;
  const c = detail.conversation;
  const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
  const booked = c.leadStage === "booked";
  const intents = new Set(detail.lead.intents);
  const [stageOpen, setStageOpen] = useState(false);
  const ad = detail.adChain;
  const initials = name.replace(/^@/, "").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const fields = LEAD_FIELD_KEYS.filter((k) => !(booked && (k === "budget" || k === "visit")));

  const adFold = ad ? (
    <Fold label="Ad source" aside={`${ad.platform === "instagram" ? "IG" : "FB"} · ${ad.adName ?? ad.campaignName ?? "Meta ad"}`} open={!booked}>
      <AdSource detail={detail} />
    </Fold>
  ) : null;

  return (
    <div className="space-y-2.5 p-3">
      <ReplyClock detail={detail} />

      <section className="ticket p-3">
        <div className="flex items-center gap-1.5">
          <span className="lbl !text-card-muted">Lead</span>
          <span className="ml-auto" />
          <PriorityBadge priority={c.leadPriority} />
          <CustomerMenu detail={detail} canEdit={canReply} onChanged={onChanged} />
          {booked && <span className="pill animate-drop-in bg-[#d9f2e4] text-[#1d7a4c]">Booked ✓</span>}
        </div>
        <div className="mt-2 flex items-center gap-2.5">
          {c.contact.photoPath || c.contact.profilePicUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/media/contact/${c.contact.id}`} alt="" className="h-[34px] w-[34px] shrink-0 rounded-full bg-chip object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
          ) : (
            <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-chip font-mono text-[11px] font-semibold text-card-muted">{initials}</span>
          )}
          <div className="min-w-0">
            <h3 className="truncate text-lg font-extrabold leading-tight tracking-tight">{name}</h3>
            <div className="truncate font-mono text-[9.5px] uppercase tracking-[0.05em] text-card-muted">
              {c.platform === "instagram" ? "Instagram" : "Messenger"} · {ad ? "from ad" : "direct"} · since {t(c.createdAt, "MMM d")}
            </div>
          </div>
        </div>

        <CustomerPast detail={detail} canEdit={canReply} onChanged={onChanged} />

        <BookedNotLinked detail={detail} onChanged={onChanged} />

        <TagRow detail={detail} onChanged={onChanged} />

        <StageSteps stage={c.leadStage} maxRank={c.leadMaxRank} />
        {(c.leadStage === "quiet" || c.leadStage === "lost") && <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#b4232a]">{c.leadStage === "lost" ? "Marked lost" : "Went quiet"}</p>}

        {!booked && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {INTENTS.map((i) => (
              <span key={i} className={cn("rounded-full px-2 py-[2px] text-[10.5px]", intents.has(i) ? "bg-[#e3f4fa] font-semibold text-[#0e7194]" : "border border-card-line text-card-muted")}>
                {intents.has(i) && <Check className="mr-0.5 inline h-2.5 w-2.5" />}
                {INTENT_LABEL[i]}
              </span>
            ))}
          </div>
        )}

        <div className="mt-2.5 border-t border-card-line">
          {fields.map((k) => (k === "visit" ? <VisitRow key={k} detail={detail} onSaved={onChanged} /> : <FieldRow key={k} k={k} detail={detail} onSaved={onChanged} />))}
        </div>
        <div className="mt-2 flex gap-3 font-mono text-[10px] tracking-[0.03em] text-card-muted">
          <span>Last msg <b className="font-semibold text-card-ink">{c.lastCustomerMessageAt ? t(c.lastCustomerMessageAt, "MMM d, h:mm a") : "—"}</b></span>
          <span>First contact <b className="font-semibold text-card-ink">{t(c.createdAt, "MMM d")}</b></span>
        </div>

        <FollowUpControl detail={detail} onSaved={onChanged} />

        {canReply && (
          <div className="mt-2.5 flex gap-1.5">
            {!booked && (
              <button onClick={() => tell("inbox:insert-link")} className="inline-flex flex-1 items-center justify-center gap-1 rounded-full bg-info px-2 py-1.5 text-[11px] font-semibold text-info-ink transition hover:-translate-y-px">
                <Link2 className="h-3 w-3" /> {detail.bookingLink?.sentAt ? "Resend link" : "Send link"}
              </button>
            )}
            <button onClick={() => tell("inbox:note")} className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-card-line px-2 py-1.5 text-[11px] font-semibold transition hover:border-info">
              <StickyNote className="h-3 w-3" /> Note
            </button>
            <button onClick={() => setStageOpen((v) => !v)} className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-card-line px-2 py-1.5 text-[11px] font-semibold transition hover:border-info">
              <XCircle className="h-3 w-3" /> Stage
            </button>
          </div>
        )}
        {stageOpen && <div className="mt-2.5 animate-rise-in rounded-[10px] border border-card-line p-2.5"><StageEditor detail={detail} onChanged={onChanged} /></div>}
      </section>

      <BookingLinkCard detail={detail} />
      {!booked && adFold}
      <BookingHistory detail={detail} onChanged={onChanged} />
      {booked && adFold}
      <ContactSidebar detail={detail} onChanged={onChanged} onDeleted={onDeleted} />
    </div>
  );
}
