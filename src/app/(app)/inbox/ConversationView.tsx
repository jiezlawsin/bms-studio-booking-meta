"use client";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { ArrowLeft, FileText, Link2, Megaphone, RotateCw, StickyNote, Zap } from "lucide-react";
import { cn, fullTime, windowLeft } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { Detail, Message, Note, Status } from "./types";
import { Avatar, PlatformBadge, SlaChip, STATUS_STYLE, TagChip, useNow } from "./bits";
import { fillQuickReply, matchQuickReplies, slashQuery, type QuickReplyLike } from "@/lib/inbox/quick-replies";
import { fillBookingLink, hasBookingLinkPlaceholder } from "@/lib/attribution/booking-link";

const SENDER_LABEL: Record<Message["sender"], string> = {
  customer: "",
  staff: "",
  business_suite: "Business Suite",
  automated: "Automated reply",
};

// Meta's attachment links expire; show a note instead of a broken image. State, not DOM edits,
// so React keeps control of the tree.
function ImageAttachment({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="text-xs italic">Photo no longer available from Meta</span>;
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
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
      <FileText className="h-4 w-4" /> {label}
    </a>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs italic"><FileText className="h-4 w-4" /> {label}</span>
  );
}

type TimelineItem = { kind: "message"; at: string; m: Message } | { kind: "note"; at: string; n: Note };

const newClientId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

export function ConversationView({ detail, onBack, onChanged }: { detail: Detail | null; onBack: () => void; onChanged: () => void }) {
  const { data: session } = useSession();
  const perms = session?.user.permissions ?? [];
  const me = session?.user.id;
  const canReply = perms.includes("inbox.reply");
  const now = useNow();
  const canAssign = perms.includes("inbox.assign");

  const bottom = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newClientId());
  const box = useRef<HTMLTextAreaElement>(null);
  const [quickReplies, setQuickReplies] = useState<QuickReplyLike[]>([]);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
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
  }, [detail?.conversation.id]);

  if (!detail) return <div className="m-auto text-sm text-stone-500">Loading…</div>;
  const { conversation: c, staffNames } = detail;
  const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
  const left = windowLeft(detail.replyModeEndsAt);
  const replyClosed = detail.replyMode === "closed";
  let lastDay = "";
  const query = mode === "reply" && dismissed !== draft ? slashQuery(draft) : null;
  const suggestions = query === null ? [] : matchQuickReplies(query, quickReplies);
  const picked = suggestions[Math.min(pick, suggestions.length - 1)];

  /** This chat's booking link (code made on first use). Bookings made through it tie to this chat. */
  async function getBookingLink(): Promise<string | null> {
    const r = await call(`/api/inbox/conversations/${c.id}/booking-link`, "POST");
    if (!r.ok) {
      toast.error(String(r.data.error ?? "Couldn't make the booking link"));
      return null;
    }
    return String(r.data.url);
  }

  async function insertQuickReply(r: QuickReplyLike) {
    let body = fillQuickReply(r.body, c.contact.name ?? c.contact.username);
    if (hasBookingLinkPlaceholder(body)) body = fillBookingLink(body, (await getBookingLink()) ?? "");
    setDraft(body);
    setPick(0);
    requestAnimationFrame(() => box.current?.focus());
  }

  async function insertBookingLink() {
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

  const timeline: TimelineItem[] = [
    ...c.messages.map((m) => ({ kind: "message" as const, at: m.sentAt, m })),
    ...c.notes.map((n) => ({ kind: "note" as const, at: n.createdAt, n })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      if (mode === "note") {
        const r = await call(`/api/inbox/conversations/${c.id}/notes`, "POST", { body: text });
        if (!r.ok) return void toast.error(String(r.data.error ?? "Couldn't save the note"));
      } else {
        const r = await call(`/api/inbox/conversations/${c.id}/messages`, "POST", { text, clientId: clientId.current });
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
    const r = await call(`/api/inbox/conversations/${c.id}`, "PATCH", body);
    if (!r.ok) return void toast.error(String(r.data.error ?? "Couldn't update"));
    onChanged();
  }

  async function retry(id: string) {
    const r = await call(`/api/inbox/messages/${id}/retry`, "POST");
    if (!r.ok || r.data.status === "failed") toast.error(String(r.data.error ?? "Still failing"));
    onChanged();
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <button onClick={onBack} className="md:hidden" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <Avatar name={name} src={c.contact.profilePicUrl} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{name}</span>
            <PlatformBadge platform={c.platform} />
            {c.tags.map((t) => <TagChip key={t.id} name={t.name} color={t.color} />)}
            <SlaChip dueAt={c.slaDueAt} warnAt={c.slaWarnAt} now={now} />
          </div>
          <div className="text-xs text-stone-500">{c.assignedUserId ? `Assigned to ${staffNames[c.assignedUserId] ?? "Unknown user"}` : "Unassigned"}</div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canAssign ? (
            <select
              value={c.assignedUserId ?? ""}
              onChange={(e) => patch({ assignedUserId: e.target.value || null })}
              className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
              aria-label="Assign to"
            >
              <option value="">Unassigned</option>
              {detail.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : canReply && c.assignedUserId !== me ? (
            <button onClick={() => patch({ assignedUserId: me })} className="rounded-md border border-stone-300 px-2 py-1 text-xs dark:border-stone-700">Assign to me</button>
          ) : null}
          {canReply ? (
            <select
              value={c.status}
              onChange={(e) => patch({ status: e.target.value as Status })}
              className={cn("rounded-md px-2 py-1 text-xs font-medium capitalize", STATUS_STYLE[c.status])}
              aria-label="Status"
            >
              <option value="open">Open</option>
              <option value="pending">Pending</option>
              <option value="resolved">Resolved</option>
            </select>
          ) : (
            <span className={cn("rounded px-2 py-0.5 text-xs font-medium capitalize", STATUS_STYLE[c.status])}>{c.status}</span>
          )}
        </div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-stone-100/60 px-4 py-4 dark:bg-stone-950">
        {timeline.map((item) => {
          const day = formatInTimeZone(new Date(item.at), "Asia/Manila", "EEE, MMM d");
          const showDay = day !== lastDay;
          lastDay = day;
          const dayLabel = showDay && <div className="my-3 text-center text-[11px] font-medium text-stone-500">{day}</div>;

          if (item.kind === "note") {
            const n = item.n;
            return (
              <div key={`n-${n.id}`}>
                {dayLabel}
                <div className="mx-auto max-w-[85%] rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                  <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    <StickyNote className="h-3 w-3" /> Internal note · {n.authorName ?? "Staff"} · {formatInTimeZone(new Date(n.createdAt), "Asia/Manila", "h:mm a")}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{n.body}</p>
                </div>
              </div>
            );
          }

          const m = item.m;
          const out = m.direction === "outbound";
          const who = m.sender === "staff" ? (m.sentByUserId ? staffNames[m.sentByUserId] ?? "Staff" : "Staff") : SENDER_LABEL[m.sender];
          const ref = m.metadata?.referral;
          return (
            <div key={m.id}>
              {dayLabel}
              {ref && (
                <div className="mb-1 flex justify-start">
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] text-orange-800 dark:bg-orange-950 dark:text-orange-200">
                    <Megaphone className="h-3 w-3" />
                    {ref.source === "ADS" ? `From ad${ref.adTitle ? `: ${ref.adTitle}` : ""}` : `From ${ref.source?.toLowerCase() ?? "link"}${ref.ref ? ` (${ref.ref})` : ""}`}
                  </span>
                </div>
              )}
              <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                <div
                  title={fullTime(m.sentAt)}
                  className={cn(
                    "max-w-[75%] space-y-1 rounded-2xl px-3 py-2 text-sm",
                    out ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "bg-white shadow-sm dark:bg-stone-900",
                    m.sender === "automated" && "opacity-70",
                    m.deliveryStatus === "failed" && "ring-2 ring-red-500"
                  )}
                >
                  {m.metadata?.deleted ? <em className="text-xs">Message deleted</em> : null}
                  {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                  {m.attachments.map((a) => <AttachmentView key={a.id} a={a} />)}
                  {!m.text && m.attachments.length === 0 && m.metadata?.unsupported && <em className="text-xs">Message type not supported by Meta&apos;s API</em>}
                  <div className={cn("flex flex-wrap gap-2 text-[10px]", out ? "justify-end text-stone-300 dark:text-stone-500" : "text-stone-400")}>
                    {who && <span>{who}</span>}
                    <span>{formatInTimeZone(new Date(m.sentAt), "Asia/Manila", "h:mm a")}</span>
                    {out && m.deliveryStatus === "queued" && <span>Sending…</span>}
                    {out && m.deliveryStatus === "delivered" && <span>Delivered</span>}
                    {out && m.deliveryStatus === "read" && <span>Seen</span>}
                  </div>
                  {m.deliveryStatus === "failed" && (
                    <div className="flex items-center justify-end gap-2 text-[11px] text-red-300 dark:text-red-600">
                      <span>Not sent: {m.errorMessage ?? "error"}</span>
                      {canReply && m.sender === "staff" && (
                        <button onClick={() => retry(m.id)} className="inline-flex items-center gap-1 underline"><RotateCw className="h-3 w-3" /> Retry</button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      <footer className="border-t border-stone-200 px-3 py-2 dark:border-stone-800">
        {canReply ? (
          <>
            <div className="mb-1 flex items-center gap-1 text-xs">
              {(["reply", "note"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setMode(k)}
                  className={cn("rounded px-2 py-0.5 font-medium", mode === k ? (k === "note" ? "bg-amber-200 text-amber-900" : "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900") : "text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800")}
                >
                  {k === "reply" ? "Reply" : "Internal note"}
                </button>
              ))}
              {mode === "reply" && !replyClosed && (
                <button
                  onClick={() => {
                    setDraft("/");
                    setDismissed(null);
                    box.current?.focus();
                  }}
                  title="Quick replies (type /)"
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <Zap className="h-3 w-3" /> Quick replies
                </button>
              )}
              {mode === "reply" && !replyClosed && (
                <button
                  onClick={() => void insertBookingLink()}
                  title="Insert this chat's booking link. A booking made through it is tied to this chat automatically."
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <Link2 className="h-3 w-3" /> Booking link
                </button>
              )}
              <span className={cn("ml-auto", replyClosed ? "text-red-600" : detail.replyMode === "human_agent" ? "text-amber-700 dark:text-amber-400" : "text-stone-500")}>
                {replyClosed
                  ? "Reply window closed (7 days since the customer's last message)"
                  : detail.replyMode === "human_agent"
                    ? `Past 24h: sent as a human agent reply · ${left}`
                    : `Reply window: ${left}`}
              </span>
            </div>
            <div className="relative flex items-end gap-2">
              {query !== null && (
                <div className="absolute bottom-full left-0 z-10 mb-1 w-full max-w-md overflow-hidden rounded-md border border-stone-200 bg-white text-sm shadow-lg dark:border-stone-700 dark:bg-stone-900">
                  {suggestions.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-stone-500">
                      {quickReplies.length === 0 ? "No quick replies yet. Add them in Settings." : `No quick reply matches /${query}`}
                    </p>
                  ) : (
                    suggestions.map((r) => (
                      <button
                        key={r.id}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          void insertQuickReply(r);
                        }}
                        className={cn("block w-full px-3 py-1.5 text-left", r === picked ? "bg-stone-100 dark:bg-stone-800" : "hover:bg-stone-50 dark:hover:bg-stone-800/60")}
                      >
                        <span className="font-medium">/{r.shortcut}</span> <span className="text-stone-500">· {r.title}</span>
                        <span className="block truncate text-xs text-stone-500">{r.body}</span>
                      </button>
                    ))
                  )}
                  <p className="border-t border-stone-100 px-3 py-1 text-[11px] text-stone-400 dark:border-stone-800">↑↓ to choose · Enter or Tab to insert · Esc to close</p>
                </div>
              )}
              <textarea
                ref={box}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setPick(0);
                }}
                onKeyDown={(e) => {
                  if (query !== null) {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      return setDismissed(draft);
                    }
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
                placeholder={mode === "note" ? "Note for the team (the customer never sees this)" : replyClosed ? "Wait for the customer to message again" : "Type a reply, or / for quick replies. Enter sends, Shift+Enter for a new line"}
                className={cn(
                  "flex-1 resize-none rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60",
                  mode === "note" ? "border-amber-300 bg-amber-50 focus:border-amber-500 dark:border-amber-800 dark:bg-amber-950/40" : "border-stone-300 bg-white focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900"
                )}
              />
              <button
                onClick={() => void submit()}
                disabled={busy || !draft.trim() || (mode === "reply" && replyClosed)}
                className={cn("rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-50", mode === "note" ? "bg-amber-600" : "bg-stone-900 dark:bg-stone-100 dark:text-stone-900")}
              >
                {busy ? "…" : mode === "note" ? "Add note" : "Send"}
              </button>
            </div>
          </>
        ) : (
          <p className="py-1 text-xs text-stone-500">You can view this conversation. Replying needs the inbox.reply permission.</p>
        )}
      </footer>
    </>
  );
}
