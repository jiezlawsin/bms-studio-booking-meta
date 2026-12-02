"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileText, Megaphone } from "lucide-react";
import { cn, fullTime, windowLeft } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { Detail, Message } from "./types";
import { Avatar, PlatformBadge, STATUS_STYLE } from "./bits";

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

export function ConversationView({ detail, onBack }: { detail: Detail | null; onBack: () => void }) {
  const bottom = useRef<HTMLDivElement>(null);
  const count = detail?.conversation.messages.length ?? 0;
  // Braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [count, detail?.conversation.id]);

  if (!detail) return <div className="m-auto text-sm text-stone-500">Loading…</div>;
  const { conversation: c, staffNames } = detail;
  const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
  const left = windowLeft(detail.replyWindowEndsAt);
  let lastDay = "";

  return (
    <>
      <header className="flex items-center gap-3 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <button onClick={onBack} className="md:hidden" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <Avatar name={name} src={c.contact.profilePicUrl} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{name}</span>
            <PlatformBadge platform={c.platform} />
          </div>
          <div className="text-xs text-stone-500">{c.assignedUserId ? `Assigned to ${staffNames[c.assignedUserId] ?? "Unknown user"}` : "Unassigned"}</div>
        </div>
        <span className={cn("ml-auto rounded px-2 py-0.5 text-xs font-medium capitalize", STATUS_STYLE[c.status])}>{c.status}</span>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-stone-100/60 px-4 py-4 dark:bg-stone-950">
        {c.messages.map((m) => {
          const day = formatInTimeZone(new Date(m.sentAt), "Asia/Manila", "EEE, MMM d");
          const showDay = day !== lastDay;
          lastDay = day;
          const out = m.direction === "outbound";
          const who = m.sender === "staff" ? (m.sentByUserId ? staffNames[m.sentByUserId] ?? "Staff" : "Staff") : SENDER_LABEL[m.sender];
          const ref = m.metadata?.referral;
          return (
            <div key={m.id}>
              {showDay && <div className="my-3 text-center text-[11px] font-medium text-stone-500">{day}</div>}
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
                    m.sender === "automated" && "opacity-70"
                  )}
                >
                  {m.metadata?.deleted ? <em className="text-xs">Message deleted</em> : null}
                  {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                  {m.attachments.map((a) => <AttachmentView key={a.id} a={a} />)}
                  {!m.text && m.attachments.length === 0 && m.metadata?.unsupported && <em className="text-xs">Message type not supported by Meta&apos;s API</em>}
                  <div className={cn("flex gap-2 text-[10px]", out ? "justify-end text-stone-300 dark:text-stone-500" : "text-stone-400")}>
                    {who && <span>{who}</span>}
                    <span>{formatInTimeZone(new Date(m.sentAt), "Asia/Manila", "h:mm a")}</span>
                    {out && m.deliveryStatus === "read" && <span>Seen</span>}
                    {m.deliveryStatus === "failed" && <span className="text-red-400">Failed: {m.errorMessage}</span>}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      <footer className="border-t border-stone-200 px-4 py-3 text-xs text-stone-500 dark:border-stone-800">
        Replying from the inbox arrives in the next update. For now, reply in Business Suite; replies there show here automatically.
        {left && <span className={cn("ml-2 font-medium", left === "closed" ? "text-red-600" : "text-stone-700 dark:text-stone-300")}>Reply window: {left}</span>}
      </footer>
    </>
  );
}
