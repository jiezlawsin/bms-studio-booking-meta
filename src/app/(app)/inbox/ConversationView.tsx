"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { ArrowLeft, ChevronDown, FileText, Link2, Megaphone, PanelRight, RotateCw, StickyNote, Zap } from "lucide-react";
import { cn, fullTime, windowLeft } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { Detail, Message, Note } from "./types";
import type { Status } from "./types";
import { Avatar, PlatformBadge, SlaChip, STATUS_STYLE, StageChip, TagChip, useNow } from "./bits";
import { fillQuickReply, matchQuickReplies, slashQuery, type QuickReplyLike } from "@/lib/inbox/quick-replies";
import { fillBookingLink, hasBookingLinkPlaceholder } from "@/lib/attribution/booking-link";
import { inquiryStarts } from "@/lib/inbox/booking-progress";
import { isLeadStage, STAGE_LABEL } from "@/lib/leads/stages";

const TZ = "Asia/Manila";
const SENDER_LABEL: Record<Message["sender"], string> = { customer: "", staff: "", business_suite: "Business Suite", automated: "Automated reply" };
/** Messages from the same side within this many minutes share one bubble group. */
const GROUP_MINUTES = 5;

// Meta's attachment links expire; show a note instead of a broken image.
function ImageAttachment({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="text-xs italic opacity-70">Photo no longer available from Meta</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="Customer photo" className="max-h-64 rounded-lg" onError={() => setBroken(true)} />;
}

function AttachmentView({ a }: { a: Message["attachments"][number] }) {
  const url = a.metaUrl;
  if (a.type === "image" && url) return <ImageAttachment url={url} />;
  if (a.type === "video" && url) return <video src={url} controls className="max-h-64 rounded-lg" />;
  if (a.type === "audio" && url) return <audio src={url} controls />;
  const label = { file: "File", sticker: "Sticker", story_mention: "Story mention", share: "Shared post", ig_reel: "Reel", reel: "Reel" }[a.type] ?? a.type;
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline"><FileText className="h-4 w-4" /> {label}</a>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs italic"><FileText className="h-4 w-4" /> {label}</span>
  );
}

type Ev = Detail["conversation"]["events"][number];
type Item =
  | { kind: "message"; at: string; m: Message }
  | { kind: "note"; at: string; n: Note }
  | { kind: "event"; at: string; e: Ev };

/** Events worth showing inline in the thread (the rest stay in the panel's activity list). */
function inlineEvent(e: Ev): { text: React.ReactNode; tone: "plain" | "info" | "ok" } | null {
  const after = (e.after ?? {}) as Record<string, unknown>;
  if (e.type === "stage_changed" && isLeadStage(after.stage) && !(after.by === "auto" && (e.before as Record<string, unknown> | null)?.stage === after.stage)) {
    if (after.stage === "link_sent") return { text: <>Booking link sent · stage <b className="font-semibold text-ink">Link sent</b></>, tone: "info" };
    return { text: <>Stage → <b className="font-semibold text-ink">{STAGE_LABEL[after.stage]}</b>{after.by === "staff" ? ` · ${e.actorName ?? "staff"}` : " · auto"}</>, tone: "plain" };
  }
  if (e.type === "attributed") {
    const ref = typeof after.bookingRef === "string" ? after.bookingRef : "";
    const how = after.method === "booking_link" ? "via booking link" : after.method === "meta_referral" ? "from the ad" : after.via === "match_finder" ? "match finder" : "by staff";
    return { text: <>✓ Booking <b className="font-semibold">{ref}</b> tied to this chat · {how}</>, tone: "ok" };
  }
  if (e.type === "reopened") return { text: "Reopened by a new customer message", tone: "plain" };
  return null;
}

const newClientId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

const sideOf = (m: Message) => (m.direction === "outbound" ? `out:${m.sender}:${m.sentByUserId ?? ""}` : "in");

export function ConversationView({ detail, onBack, onChanged, onTogglePanel }: { detail: Detail | null; onBack: () => void; onChanged: () => void; onTogglePanel: () => void }) {
  const { data: session } = useSession();
  const perms = session?.user.permissions ?? [];
  const me = session?.user.id;
  const canReply = perms.includes("inbox.reply");
  const canAssign = perms.includes("inbox.assign");
  const now = useNow();

  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newClientId());
  const box = useRef<HTMLTextAreaElement>(null);
  const [quickReplies, setQuickReplies] = useState<QuickReplyLike[]>([]);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [openPast, setOpenPast] = useState<Set<number>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/inbox/quick-replies")
      .then((r) => (r.ok ? r.json() : { quickReplies: [] }))
      .then((d: { quickReplies?: QuickReplyLike[] }) => setQuickReplies(d.quickReplies ?? []))
      .catch(() => {});
  }, []);
  const count = (detail?.conversation.messages.length ?? 0) + (detail?.conversation.notes.length ?? 0);
  // Braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [count, detail?.conversation.id]);
  useEffect(() => {
    setDraft("");
    setMode("reply");
    setOpenPast(new Set());
  }, [detail?.conversation.id]);

  const c = detail?.conversation;

  // Thread items in time order, then split into inquiries (a customer writing after a long gap).
  const { segments, starts } = useMemo(() => {
    if (!c) return { segments: [] as Item[][], starts: [] as number[] };
    const items: Item[] = [
      ...c.messages.map((m) => ({ kind: "message" as const, at: m.sentAt, m })),
      ...c.notes.map((n) => ({ kind: "note" as const, at: n.createdAt, n })),
      ...c.events.filter((e) => inlineEvent(e)).map((e) => ({ kind: "event" as const, at: e.createdAt, e })),
    ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const st = inquiryStarts(items.map((it) => ({ at: it.at, fromCustomer: it.kind === "message" && it.m.direction === "inbound" })));
    const segs: Item[][] = [];
    let from = 0;
    for (const s of st) {
      segs.push(items.slice(from, s));
      from = s;
    }
    segs.push(items.slice(from));
    return { segments: segs, starts: st };
  }, [c]);

  // Panel → thread: jump to the message a lead field came from; insert the booking link; note mode.
  useEffect(() => {
    const focus = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const seg = segments.findIndex((s) => s.some((it) => it.kind === "message" && it.m.id === id));
      if (seg >= 0 && seg < segments.length - 1) setOpenPast((p) => new Set(p).add(seg));
      requestAnimationFrame(() => {
        document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
        setFlash(id);
        setTimeout(() => setFlash(null), 1600);
      });
    };
    const link = () => void insertBookingLink();
    const note = () => {
      setMode("note");
      box.current?.focus();
    };
    window.addEventListener("inbox:focus-message", focus);
    window.addEventListener("inbox:insert-link", link);
    window.addEventListener("inbox:note", note);
    return () => {
      window.removeEventListener("inbox:focus-message", focus);
      window.removeEventListener("inbox:insert-link", link);
      window.removeEventListener("inbox:note", note);
    };
  });

  if (!detail || !c) return <div className="m-auto lbl">Loading…</div>;
  const { staffNames } = detail;
  const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
  const first = name.split(" ")[0];
  const left = windowLeft(detail.replyModeEndsAt);
  const replyClosed = detail.replyMode === "closed";
  const query = mode === "reply" && dismissed !== draft ? slashQuery(draft) : null;
  const suggestions = query === null ? [] : matchQuickReplies(query, quickReplies);
  const picked = suggestions[Math.min(pick, suggestions.length - 1)];
  const lf = detail.lead.fields;
  const leadBits = [lf.package?.value, lf.date?.value, lf.people?.value ? `${lf.people.value} pax` : null, lf.requests?.value].filter((v): v is string => !!v && !!v.trim());
  const ad = detail.adChain;

  /** This chat's booking link (code made on first use). Bookings made through it tie to this chat. */
  async function getBookingLink(): Promise<string | null> {
    const r = await call(`/api/inbox/conversations/${c!.id}/booking-link`, "POST");
    if (!r.ok) {
      toast.error(String(r.data.error ?? "Couldn't make the booking link"));
      return null;
    }
    return String(r.data.url);
  }

  async function insertQuickReply(r: QuickReplyLike) {
    let body = fillQuickReply(r.body, c!.contact.name ?? c!.contact.username);
    if (hasBookingLinkPlaceholder(body)) body = fillBookingLink(body, (await getBookingLink()) ?? "");
    setDraft(body);
    setPick(0);
    requestAnimationFrame(() => box.current?.focus());
  }

  async function insertBookingLink() {
    if (replyClosed) return void toast.error("The reply window is closed");
    setMode("reply");
    const url = await getBookingLink();
    if (!url) return;
    const el = box.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const before = draft.slice(0, start);
    const pad = before && !/\s$/.test(before) ? " " : "";
    const next = before + pad + url + draft.slice(end);
    setDraft(next);
    const caret = (before + pad + url).length;
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(caret, caret);
    });
  }

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      if (mode === "note") {
        const r = await call(`/api/inbox/conversations/${c!.id}/notes`, "POST", { body: text });
        if (!r.ok) return void toast.error(String(r.data.error ?? "Couldn't save the note"));
      } else {
        const r = await call(`/api/inbox/conversations/${c!.id}/messages`, "POST", { text, clientId: clientId.current });
        if (!r.ok) return void toast.error(String(r.data.error ?? "Couldn't send"));
        if (r.data.status === "failed") toast.error(`Not sent: ${String(r.data.error ?? "Meta rejected the message")}`);
        else if (r.data.status === "queued") toast.warning("Meta didn't answer. The message will retry automatically.");
        clientId.current = newClientId();
      }
      setDraft("");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function patch(body: { status?: Status; assignedUserId?: string | null }) {
    const r = await call(`/api/inbox/conversations/${c!.id}`, "PATCH", body);
    if (!r.ok) return void toast.error(String(r.data.error ?? "Couldn't update"));
    onChanged();
  }

  async function retry(id: string) {
    const r = await call(`/api/inbox/messages/${id}/retry`, "POST");
    if (!r.ok || r.data.status === "failed") toast.error(String(r.data.error ?? "Still failing"));
    onChanged();
  }

  /** Renders one inquiry's items: day separators, grouped bubbles, notes and inline events. */
  function renderItems(items: Item[]) {
    const out: React.ReactNode[] = [];
    let lastDay = "";
    let i = 0;
    while (i < items.length) {
      const it = items[i];
      const day = formatInTimeZone(new Date(it.at), TZ, "EEE, MMM d");
      if (day !== lastDay) {
        lastDay = day;
        const today = formatInTimeZone(now, TZ, "EEE, MMM d");
        const yesterday = formatInTimeZone(new Date(now.getTime() - 86_400_000), TZ, "EEE, MMM d");
        out.push(
          <div key={`d-${it.at}-${i}`} className="my-4 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="lbl">{day === today ? "Today" : day === yesterday ? "Yesterday" : day}</span>
            <span className="h-px flex-1 bg-line" />
          </div>
        );
      }
      if (it.kind === "event") {
        const ev = inlineEvent(it.e)!;
        out.push(
          <div key={`e-${it.e.id}`} className="my-2 flex justify-center">
            <span
              className={cn(
                "inline-flex items-center gap-2 rounded-full border border-dashed px-3 py-1 text-xs",
                ev.tone === "ok" ? "border-ok text-ok" : ev.tone === "info" ? "border-info text-info" : "border-line text-muted"
              )}
              title={fullTime(it.e.createdAt)}
            >
              {ev.text}
            </span>
          </div>
        );
        i++;
        continue;
      }
      if (it.kind === "note") {
        const n = it.n;
        out.push(
          <div key={`n-${n.id}`} className="mx-auto my-2 max-w-[85%] rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-sm">
            <div className="mb-0.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em] text-accent">
              <StickyNote className="h-3 w-3" /> Internal note · {n.authorName ?? "Staff"} · {formatInTimeZone(new Date(n.createdAt), TZ, "h:mm a")}
            </div>
            <p className="whitespace-pre-wrap break-words">{n.body}</p>
          </div>
        );
        i++;
        continue;
      }
      // A run of messages from the same side, close together, in the same day.
      const group: Message[] = [it.m];
      let j = i + 1;
      while (j < items.length) {
        const nx = items[j];
        if (nx.kind !== "message" || sideOf(nx.m) !== sideOf(it.m)) break;
        if (formatInTimeZone(new Date(nx.at), TZ, "EEE, MMM d") !== day) break;
        if (new Date(nx.at).getTime() - new Date(group[group.length - 1].sentAt).getTime() > GROUP_MINUTES * 60_000) break;
        if (nx.m.metadata?.referral) break;
        group.push(nx.m);
        j++;
      }
      i = j;
      const out0 = group[0].direction === "outbound";
      const lastM = group[group.length - 1];
      const who = out0 ? (lastM.sender === "staff" ? (lastM.sentByUserId ? staffNames[lastM.sentByUserId] ?? "Staff" : "Staff") : SENDER_LABEL[lastM.sender]) : "";
      const ref = group[0].metadata?.referral;
      if (ref) {
        out.push(
          <div key={`r-${group[0].id}`} className="my-2 flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-info px-3 py-1 text-xs text-info">
              <Megaphone className="h-3 w-3" />
              {ref.source === "ADS" ? <>Came from ad <b className="font-semibold">{ref.adTitle ?? (ad?.adId === ref.adId ? ad?.adName : null) ?? "Meta ad"}</b></> : <>Came from {ref.source?.toLowerCase() ?? "a link"}{ref.ref ? ` (${ref.ref})` : ""}</>}
            </span>
          </div>
        );
      }
      const status = out0 ? lastM.deliveryStatus : null;
      out.push(
        <div key={`g-${group[0].id}`} className={cn("mt-3 flex animate-rise-in items-end gap-2.5", out0 && "flex-row-reverse")}>
          {!out0 && <Avatar name={name} contactId={c!.contact.id} hasPhoto={!!(c!.contact.photoPath || c!.contact.profilePicUrl)} size={28} />}
          <div className={cn("flex max-w-[min(78%,540px)] flex-col gap-[3px]", out0 && "items-end")}>
            {group.map((m, k) => {
              const firstB = k === 0;
              const lastB = k === group.length - 1;
              return (
                <div
                  key={m.id}
                  id={`m-${m.id}`}
                  title={fullTime(m.sentAt)}
                  className={cn(
                    "space-y-1 px-3.5 py-2 text-[14px] leading-snug transition-shadow",
                    out0 ? "bg-accent text-accent-ink" : "border border-line bg-panel",
                    "rounded-2xl",
                    out0 ? cn(!firstB && "rounded-tr-md", !lastB && "rounded-br-md") : cn(!firstB && "rounded-tl-md", !lastB && "rounded-bl-md"),
                    m.sender === "automated" && "opacity-70",
                    m.deliveryStatus === "failed" && "ring-2 ring-danger",
                    flash === m.id && "animate-flash ring-2 ring-info"
                  )}
                >
                  {m.metadata?.deleted ? <em className="text-xs">Message deleted</em> : null}
                  {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                  {m.attachments.map((a) => <AttachmentView key={a.id} a={a} />)}
                  {!m.text && m.attachments.length === 0 && m.metadata?.unsupported && <em className="text-xs">Message type not supported by Meta&apos;s API</em>}
                  {m.deliveryStatus === "failed" && (
                    <div className="flex items-center justify-end gap-2 text-[10px]">
                      <span>Not sent: {m.errorMessage ?? "error"}</span>
                      {canReply && m.sender === "staff" && (
                        <button onClick={() => retry(m.id)} className="inline-flex items-center gap-1 underline"><RotateCw className="h-3 w-3" /> Retry</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="flex items-center gap-1.5 px-1 font-mono text-[10px] tracking-[0.04em] text-muted">
              <span>{formatInTimeZone(new Date(lastM.sentAt), TZ, "h:mm a")}</span>
              {out0 && who && <span>· {who}</span>}
              {!out0 && <span>· {c!.platform === "instagram" ? "IG" : "FB"}</span>}
              {status === "queued" && <span>· Sending…</span>}
              {status === "sent" && <span>· Sent</span>}
              {status === "delivered" && <span className="text-info">· Delivered</span>}
              {status === "read" && <span className="text-info">· Seen</span>}
            </div>
          </div>
        </div>
      );
    }
    return out;
  }

  /** A past inquiry's dates, size and the booking made during it (before the next inquiry began). */
  function pastSummary(items: Item[], until: string | undefined) {
    const msgs = items.filter((x): x is Extract<Item, { kind: "message" }> => x.kind === "message");
    const from = msgs[0]?.at ?? items[0]?.at;
    const to = msgs[msgs.length - 1]?.at ?? from;
    const t0 = from ? new Date(from).getTime() : 0;
    const t1 = until ? new Date(until).getTime() : Infinity;
    const made = (detail?.bookings ?? []).find((b) => {
      const t = new Date(b.createdAt).getTime();
      return t >= t0 && t < t1 && !["rejected", "cancelled", "expired"].includes(b.status);
    });
    const tied = items.find((x) => x.kind === "event" && x.e.type === "attributed");
    const bookedRef = made?.referenceCode ?? (tied && tied.kind === "event" ? String((tied.e.after as Record<string, unknown> | null)?.bookingRef ?? "") : "");
    return { from, to, n: msgs.length, bookedRef };
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 md:px-5">
        <button onClick={onBack} className="md:hidden" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <Avatar name={name} contactId={c.contact.id} hasPhoto={!!(c.contact.photoPath || c.contact.profilePicUrl)} size={40} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-extrabold tracking-tight">{name}</h2>
            <PlatformBadge platform={c.platform} />
          </div>
          <div className="lbl mt-1 truncate">
            {c.platform === "instagram" ? "Instagram" : "Messenger"} · {c.assignedUserId ? `Assigned to ${staffNames[c.assignedUserId] ?? "Unknown user"}` : "Unassigned"}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SlaChip dueAt={c.slaDueAt} warnAt={c.slaWarnAt} now={now} />
          {canAssign ? (
            <select value={c.assignedUserId ?? ""} onChange={(e) => patch({ assignedUserId: e.target.value || null })} className="btn appearance-none px-3 text-center [text-align-last:center]" aria-label="Assign to">
              <option value="">Unassigned</option>
              {detail.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : canReply && c.assignedUserId !== me ? (
            <button onClick={() => patch({ assignedUserId: me })} className="btn">Assign to me</button>
          ) : null}
          {canReply ? (
            <select value={c.status} onChange={(e) => patch({ status: e.target.value as Status })} className={cn("btn appearance-none border-transparent px-3 text-center [text-align-last:center]", STATUS_STYLE[c.status])} aria-label="Status">
              <option value="open">Open</option>
              <option value="pending">Pending</option>
              <option value="resolved">Resolved</option>
            </select>
          ) : (
            <span className={cn("pill", STATUS_STYLE[c.status])}>{c.status}</span>
          )}
          <button onClick={onTogglePanel} className="btn min-[1360px]:hidden" title="Lead details"><PanelRight className="h-3.5 w-3.5" /> Lead</button>
        </div>
      </header>

      {/* Lead context, always visible above the thread */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-line bg-panel px-4 py-2 text-[11px] md:px-5">
        <StageChip stage={c.leadStage} byStaff={c.leadStageBy === "staff"} className={c.leadStage === "booked" || c.leadStage === "lost" ? undefined : "border-line text-ink"} />
        {leadBits.length ? leadBits.map((b, i) => <span key={i} className={cn(i === 0 && "font-bold")}>{b}</span>) : <span className="text-muted">No lead details yet</span>}
        {ad && <span className="text-muted">{ad.platform === "instagram" ? "IG" : "FB"} ad · {ad.campaignName ?? ad.adName ?? "Meta ad"}</span>}
        {detail.bookings.length > 0 && <span className="text-muted">{detail.bookings.length} booking{detail.bookings.length === 1 ? "" : "s"} on file</span>}
        {c.tags.slice(0, 3).map((t) => <TagChip key={t.id} name={t.name} color={t.color} />)}
        <button onClick={onTogglePanel} className="lbl ml-auto rounded-full border border-line px-2.5 py-1 hover:text-ink min-[1360px]:hidden">Edit lead</button>
      </div>

      <div ref={scroller} className="flex-1 overflow-y-auto px-4 pb-5 pt-1 md:px-6">
        <div className="mx-auto flex max-w-[760px] flex-col">
          {segments.map((items, si) => {
            const current = si === segments.length - 1;
            if (current) {
              return (
                <Fragment key={si}>
                  {starts.length > 0 && (
                    <div className="mb-1 mt-6 flex items-center gap-3">
                      <span className="h-px flex-1 bg-accent/50" />
                      <span className="lbl text-accent">Current inquiry</span>
                      <span className="h-px flex-1 bg-accent/50" />
                    </div>
                  )}
                  {renderItems(items)}
                </Fragment>
              );
            }
            const s = pastSummary(items, segments[si + 1]?.[0]?.at);
            const open = openPast.has(si);
            return (
              <div key={si} className="mt-4 rounded-2xl border border-line bg-panel/60">
                <button onClick={() => setOpenPast((p) => { const n = new Set(p); if (n.has(si)) n.delete(si); else n.add(si); return n; })} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <span className="lbl">Previous inquiry</span>
                  <span className="text-sm">
                    {formatInTimeZone(new Date(s.from), TZ, "MMM d")}
                    {s.to && formatInTimeZone(new Date(s.to), TZ, "MMM d") !== formatInTimeZone(new Date(s.from), TZ, "MMM d") ? ` – ${formatInTimeZone(new Date(s.to), TZ, "MMM d")}` : ""} · {s.n} message{s.n === 1 ? "" : "s"}
                  </span>
                  {s.bookedRef ? <span className="pill bg-[#d9f2e4] text-[#1d7a4c]">Booked {s.bookedRef}</span> : <span className="pill bg-chip text-card-muted">No booking</span>}
                  <ChevronDown className={cn("ml-auto h-4 w-4 text-muted transition-transform", open && "rotate-180")} />
                </button>
                {open && <div className="animate-rise-in px-3 pb-4 opacity-80">{renderItems(items)}</div>}
              </div>
            );
          })}
          <div ref={bottom} />
        </div>
      </div>

      <footer className="border-t border-line bg-panel px-4 pb-3.5 pt-2.5 md:px-6">
        <div className="mx-auto max-w-[760px]">
          {canReply ? (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {(["reply", "note"] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setMode(k)}
                    className={cn("rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition", mode === k ? (k === "note" ? "bg-accent/20 text-accent" : "bg-ink text-bg") : "text-muted hover:text-ink")}
                  >
                    {k === "reply" ? "Reply" : "Internal note"}
                  </button>
                ))}
                {mode === "reply" && !replyClosed && (
                  <>
                    <button onClick={() => { setDraft("/"); setDismissed(null); box.current?.focus(); }} title="Quick replies (type /)" className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs transition hover:border-info hover:bg-info/10">
                      <Zap className="h-3 w-3" /> Quick replies
                    </button>
                    <button onClick={() => void insertBookingLink()} title="Insert this chat's booking link. A booking made through it is tied to this chat automatically." className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs transition hover:border-info hover:bg-info/10">
                      <Link2 className="h-3 w-3" /> Booking link
                    </button>
                  </>
                )}
                <span className={cn("lbl ml-auto", replyClosed ? "text-danger" : detail.replyMode === "human_agent" ? "text-accent" : "")}>
                  {replyClosed ? "Reply window closed (7 days)" : detail.replyMode === "human_agent" ? `Human agent reply · ${left}` : `Reply window ${left}`}
                </span>
              </div>
              <div className="relative">
                {query !== null && (
                  <div className="absolute bottom-full left-0 z-10 mb-1.5 w-full max-w-md overflow-hidden rounded-xl border border-line bg-panel text-sm shadow-lift">
                    {suggestions.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-muted">{quickReplies.length === 0 ? "No quick replies yet. Add them in Settings." : `No quick reply matches /${query}`}</p>
                    ) : (
                      suggestions.map((r) => (
                        <button
                          key={r.id}
                          onMouseDown={(e) => { e.preventDefault(); void insertQuickReply(r); }}
                          className={cn("block w-full px-3 py-1.5 text-left", r === picked ? "bg-panel2" : "hover:bg-panel2/60")}
                        >
                          <span className="font-semibold">/{r.shortcut}</span> <span className="text-muted">· {r.title}</span>
                          <span className="block truncate text-xs text-muted">{r.body}</span>
                        </button>
                      ))
                    )}
                    <p className="lbl border-t border-line px-3 py-1.5">↑↓ choose · Enter or Tab insert · Esc close</p>
                  </div>
                )}
                <div className={cn("flex items-end gap-2 rounded-2xl border p-2 pl-3.5 transition-colors", mode === "note" ? "border-accent/50 bg-accent/10" : "border-line bg-panel2 focus-within:border-accent")}>
                  <textarea
                    ref={box}
                    value={draft}
                    onChange={(e) => { setDraft(e.target.value); setPick(0); }}
                    onKeyDown={(e) => {
                      if (query !== null) {
                        if (e.key === "Escape") { e.preventDefault(); return setDismissed(draft); }
                        if (suggestions.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                          e.preventDefault();
                          return setPick((p) => (p + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
                        }
                        if (picked && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing))) {
                          e.preventDefault();
                          return void insertQuickReply(picked);
                        }
                      }
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void submit();
                      }
                    }}
                    disabled={busy || (mode === "reply" && replyClosed)}
                    rows={2}
                    maxLength={mode === "reply" ? 2000 : 4000}
                    placeholder={mode === "note" ? "Note for the team (the customer never sees this)" : replyClosed ? "Wait for the customer to message again" : `Reply to ${first}… Enter sends, Shift+Enter new line, / quick replies`}
                    className="min-h-[44px] flex-1 resize-none bg-transparent py-1.5 text-[14px] outline-none placeholder:text-muted disabled:opacity-60"
                  />
                  <button
                    onClick={() => void submit()}
                    disabled={busy || !draft.trim() || (mode === "reply" && replyClosed)}
                    className="rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-ink transition hover:-translate-y-px disabled:opacity-50"
                  >
                    {busy ? "…" : mode === "note" ? "Add note" : "Send"}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="lbl py-1">You can view this conversation. Replying needs the inbox.reply permission.</p>
          )}
        </div>
      </footer>
    </>
  );
}
