"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, RefreshCw, X } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/lib/utils";
import type { MatchesPageData } from "@/lib/attribution/matches-view";

type Data = MatchesPageData;
const TZ = "Asia/Manila";
const day = (d: string | Date) => formatInTimeZone(new Date(d), TZ, "MMM d, yyyy");
const when = (d: string | Date) => formatInTimeZone(new Date(d), TZ, "MMM d, h:mm a");
const peso = (v: string) => `₱${Number(v).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;

function ChatLink({ chat }: { chat: { id: string; name: string; platform: string } }) {
  return (
    <Link href={`/inbox?chat=${chat.id}`} className="font-medium underline-offset-2 hover:underline">
      {chat.name}
      <span className="ml-1 text-xs font-normal text-stone-500">{chat.platform === "instagram" ? "Instagram" : "Messenger"}</span>
    </Link>
  );
}

function BookingLine({ b }: { b: NonNullable<Data["autoTies"][number]["booking"]> }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-medium">{b.clientName}</div>
      <div className="truncate text-xs text-stone-500">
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
          <h1 className="text-xl font-semibold">Booking matches</h1>
          <p className="mt-1 max-w-2xl text-sm text-stone-500">
            Which chat each booking came from, so ads get credit for real bookings. Bookings made through a chat&apos;s booking link, and ones where the customer typed the
            booking&apos;s email, phone or reference in exactly one chat, are tied automatically. Name and social-media-answer matches wait here for a yes or no. Checks
            run every hour{data?.lastScanAt ? ` (last ${when(data.lastScanAt)})` : ""}.
          </p>
        </div>
        {canAct && (
          <div className="flex gap-2">
            <button onClick={() => void scan("recent")} disabled={scanning} className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2.5 py-1 text-xs font-medium disabled:opacity-50 dark:border-stone-700">
              <RefreshCw className={cn("h-3.5 w-3.5", scanning && "animate-spin")} /> Check now
            </button>
            <button
              onClick={() => void scan("all")}
              disabled={scanning}
              title={data?.chatsSince ? `Every booking since a month before the first chat in the inbox (${day(data.chatsSince)})` : undefined}
              className="rounded-md border border-stone-300 px-2.5 py-1 text-xs font-medium disabled:opacity-50 dark:border-stone-700"
            >
              Check older bookings
            </button>
          </div>
        )}
      </header>

      {!data ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">To confirm ({data.toConfirm.length})</h2>
            {data.toConfirm.length === 0 ? (
              <p className="rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-500 dark:border-stone-700">Nothing to confirm right now.</p>
            ) : (
              <div className="divide-y divide-stone-100 rounded-lg border border-stone-200 dark:divide-stone-800 dark:border-stone-800">
                {data.toConfirm.map((g) => (
                  <div key={g.booking.id} className="space-y-2 p-3">
                    <BookingLine b={g.booking} />
                    {g.candidates.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-md bg-stone-50 px-2 py-1.5 text-sm dark:bg-stone-900">
                        <ChatLink chat={c.chat} />
                        <span className="text-xs text-stone-500">{c.signals.join(" · ")}</span>
                        {canAct && (
                          <span className="ml-auto flex gap-1">
                            <button disabled={busy === c.id} onClick={() => void act(c.id, "confirm")} className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-2 py-0.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900">
                              <Check className="h-3 w-3" /> This chat
                            </button>
                            <button disabled={busy === c.id} onClick={() => void act(c.id, "reject")} className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-stone-700">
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
            <h2 className="text-sm font-semibold">Tied automatically, last 30 days ({data.autoTies.length})</h2>
            {data.autoTies.length === 0 ? (
              <p className="rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-500 dark:border-stone-700">None yet.</p>
            ) : (
              <div className="divide-y divide-stone-100 rounded-lg border border-stone-200 dark:divide-stone-800 dark:border-stone-800">
                {data.autoTies.map((a) => (
                  <div key={a.bookingId} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                    <BookingLine b={a.booking!} />
                    <div className="min-w-0 text-xs text-stone-500">
                      <ChatLink chat={a.chat!} />
                      <div>
                        <span className={cn("mr-1 rounded px-1.5 py-0.5 font-medium", a.method === "booking_link" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200")}>
                          {a.method === "booking_link" ? "Booking link" : "Match finder"}
                        </span>
                        {a.adId ? "from an ad · " : ""}
                        {a.reason}
                      </div>
                    </div>
                    {canAct && (
                      <button disabled={busy === a.bookingId} onClick={() => void undo(a.bookingId, a.chat!.id)} className="ml-auto text-xs text-stone-500 underline disabled:opacity-50">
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
