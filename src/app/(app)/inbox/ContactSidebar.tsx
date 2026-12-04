import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Link2, Search } from "lucide-react";
import { cn, formatPeso, fullTime } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { BookingCustomer, Detail } from "./types";
import { PriorityBadge, StageChip, TagChip } from "./bits";
import { LEAD_STAGES, LOST_REASONS, LOST_REASON_LABEL, STAGE_LABEL, isLeadStage, isLostReason, type LeadStage, type LostReason } from "@/lib/leads/stages";

const BOOKING_APP = process.env.NEXT_PUBLIC_BOOKING_APP_URL ?? "";

function eventLabel(e: Detail["conversation"]["events"][number], names: Record<string, string>): string {
  const after = (e.after ?? {}) as Record<string, unknown>;
  const before = (e.before ?? {}) as Record<string, unknown>;
  if (e.type === "assigned") {
    const to = typeof after.assignedUserId === "string" ? names[after.assignedUserId] ?? "someone" : null;
    return to ? `Assigned to ${to}${after.reason === "first reply" ? " (first reply)" : ""}` : "Unassigned";
  }
  if (e.type === "status_changed" && typeof after.status === "string") return `Marked ${after.status}`;
  if (e.type === "stage_changed") {
    if (after.stage === before.stage && after.by === "auto") return "Stage back to automatic";
    const label = isLeadStage(after.stage) ? STAGE_LABEL[after.stage] : String(after.stage);
    const reason = isLostReason(after.lostReason) ? ` (${LOST_REASON_LABEL[after.lostReason]})` : "";
    return `Stage: ${label}${reason}`;
  }
  if (e.type === "lead_edited" && typeof after.what === "string") return after.what;
  if (e.type === "customer_linked") return after.email || after.phone ? "Linked to a booking customer" : "Customer details cleared";
  if (e.type === "tagged") {
    const added = (after.added as string[] | undefined) ?? [];
    const removed = (before.removed as string[] | undefined) ?? [];
    return [added.length ? `Tagged ${added.join(", ")}` : "", removed.length ? `Removed ${removed.join(", ")}` : ""].filter(Boolean).join(" · ") || "Tags changed";
  }
  return EVENT_LABEL[e.type] ?? e.type;
}

const EVENT_LABEL: Record<string, string> = {
  reopened: "Reopened by a new customer message",
  attributed: "Booking attributed to this chat",
  unattributed: "Booking attribution removed",
  imported: "Imported from Messenger history (go-live)",
  status_changed: "Status changed",
  assigned: "Assigned",
  note_added: "Note added",
  tagged: "Tags changed",
};

export function StageEditor({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const c = detail.conversation;
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<LostReason>(isLostReason(c.lostReason) ? c.lostReason : "no_reply");
  async function save(body: { stage: LeadStage; lostReason?: LostReason | null } | { auto: true }) {
    setBusy(true);
    const res = await fetch(`/api/inbox/conversations/${c.id}/stage`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return void toast.error("Couldn't update the stage");
    onChanged();
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <StageChip stage={c.leadStage} byStaff={c.leadStageBy === "staff"} />
        <PriorityBadge priority={c.leadPriority} />
        <span className="text-xs text-muted">since {fullTime(c.leadStageAt)}</span>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={c.leadStage}
          disabled={busy}
          onChange={(e) => {
            const s = e.target.value as LeadStage;
            void save(s === "lost" ? { stage: s, lostReason: reason } : { stage: s });
          }}
          className="min-w-0 flex-1 rounded-md border border-card-line bg-white/70 px-2 py-1 text-xs text-card-ink"
          aria-label="Set stage"
        >
          {LEAD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        {c.leadStage === "lost" && (
          <select
            value={reason}
            disabled={busy}
            onChange={(e) => {
              const r = e.target.value as LostReason;
              setReason(r);
              void save({ stage: "lost", lostReason: r });
            }}
            className="min-w-0 rounded-md border border-card-line bg-white/70 px-2 py-1 text-xs text-card-ink"
            aria-label="Lost reason"
          >
            {LOST_REASONS.map((r) => <option key={r} value={r}>{LOST_REASON_LABEL[r]}</option>)}
          </select>
        )}
      </div>
      {c.leadStageBy === "staff" ? (
        <p className="text-xs text-muted">
          Set by staff, so it won&apos;t change by itself (a booking still moves it to Booked).{" "}
          <button disabled={busy} onClick={() => void save({ auto: true })} className="text-accent underline">Back to automatic</button>
        </p>
      ) : (
        <p className="text-xs text-muted">Moves by itself from messages, the booking link and bookings.</p>
      )}
    </div>
  );
}

/** Tags right under the lead's name: the chat's tags plus a "+ Tag" picker (used a lot, so kept up top). */
export function TagRow({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const current = new Set(detail.conversation.tags.map((t) => t.id));

  async function toggle(id: string) {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setBusy(true);
    const res = await fetch(`/api/inbox/conversations/${detail.conversation.id}/tags`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tagIds: Array.from(next) }),
    });
    setBusy(false);
    if (!res.ok) toast.error("Couldn't update tags");
    onChanged();
  }

  return (
    <div className="mt-2.5">
      <div className="flex flex-wrap items-center gap-1">
        {detail.conversation.tags.map((t) => (
          <button key={t.id} disabled={!canEdit || busy} onClick={() => toggle(t.id)} title={canEdit ? `Remove ${t.name}` : undefined} className="disabled:cursor-default">
            <TagChip name={t.name} color={t.color} />
          </button>
        ))}
        {canEdit && detail.allTags.length > 0 && (
          <button onClick={() => setOpen((v) => !v)} className={cn("rounded-full border border-dashed border-card-line px-2 py-[3px] font-mono text-[9.5px] uppercase tracking-[0.06em] text-card-muted hover:text-card-ink", open && "border-solid text-card-ink")}>
            {open ? "Done" : "+ Tag"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-1.5 flex animate-rise-in flex-wrap gap-1 rounded-[9px] border border-card-line p-1.5">
          {detail.allTags.filter((t) => !current.has(t.id)).map((t) => (
            <button key={t.id} disabled={busy} onClick={() => toggle(t.id)} className="opacity-60 transition hover:opacity-100">
              <TagChip name={`+ ${t.name}`} color={t.color} />
            </button>
          ))}
          {detail.allTags.every((t) => current.has(t.id)) && <span className="px-1 text-[10.5px] text-card-muted">All tags added</span>}
        </div>
      )}
    </div>
  );
}

function DeleteCustomerData({ contactId, onDeleted }: { contactId: string; onDeleted: () => void }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const res = await fetch(`/api/inbox/contacts/${contactId}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return void toast.error("Couldn't delete");
    toast.success("Customer data deleted");
    onDeleted();
  }
  return armed ? (
    <div className="space-y-2 rounded-md border border-danger/40 p-2 text-xs">
      <p>This permanently deletes this customer&apos;s conversation, messages, photos, notes and tags. Bookings are not affected.</p>
      <div className="flex gap-2">
        <button disabled={busy} onClick={run} className="rounded bg-danger px-2 py-1 font-medium text-white disabled:opacity-60">Delete permanently</button>
        <button onClick={() => setArmed(false)} className="rounded px-2 py-1">Cancel</button>
      </div>
    </div>
  ) : (
    <button onClick={() => setArmed(true)} className="text-[10.5px] text-danger underline">Delete customer data (on request)</button>
  );
}

function AttributionControl({ conversationId, bookingId, current, hasAd, onChanged }: { conversationId: string; bookingId: string; current: Detail["attribution"]["attributions"][number] | null; hasAd: boolean; onChanged: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(method: "POST" | "DELETE", body?: unknown) {
    setBusy(true);
    const url = `/api/inbox/conversations/${conversationId}/attribution${method === "DELETE" ? `?bookingId=${encodeURIComponent(bookingId)}` : ""}`;
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res.ok) return void toast.error(data.error ?? "Couldn't update attribution");
    setAsking(false);
    setReason("");
    onChanged();
  }

  if (current) {
    return (
      <div className="mt-1 flex items-center gap-2 text-xs">
        <span className={cn("rounded px-1.5 py-0.5 font-medium", current.method === "meta_referral" ? "bg-accent/10 text-accent" : current.method === "booking_link" ? "bg-ok/10 text-ok" : "bg-panel2 text-ink")} title={current.reason ?? undefined}>
          {current.method === "meta_referral" ? "From ad (verified)" : current.method === "booking_link" ? (current.lastTouchAdId ? "Booking link · from ad" : "Booking link (verified)") : "Manual"}
        </span>
        <span className="truncate text-muted">by {current.byUserName ?? "staff"}</span>
        {canEdit && <button disabled={busy} onClick={() => send("DELETE")} className="ml-auto text-muted underline">Remove</button>}
      </div>
    );
  }
  if (!canEdit) return null;
  if (asking) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void send("POST", { bookingId, reason }); }} className="mt-1 space-y-1">
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why is this booking from this chat?" className="w-full rounded-md border border-line bg-transparent px-2 py-1 text-xs outline-none" />
        <div className="flex gap-2 text-xs">
          <button disabled={busy || !reason.trim()} className="rounded-md bg-ink px-2 py-0.5 font-medium text-white disabled:opacity-50">Attribute</button>
          <button type="button" onClick={() => setAsking(false)} className="text-muted underline">Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <button disabled={busy} onClick={() => (hasAd ? send("POST", { bookingId }) : setAsking(true))} className="mt-1 text-xs font-medium text-ink underline disabled:opacity-50">
      {hasAd ? "Booked from this chat's ad" : "Booked from this chat (manual)"}
    </button>
  );
}

function LinkCustomer({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const ct = detail.conversation.contact;
  const linked = !!(ct.customerEmail || ct.customerPhone);
  const suggestions = [...detail.attribution.suggestions.emails, ...detail.attribution.suggestions.phones];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<BookingCustomer[] | null>(null);
  const [email, setEmail] = useState(ct.customerEmail ?? "");
  const [phone, setPhone] = useState(ct.customerPhone ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOpen(false);
    setQ("");
    setResults(null);
  }, [ct.id]);
  useEffect(() => {
    setEmail(ct.customerEmail ?? "");
    setPhone(ct.customerPhone ?? "");
  }, [ct.customerEmail, ct.customerPhone]);
  // Debounced: one read-only search per pause in typing.
  useEffect(() => {
    if (!open || q.trim().length < 2) return setResults(null);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/inbox/booking-customers?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((d: { customers?: BookingCustomer[] }) => setResults(d.customers ?? []))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, open]);

  async function save(body: { customerEmail?: string | null; customerPhone?: string | null }) {
    setBusy(true);
    try {
      const res = await fetch(`/api/inbox/contacts/${ct.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return void toast.error(data.error ?? "Couldn't link the customer");
      setOpen(false);
      setQ("");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5 text-[11px]">
      {[["Email", ct.customerEmail], ["Phone", ct.customerPhone]].map(([k, v]) => (
        <div key={k} className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2 border-b border-line pb-1">
          <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted">{k}</span>
          <span className={cn("truncate", !v && "text-muted")}>{v ?? "—"}</span>
        </div>
      ))}
      {canEdit && suggestions.length > 0 && (
        <div className="rounded-md bg-info/10 p-2 text-[10.5px] text-info">
          <div className="mb-1">Found in the chat:</div>
          <div className="flex flex-wrap gap-1">
            {suggestions.map((v) => (
              <button key={v} onClick={() => { setOpen(true); setQ(v); }} className="rounded border border-info/40 bg-panel px-1.5 py-0.5 font-medium">
                {v}
              </button>
            ))}
          </div>
        </div>
      )}
      {canEdit && !open && (
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-info">
          <Link2 className="h-3 w-3" /> {linked ? "Change linked customer" : "Link customer"}
        </button>
      )}
      {open && (
        <div className="space-y-2 rounded-md border border-line p-2">
          <label className="flex items-center gap-1 rounded-md border border-line px-2">
            <Search className="h-3.5 w-3.5 text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bookings: name, email, phone, ref" className="w-full bg-transparent py-1 text-xs outline-none" />
          </label>
          {results !== null && (
            results.length === 0 ? (
              <p className="text-xs text-muted">No booking customer matches. Enter their details below instead.</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto">
                {results.map((r) => (
                  <li key={r.clientEmail}>
                    <button
                      disabled={busy}
                      onClick={() => save({ customerEmail: r.clientEmail, customerPhone: r.clientPhone || null })}
                      className="w-full rounded px-2 py-1 text-left text-xs hover:bg-panel2 disabled:opacity-50"
                    >
                      <div className="font-medium">{r.clientName}</div>
                      <div className="truncate text-muted">{r.clientEmail} · {r.clientPhone}</div>
                      <div className="text-muted">{r.bookingCount} booking{r.bookingCount === 1 ? "" : "s"} · last {formatInTimeZone(new Date(r.lastSessionDate), "Asia/Manila", "MMM d, yyyy")} ({r.lastReferenceCode})</div>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({ customerEmail: email, customerPhone: phone });
            }}
            className="space-y-1 border-t border-line pt-2"
          >
            <p className="text-[10.5px] text-muted">Or enter what they gave in the chat:</p>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" className="w-full rounded-md border border-line bg-transparent px-2 py-1 text-xs outline-none" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone, e.g. 0917 123 4567" className="w-full rounded-md border border-line bg-transparent px-2 py-1 text-xs outline-none" />
            <div className="flex gap-2">
              <button disabled={busy} className="rounded-md bg-ink px-2 py-1 text-xs font-medium text-white disabled:opacity-50">Save</button>
              <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted underline">Cancel</button>
              {linked && (
                <button type="button" disabled={busy} onClick={() => save({ customerEmail: null, customerPhone: null })} className="ml-auto text-xs text-danger underline">Unlink</button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

const STATUS_CHIP: Record<string, [string, string]> = {
  pending_verification: ["Pending", "bg-accent/15 text-accent"],
  confirmed: ["Confirmed", "bg-ok/15 text-ok"],
  completed: ["Done", "bg-ok/15 text-ok"],
  no_show: ["No-show", "bg-danger/15 text-danger"],
  cancelled: ["Cancelled", "bg-line text-muted"],
  rejected: ["Rejected", "bg-line text-muted"],
  expired: ["Expired", "bg-line text-muted"],
};
const METHOD: Record<string, string> = { booking_link: "link", meta_referral: "from ad", auto_match: "matched", manual: "manual" };

/** One line per booking, newest first; the chat's own booking outlined; totals underneath. */
export function BookingHistory({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { conversation: c, bookings } = detail;
  const ct = c.contact;
  const { referrals, attributions } = detail.attribution;
  const attributionFor = new Map(attributions.map((a) => [a.bookingId, a]));
  const [openId, setOpenId] = useState<string | null>(null);
  const current = detail.bookingLink?.booking?.id ?? null;
  const live = bookings.filter((b) => !["cancelled", "rejected", "expired"].includes(b.status));
  const lifetime = live.reduce((n, b) => n + Number(b.totalAmount), 0);
  const paid = live.reduce((n, b) => n + Number(b.amountPaid), 0);
  const first = bookings.length ? bookings.reduce((m, b) => (b.createdAt < m ? b.createdAt : m), bookings[0].createdAt) : null;

  return (
    <section className="rounded-2xl border border-line bg-panel2 p-3">
      <div className="flex items-center gap-2">
        <span className="lbl">Booking history</span>
        <span className="ml-auto rounded-full bg-line px-1.5 py-px font-mono text-[9.5px]">{bookings.length}{bookings.length === 10 ? "+" : ""}</span>
      </div>
      {bookings.length === 0 ? (
        <p className="mt-1.5 text-[11px] text-muted">{ct.customerEmail || ct.customerPhone ? "No bookings yet · new customer" : "No bookings found · link the customer below"}</p>
      ) : (
        <>
          <ul className="mt-2 space-y-1.5">
            {bookings.map((b) => {
              const at = attributionFor.get(b.id);
              const [label, tone] = STATUS_CHIP[b.status] ?? [b.status, "bg-line text-muted"];
              const partPaid = Number(b.amountPaid) > 0 && Number(b.amountPaid) < Number(b.totalAmount) && b.status !== "completed";
              const open = openId === b.id;
              return (
                <li key={b.id} className={cn("overflow-hidden rounded-[10px] border bg-panel", b.id === current ? "border-ok" : "border-line")}>
                  <button onClick={() => setOpenId(open ? null : b.id)} className="grid w-full grid-cols-[3px_minmax(0,1fr)_auto] items-center gap-2.5 py-1.5 pr-2.5 text-left">
                    <i className={cn("self-stretch rounded-r", b.id === current ? "bg-ok" : "bg-line")} />
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-1.5">
                        <b className="truncate text-[12px]">{b.packageName}</b>
                        <span className="shrink-0 font-mono text-[9.5px] text-muted">{b.referenceCode}</span>
                      </span>
                      <span className="block truncate text-[10.5px] text-muted">
                        {formatInTimeZone(new Date(b.sessionDate), "Asia/Manila", "MMM d, yyyy")}
                        {b.id === current ? " · this chat" : ""}
                        {at ? ` · ${METHOD[at.method] ?? at.method}` : ""}
                      </span>
                    </span>
                    <span className="text-right">
                      <b className="num block text-[11.5px]">{formatPeso(b.totalAmount)}</b>
                      <span className={cn("mt-0.5 inline-block rounded-full px-1.5 py-[2px] font-mono text-[8.5px] font-semibold uppercase tracking-[0.08em]", partPaid ? "bg-accent/15 text-accent" : tone)}>
                        {partPaid ? "Deposit" : label}
                      </span>
                    </span>
                  </button>
                  {open && (
                    <div className="animate-rise-in space-y-1 border-t border-line px-2.5 py-2 text-[10.5px]">
                      <div className="flex justify-between text-muted"><span>Paid</span><span className="num text-ink">{formatPeso(b.amountPaid)} of {formatPeso(b.totalAmount)}</span></div>
                      <AttributionControl conversationId={c.id} bookingId={b.id} current={at ?? null} hasAd={referrals.some((r) => r.adId && new Date(r.receivedAt) <= new Date(b.createdAt))} onChanged={onChanged} />
                      {BOOKING_APP && <a href={`${BOOKING_APP}/admin/bookings/${b.referenceCode}`} target="_blank" rel="noreferrer" className="inline-block font-semibold text-info">Open in booking app ↗</a>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex gap-3.5 font-mono text-[9.5px] uppercase tracking-[0.05em] text-muted">
            <span>Lifetime <b className="num text-[11px] normal-case text-ink">{formatPeso(lifetime)}</b></span>
            <span>Paid <b className="num text-[11px] normal-case text-ink">{formatPeso(paid)}</b></span>
            {first && <span>Since <b className="text-[11px] normal-case text-ink">{formatInTimeZone(new Date(first), "Asia/Manila", "MMM yyyy")}</b></span>}
          </div>
        </>
      )}
    </section>
  );
}

/** Customer details, then activity and privacy, as compact folded rows at the bottom of the panel. */
export function ContactSidebar({ detail, onChanged, onDeleted }: { detail: Detail; onChanged: () => void; onDeleted: () => void }) {
  const { data: session } = useSession();
  const canManage = session?.user.permissions.includes("inbox.manage_settings") ?? false;
  const c = detail.conversation;
  const ct = c.contact;
  const [open, setOpen] = useState<"customer" | "activity" | null>(null);
  const row = (key: "customer" | "activity", label: string, aside: string, body: React.ReactNode) => (
    <section className="rounded-2xl border border-line bg-panel2">
      <button onClick={() => setOpen(open === key ? null : key)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        <span className="lbl">{label}</span>
        <span className="truncate text-[11px] text-muted">{aside}</span>
        <span className={cn("ml-auto text-muted transition-transform", open === key && "rotate-180")}>⌄</span>
      </button>
      {open === key && <div className="animate-rise-in px-3 pb-3">{body}</div>}
    </section>
  );

  return (
    <div className="space-y-2.5">
      {row("customer", "Customer", ct.customerEmail ?? ct.customerPhone ?? "Not linked", <LinkCustomer detail={detail} onChanged={onChanged} />)}
      {row(
        "activity",
        "Activity",
        c.events.length ? `${c.events.length} event${c.events.length === 1 ? "" : "s"}` : "None yet",
        <>
          {c.events.length === 0 ? (
            <p className="text-[10.5px] text-muted">No staff actions yet.</p>
          ) : (
            <ul className="space-y-1">
              {c.events.map((e) => (
                <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-[11px] leading-snug">
                  <span>{eventLabel(e, detail.staffNames)}{e.actorName ? <span className="text-muted"> · {e.actorName}</span> : null}</span>
                  <span className="font-mono text-[10px] text-muted">{formatInTimeZone(new Date(e.createdAt), "Asia/Manila", "MMM d, h:mm a")}</span>
                </li>
              ))}
            </ul>
          )}
          {canManage && (
            <div className="mt-2.5 border-t border-line pt-2">
              <DeleteCustomerData contactId={ct.id} onDeleted={onDeleted} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
