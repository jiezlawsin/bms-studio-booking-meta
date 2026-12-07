"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { BellRing, Megaphone } from "lucide-react";
import { cn, shortTime } from "@/lib/utils";
import { STAGE_LABEL, type LeadStage } from "@/lib/leads/stages";
import type { BoardCard } from "@/lib/leads/board";
import { manilaDay } from "@/lib/leads/follow-ups";
import { Avatar, CountUp, CustomerBadge, PlatformBadge, PriorityBadge, ShootDateChip, VisitChip } from "../inbox/bits";

type Column = { stage: LeadStage; total: number; cards: BoardCard[] };

const HOW: Record<string, string> = {
  new: "auto · first message",
  engaged: "auto · we replied",
  asked_price: "auto · price or date asked",
  link_sent: "auto · booking link sent",
  booked: "verified booking tie",
  quiet: "auto · 3 days without an answer",
  lost: "set by staff",
};

function LeadCard({ c, onDragStart, moved }: { c: BoardCard; onDragStart: (id: string) => void; moved: boolean }) {
  const now = new Date();
  const lead = [c.lead.package, c.prefDateKind ? null : c.lead.date, c.lead.people ? `${c.lead.people} pax` : null].filter(Boolean).join(" · ");
  const open = c.stage !== "booked" && c.stage !== "lost";
  const followDue = c.followUpAt && new Date(c.followUpAt) <= now;
  return (
    <Link
      href={`/inbox?chat=${c.id}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", c.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart(c.id);
      }}
      className={cn("ticket block cursor-grab p-2.5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift active:cursor-grabbing", moved ? "animate-drop-in shadow-glow" : "animate-rise-in")}
    >
      <div className="flex items-center gap-1.5">
        <Avatar name={c.name} contactId={c.contactId} hasPhoto={c.hasPhoto} size={24} />
        <span className="truncate text-[11px] font-bold">{c.name}</span>
        <PlatformBadge platform={c.platform} className="ml-auto" />
      </div>
      <div className="mt-1 truncate font-mono text-[10px] text-card-muted">{lead || "No details yet"}</div>
      {c.lead.requests && <div className="mt-0.5 truncate text-[10px] text-card-muted">{c.lead.requests}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <PriorityBadge priority={c.priority as never} />
        {open && <ShootDateChip day={c.prefDate} kind={c.prefDateKind} label={c.lead.date} today={manilaDay(now)} />}
        {open && <VisitChip plan={c.visitPlan} short />}
        <CustomerBadge type={c.customerType} past={c.pastBookings} showNew={c.stage === "booked"} />
        {c.source.kind === "ad" ? (
          <span className="pill max-w-[150px] truncate bg-[#fff1e4] normal-case tracking-normal text-[#a24b0b]" title={c.source.label}>
            {c.source.hasImage && c.source.adId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/media/ad/${c.source.adId}`} alt="" onError={(e) => (e.currentTarget.style.display = "none")} className="mr-1 h-3.5 w-3.5 rounded-sm object-cover" />
            ) : (
              <Megaphone className="mr-1 h-2.5 w-2.5" />
            )}
            <span className="truncate">{c.source.label}</span>
          </span>
        ) : (
          <span className="pill bg-chip text-card-muted">Organic</span>
        )}
        {c.overdue ? <span className="pill bg-danger text-white">Breach</span> : c.waiting ? <span className="pill bg-[#fde3c8] text-[#9a4a0c]">Needs reply</span> : null}
        {followDue && <span className="pill bg-[#fff1e4] text-[#a24b0b]"><BellRing className="mr-0.5 h-2.5 w-2.5" />Follow up</span>}
        <span className="ml-auto font-mono text-[10px] text-card-muted">{shortTime(c.lastMessageAt, now)}</span>
      </div>
    </Link>
  );
}

export function LeadsBoard() {
  const { data: session } = useSession();
  const canMove = session?.user.permissions.includes("inbox.reply") ?? false;
  const [cols, setCols] = useState<Column[] | null>(null);
  const [due, setDue] = useState(0);
  const [side, setSide] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/leads${side ? "?side=1" : ""}`, { cache: "no-store" });
    if (!res.ok) return toast.error("Couldn't load leads");
    const d = (await res.json()) as { columns: Column[]; followUpsDue: number };
    setCols(d.columns);
    setDue(d.followUpsDue);
  }, [side]);
  useEffect(() => void load(), [load]);

  async function drop(stage: LeadStage) {
    const id = dragId;
    setOver(null);
    setDragId(null);
    if (!id || !cols || !canMove) return;
    if (stage === "booked") return void toast.message("Booked moves by itself when a real booking is tied to the chat (booking link, ad or Booking matches).");
    const from = cols.find((c) => c.cards.some((x) => x.id === id));
    if (!from || from.stage === stage) return;
    const card = from.cards.find((x) => x.id === id)!;
    // Optimistic move, then save.
    setCols(cols.map((c) => (c.stage === from.stage ? { ...c, total: c.total - 1, cards: c.cards.filter((x) => x.id !== id) } : c.stage === stage ? { ...c, total: c.total + 1, cards: [{ ...card, stage, stageBy: "staff" }, ...c.cards] } : c)));
    setMoved(id);
    setTimeout(() => setMoved(null), 1200);
    const res = await fetch(`/api/inbox/conversations/${id}/stage`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stage === "lost" ? { stage, lostReason: "no_reply" } : { stage }),
    });
    if (!res.ok) {
      toast.error("Couldn't move the lead");
      void load();
    } else if (stage === "lost") toast.success("Marked lost (reason: no reply). Change the reason in the chat's lead panel.");
  }

  const open = cols ? cols.filter((c) => c.stage !== "booked" && c.stage !== "quiet" && c.stage !== "lost").reduce((n, c) => n + c.total, 0) : 0;
  const booked = cols?.find((c) => c.stage === "booked")?.total ?? 0;

  return (
    <div className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-b border-line px-5 pb-3.5 pt-5">
        <div className="text-[56px] font-extrabold leading-[.85] tracking-tighter text-accent"><CountUp value={open} /></div>
        <div>
          <h1 className="text-[18px] font-extrabold tracking-tight">open leads</h1>
          <p className="mt-0.5 text-[11px] text-muted">
            Last 30 days · <b className="text-ink">{booked}</b> booked · <b className={cn(due ? "text-accent" : "text-ink")}>{due}</b> follow-up{due === 1 ? "" : "s"} due
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/follow-ups" className="btn">Follow-ups</Link>
          <button onClick={() => setSide((v) => !v)} className={cn("btn", side && "btn-primary")}>{side ? "Hide" : "Show"} quiet + lost</button>
        </div>
      </div>
      <div className="flex gap-3 overflow-x-auto p-4 md:p-5">
        {!cols &&
          Array.from({ length: 5 }).map((_, i) => <div key={i} className="surface h-full w-[240px] shrink-0 animate-pulse opacity-50" />)}
        {cols?.map((col) => (
          <section
            key={col.stage}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOver(col.stage);
            }}
            onDragLeave={() => setOver((o) => (o === col.stage ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              void drop(col.stage);
            }}
            className={cn(
              "flex w-[250px] shrink-0 flex-col rounded-2xl border bg-panel transition-colors xl:w-auto xl:min-w-[220px] xl:flex-1",
              over === col.stage ? (col.stage === "booked" ? "border-dashed border-danger" : "border-dashed border-info bg-info/5") : "border-line",
              (col.stage === "quiet" || col.stage === "lost") && "opacity-80"
            )}
          >
            <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
              <span className="lbl text-ink">{STAGE_LABEL[col.stage]}</span>
              {col.stage === "booked" && <span className="h-1.5 w-1.5 rounded-full bg-ok" />}
              <span className="ml-auto rounded-full border border-line px-2 font-mono text-[10.5px]">{col.total}</span>
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
              {col.cards.length === 0 && <p className="lbl py-6 text-center">None</p>}
              {col.cards.map((c) => <LeadCard key={c.id} c={c} onDragStart={setDragId} moved={moved === c.id} />)}
              {col.total > col.cards.length && <p className="lbl py-2 text-center">+{col.total - col.cards.length} more in the inbox</p>}
            </div>
            <footer className="lbl border-t border-line px-3 py-2">{HOW[col.stage]}</footer>
          </section>
        ))}
      </div>
    </div>
  );
}
