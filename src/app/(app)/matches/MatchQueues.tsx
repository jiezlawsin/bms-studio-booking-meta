"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronDown, Search } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/lib/utils";
import type { MatchQueuesData } from "@/lib/attribution/matches-view";
import { NO_CHAT_REASONS, type NoChatReason } from "@/lib/attribution/booked-match";
import { InfoTip } from "@/components/InfoTip";
import { Avatar } from "../inbox/bits";

const TZ = "Asia/Manila";
const day = (d: string | Date) => formatInTimeZone(new Date(d), TZ, "MMM d");
const peso = (v: string | number) => `₱${Number(v).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;

type BookedRow = MatchQueuesData["bookedNoBooking"]["rows"][number];
type NoChatRow = MatchQueuesData["bookingsNoChat"]["rows"][number];
export type BookingHit = { id: string; referenceCode: string; clientName: string; packageName: string; sessionDate: string; createdAt: string; amountPaid: string; tied?: boolean };
type ChatHit = { id: string; platform: string; contactId: string; hasPhoto: boolean; name: string; lastMessageAt: string };

async function post(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Couldn't update");
  return json;
}

function PlatformPill({ p }: { p: string }) {
  return <span className={cn("pill", p === "instagram" ? "bg-[#fbe3f1] text-[#a12a72]" : "bg-[#e1e8fb] text-[#2f4fa8]")}>{p === "instagram" ? "IG" : "FB"}</span>;
}

function Filter({ on, label, n, onClick }: { on: boolean; label: string; n: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn("flex items-center gap-1.5 rounded-[9px] border px-2.5 py-1 text-[11px] font-semibold", on ? "border-accent text-accent" : "border-line text-ink")}>
      {label} <span className="font-mono text-[10px] text-muted">{n}</span>
    </button>
  );
}

/** Debounced search box with a result list; picking a result links it. */
export function Finder<T extends { id: string }>({ kind, placeholder, render, onPick }: { kind: "bookings" | "chats"; placeholder: string; render: (h: T) => React.ReactNode; onPick: (h: T) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<T[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/matches/search?kind=${kind}&q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
      if (res.ok) setHits((await res.json()).results ?? []);
    }, 300);
  }, [q, kind]);
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 rounded-[10px] border border-line bg-panel2 px-2.5 py-1.5 text-card-ink">
        <Search className="h-3.5 w-3.5 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="w-full bg-transparent text-[12px] text-ink outline-none placeholder:text-muted" />
      </label>
      {hits.map((h) => (
        <button key={h.id} onClick={() => onPick(h)} className="flex w-full items-center gap-2 rounded-[9px] border border-card-line px-2 py-1.5 text-left text-[11.5px] hover:border-accent">
          {render(h)}
        </button>
      ))}
    </div>
  );
}

function Signals({ list }: { list: string[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {list.map((s) => (
        <span key={s} className="rounded-[5px] bg-chip px-1.5 py-px text-[10px] text-card-ink">
          {s}
        </span>
      ))}
    </div>
  );
}

const MARK_LABEL: Record<string, string> = { label: "Meta label", staff: "Staff marked" };

export function BookedNoBooking({ data, canAct, reload }: { data: MatchQueuesData["bookedNoBooking"]; canAct: boolean; reload: () => void }) {
  const [filter, setFilter] = useState<"all" | "label" | "staff" | "sugg">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const rows = data.rows.filter((r) => (filter === "all" ? true : filter === "sugg" ? r.candidates.length > 0 : r.mark === filter));

  async function run(id: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(id);
    try {
      await fn();
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update");
    } finally {
      setBusy(null);
    }
  }

  if (!data.total) return <p className="rounded-2xl border border-dashed border-line p-6 text-center font-mono text-xs uppercase tracking-wider text-muted">Every booked chat has its booking.</p>;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Filter on={filter === "all"} label="All" n={data.total} onClick={() => setFilter("all")} />
        <Filter on={filter === "label"} label="Meta label" n={data.rows.filter((r) => r.mark === "label").length} onClick={() => setFilter("label")} />
        <Filter on={filter === "staff"} label="Staff marked" n={data.rows.filter((r) => r.mark !== "label").length} onClick={() => setFilter("staff")} />
        <Filter on={filter === "sugg"} label="Has suggestions" n={data.rows.filter((r) => r.candidates.length > 0).length} onClick={() => setFilter("sugg")} />
      </div>
      {rows.map((r: BookedRow) => (
        <div key={r.chat.id} className="ticket relative grid animate-rise-in gap-3.5 p-3 focus-within:z-20 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="flex items-start gap-2.5">
            <Avatar name={r.chat.name} contactId={r.chat.contactId} hasPhoto={r.chat.hasPhoto} size={28} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-extrabold">
                <span className="truncate">{r.chat.name}</span>
                <PlatformPill p={r.chat.platform} />
                <span className="pill border border-card-line text-card-muted">{MARK_LABEL[r.mark] ?? "Staff marked"}</span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-card-muted">
                chatted {day(r.firstAt)} – {day(r.lastAt)}
                {r.imported ? " · imported" : ""}
                {r.fromAd ? " · from ad" : ""}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Link href={`/inbox?chat=${r.chat.id}`} className="btn !px-2.5 !py-1">
                  Open chat
                </Link>
                {canAct && (
                  <button disabled={busy === r.chat.id} onClick={() => void run(r.chat.id, () => post(`/api/matches/booked-chat/${r.chat.id}`, { action: "not_booked" }), "Marked not booked")} className="btn !px-2.5 !py-1">
                    Not booked
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="grid content-start gap-1.5">
            <span className="lbl text-card-muted">Bookings that could be it</span>
            {r.candidates.length === 0 && <div className="rounded-[9px] border border-dashed border-card-line px-2.5 py-2 text-[11px] text-card-muted">No booking found by name, email, phone or reference.</div>}
            {r.candidates.map((c) => (
              <div key={c.bookingId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-[9px] border border-card-line px-2 py-1.5">
                <div className="min-w-0">
                  <div className="truncate text-[11.5px] font-bold">
                    {c.booking.clientName} · {c.booking.referenceCode} · {c.booking.packageName}
                  </div>
                  <div className="font-mono text-[10px] text-card-muted">
                    booked {day(c.booking.createdAt)} · session {day(c.booking.sessionDate)} · paid {peso(c.booking.amountPaid)}
                  </div>
                  <Signals list={c.signals} />
                </div>
                {canAct && (
                  <button disabled={busy === r.chat.id} onClick={() => void run(r.chat.id, () => post("/api/matches/link", { conversationId: r.chat.id, bookingId: c.bookingId }), "Linked")} className="rounded-lg bg-ok px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
                    Link
                  </button>
                )}
              </div>
            ))}
            {canAct &&
              (finding === r.chat.id ? (
                <Finder<BookingHit>
                  kind="bookings"
                  placeholder="Search bookings: name, ref, phone…"
                  render={(h) => (
                    <span className="min-w-0">
                      <b>{h.clientName}</b> · {h.referenceCode} · {h.packageName}
                      <span className="block font-mono text-[10px] text-card-muted">
                        booked {day(h.createdAt)} · session {day(h.sessionDate)} · paid {peso(h.amountPaid)}
                        {h.tied ? " · already linked to a chat" : ""}
                      </span>
                    </span>
                  )}
                  onPick={(h) => {
                    if (h.tied && !window.confirm("That booking is linked to another chat. Move it to this one?")) return;
                    setFinding(null);
                    void run(r.chat.id, () => post("/api/matches/link", { conversationId: r.chat.id, bookingId: h.id }), "Linked");
                  }}
                />
              ) : (
                <button onClick={() => setFinding(r.chat.id)} className="justify-self-start text-[11px] font-semibold text-info hover:underline">
                  {r.candidates.length ? "Find another booking…" : "Find a booking…"}
                </button>
              ))}
          </div>
        </div>
      ))}
      {data.total > data.rows.length && <p className="text-[10px] text-muted">Showing the newest {data.rows.length} of {data.total}.</p>}
    </div>
  );
}

function NoChatMenu({ onPick, disabled }: { onPick: (r: NoChatReason) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button disabled={disabled} onClick={() => setOpen((o) => !o)} className="btn !px-2.5 !py-1">
        Not from a chat <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+4px)] z-20 w-48 rounded-[10px] border border-line bg-panel p-1 text-[11.5px] text-ink shadow-lift">
          {(Object.keys(NO_CHAT_REASONS) as NoChatReason[]).map((k) => (
            <button
              key={k}
              onClick={() => {
                setOpen(false);
                onPick(k);
              }}
              className="block w-full rounded-[7px] px-2 py-1.5 text-left hover:bg-panel2"
            >
              {NO_CHAT_REASONS[k]}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export function BookingsNoChat({ data, since, canAct, reload }: { data: MatchQueuesData["bookingsNoChat"]; since: string | Date | null; canAct: boolean; reload: () => void }) {
  const [filter, setFilter] = useState<"all" | "sugg" | "paid">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const rows = data.rows.filter((r) => (filter === "sugg" ? r.candidates.length > 0 : filter === "paid" ? Number(r.booking.amountPaid) > 0 : true));

  async function run(id: string, fn: () => Promise<unknown>, ok: string, undo?: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      toast.success(ok, undo ? { action: { label: "Undo", onClick: () => void undo().then(reload) } } : undefined);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Filter on={filter === "all"} label="All" n={data.total} onClick={() => setFilter("all")} />
        <Filter on={filter === "sugg"} label="Has suggestions" n={data.rows.filter((r) => r.candidates.length > 0).length} onClick={() => setFilter("sugg")} />
        <Filter on={filter === "paid"} label="Paid" n={data.rows.filter((r) => Number(r.booking.amountPaid) > 0).length} onClick={() => setFilter("paid")} />
        {since && (
          <span className="lbl ml-1 flex items-center gap-1">
            since {day(since)} <InfoTip text="Confirmed, completed and no-show bookings since the first chat in the inbox. Older bookings can't have a chat here." />
          </span>
        )}
      </div>
      {!data.total && <p className="rounded-2xl border border-dashed border-line p-6 text-center font-mono text-xs uppercase tracking-wider text-muted">Every booking has its chat or a source.</p>}
      {rows.map((r: NoChatRow) => (
        <div key={r.booking.id} className="ticket relative grid animate-rise-in gap-3.5 p-3 focus-within:z-20 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="flex items-start gap-2.5">
            <Avatar name={r.booking.clientName} size={28} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-extrabold">
                <span className="truncate">{r.booking.clientName}</span>
                {Number(r.booking.amountPaid) > 0 && <span className="pill bg-accent/15 text-accent">{peso(r.booking.amountPaid)} paid</span>}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-card-muted">
                {r.booking.referenceCode} · {r.booking.packageName} · booked {day(r.booking.createdAt)} · session {day(r.booking.sessionDate)}
              </div>
              {canAct && (
                <div className="mt-2">
                  <NoChatMenu
                    disabled={busy === r.booking.id}
                    onPick={(reason) =>
                      void run(
                        r.booking.id,
                        () => post("/api/matches/no-chat", { bookingId: r.booking.id, reason }),
                        `Marked: ${NO_CHAT_REASONS[reason]}`,
                        () => post(`/api/matches/no-chat?bookingId=${encodeURIComponent(r.booking.id)}`, null, "DELETE"),
                      )
                    }
                  />
                </div>
              )}
            </div>
          </div>
          <div className="grid content-start gap-1.5">
            <span className="lbl text-card-muted">Chats that could be it</span>
            {r.candidates.length === 0 && <div className="rounded-[9px] border border-dashed border-card-line px-2.5 py-2 text-[11px] text-card-muted">No chat found.</div>}
            {r.candidates.map((c) => (
              <div key={c.conversationId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-[9px] border border-card-line px-2 py-1.5">
                <div className="min-w-0">
                  <Link href={`/inbox?chat=${c.chat.id}`} className="flex items-center gap-1.5 text-[11.5px] font-bold hover:underline">
                    <Avatar name={c.chat.name} contactId={c.chat.contactId} hasPhoto={c.chat.hasPhoto} size={18} /> {c.chat.name} <PlatformPill p={c.chat.platform} />
                  </Link>
                  <div className="font-mono text-[10px] text-card-muted">last message {day(c.chat.lastMessageAt)}</div>
                  <Signals list={c.signals} />
                </div>
                {canAct && (
                  <button disabled={busy === r.booking.id} onClick={() => void run(r.booking.id, () => post("/api/matches/link", { conversationId: c.conversationId, bookingId: r.booking.id }), "Linked")} className="rounded-lg bg-ok px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
                    Link
                  </button>
                )}
              </div>
            ))}
            {canAct &&
              (finding === r.booking.id ? (
                <Finder<ChatHit>
                  kind="chats"
                  placeholder="Search chats by name…"
                  render={(h) => (
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Avatar name={h.name} contactId={h.contactId} hasPhoto={h.hasPhoto} size={18} />
                      <b className="truncate">{h.name}</b> <PlatformPill p={h.platform} />
                      <span className="font-mono text-[10px] text-card-muted">last {day(h.lastMessageAt)}</span>
                    </span>
                  )}
                  onPick={(h) => {
                    setFinding(null);
                    void run(r.booking.id, () => post("/api/matches/link", { conversationId: h.id, bookingId: r.booking.id }), "Linked");
                  }}
                />
              ) : (
                <button onClick={() => setFinding(r.booking.id)} className="justify-self-start text-[11px] font-semibold text-info hover:underline">
                  {r.candidates.length ? "Find another chat…" : "Find a chat…"}
                </button>
              ))}
          </div>
        </div>
      ))}
      {data.total > data.rows.length && <p className="text-[10px] text-muted">Showing the newest {data.rows.length} of {data.total}.</p>}
    </div>
  );
}
