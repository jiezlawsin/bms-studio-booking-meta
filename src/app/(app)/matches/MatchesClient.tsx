"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, RefreshCw, X } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/lib/utils";
import type { MatchesPageData } from "@/lib/attribution/matches-view";
import { Avatar } from "../inbox/bits";

type Data = MatchesPageData;
const TZ = "Asia/Manila";
const day = (d: string | Date) => formatInTimeZone(new Date(d), TZ, "MMM d, yyyy");
const when = (d: string | Date) => formatInTimeZone(new Date(d), TZ, "MMM d, h:mm a");
const peso = (v: string) => `₱${Number(v).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;

function ChatLink({ chat }: { chat: { id: string; name: string; platform: string; contactId?: string; hasPhoto?: boolean } }) {
  return (
    <Link href={`/inbox?chat=${chat.id}`} className="inline-flex items-center gap-1.5 font-medium underline-offset-2 hover:underline">
      <Avatar name={chat.name} contactId={chat.contactId} hasPhoto={chat.hasPhoto} size={22} />
      {chat.name}
      <span className="ml-1 text-xs font-normal text-muted">{chat.platform === "instagram" ? "Instagram" : "Messenger"}</span>
    </Link>
  );
}

function BookingLine({ b }: { b: NonNullable<Data["autoTies"][number]["booking"]> }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-medium">{b.clientName}</div>
      <div className="truncate text-xs text-muted">
        {b.referenceCode} · {b.packageName} · session {day(b.sessionDate)} · {peso(b.totalAmount)} · booked {when(b.createdAt)}
      </div>
    </div>
  );
}

export function MatchesClient({ canAct }: { canAct: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/matches", { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, []);
  useEffect(() => void load(), [load]);

  async function act(id: string, action: "confirm" | "reject") {
    setBusy(id);
    const res = await fetch(`/api/matches/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) toast.error(body.error ?? "Couldn't update");
    else toast.success(action === "confirm" ? "Booking tied to that chat" : "Won't suggest that chat again");
    void load();
  }

  async function undo(bookingId: string, conversationId: string) {
    setBusy(bookingId);
    const res = await fetch(`/api/inbox/conversations/${conversationId}/attribution?bookingId=${encodeURIComponent(bookingId)}`, { method: "DELETE" });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) toast.error(body.error ?? "Couldn't undo");
    else toast.success("Removed. It won't be tied to that chat automatically again.");
    void load();
  }

  async function scan(scope: "recent" | "all") {
    setScanning(true);
    let total = { scanned: 0, autoTied: 0, suggested: 0 };
    try {
      for (let pass = 0; pass < 20; pass++) {
        const res = await fetch("/api/matches/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(body.error ?? "Scan failed");
          break;
        }
        total = { scanned: total.scanned + body.scanned, autoTied: total.autoTied + body.autoTied, suggested: total.suggested + body.suggested };
        if (!body.more) break;
      }
      toast.success(`Looked at ${total.scanned} booking${total.scanned === 1 ? "" : "s"}: ${total.autoTied} tied automatically, ${total.suggested} with suggestions`);
    } finally {
      setScanning(false);
      void load();
    }
  }

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-extrabold tracking-tight">Booking matches</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Which chat each booking came from, so ads get credit for real bookings. Bookings made through a chat&apos;s booking link, and ones where the customer typed the
            booking&apos;s email, phone or reference in exactly one chat, are tied automatically. Name and social-media-answer matches wait here for a yes or no. Checks
            run every hour{data?.lastScanAt ? ` (last ${when(data.lastScanAt)})` : ""}.
          </p>
        </div>
        {canAct && (
          <div className="flex gap-2">
            <button onClick={() => void scan("recent")} disabled={scanning} className="btn disabled:opacity-50">
              <RefreshCw className={cn("h-3.5 w-3.5", scanning && "animate-spin")} /> Check now
            </button>
            <button
              onClick={() => void scan("all")}
              disabled={scanning}
              title={data?.chatsSince ? `Every booking since a month before the first chat in the inbox (${day(data.chatsSince)})` : undefined}
              className="btn disabled:opacity-50"
            >
              Check older bookings
            </button>
          </div>
        )}
      </header>

      {!data ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="lbl text-ink">To confirm ({data.toConfirm.length})</h2>
            {data.toConfirm.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line p-6 text-center font-mono text-xs uppercase tracking-wider text-muted">Nothing to confirm right now.</p>
            ) : (
              <div className="surface divide-y divide-line overflow-hidden">
                {data.toConfirm.map((g) => (
                  <div key={g.booking.id} className="space-y-2 p-3">
                    <BookingLine b={g.booking} />
                    {g.candidates.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-panel2 px-2.5 py-2 text-sm animate-rise-in">
                        <ChatLink chat={c.chat} />
                        <span className="text-xs text-muted">{c.signals.join(" · ")}</span>
                        {canAct && (
                          <span className="ml-auto flex gap-1">
                            <button disabled={busy === c.id} onClick={() => void act(c.id, "confirm")} className="inline-flex items-center gap-1 rounded-lg bg-ink px-2 py-1 text-xs font-semibold text-bg disabled:opacity-50">
                              <Check className="h-3 w-3" /> This chat
                            </button>
                            <button disabled={busy === c.id} onClick={() => void act(c.id, "reject")} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs disabled:opacity-50">
                              <X className="h-3 w-3" /> Not this one
                            </button>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="lbl text-ink">Tied automatically, last 30 days ({data.autoTies.length})</h2>
            {data.autoTies.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line p-6 text-center font-mono text-xs uppercase tracking-wider text-muted">None yet.</p>
            ) : (
              <div className="surface divide-y divide-line overflow-hidden">
                {data.autoTies.map((a) => (
                  <div key={a.bookingId} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                    <BookingLine b={a.booking!} />
                    <div className="min-w-0 text-xs text-muted">
                      <ChatLink chat={a.chat!} />
                      <div>
                        <span className={cn("mr-1 rounded px-1.5 py-0.5 font-medium", a.method === "booking_link" ? "bg-ok/10 text-ok" : "bg-info/10 text-info")}>
                          {a.method === "booking_link" ? "Booking link" : "Match finder"}
                        </span>
                        {a.adId ? "from an ad · " : ""}
                        {a.reason}
                      </div>
                    </div>
                    {canAct && (
                      <button disabled={busy === a.bookingId} onClick={() => void undo(a.bookingId, a.chat!.id)} className="ml-auto text-xs text-muted underline disabled:opacity-50">
                        Undo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
