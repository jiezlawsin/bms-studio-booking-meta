import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Link2, Megaphone, Search } from "lucide-react";
import { cn, formatPeso, fullTime } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { BookingCustomer, Detail } from "./types";
import { Avatar, PlatformBadge, PriorityBadge, STATUS_STYLE, StageChip, TagChip } from "./bits";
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

function StageEditor({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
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
        <span className="text-xs text-stone-500">since {fullTime(c.leadStageAt)}</span>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={c.leadStage}
          disabled={busy}
          onChange={(e) => {
            const s = e.target.value as LeadStage;
            void save(s === "lost" ? { stage: s, lostReason: reason } : { stage: s });
          }}
          className="min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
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
            className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
            aria-label="Lost reason"
          >
            {LOST_REASONS.map((r) => <option key={r} value={r}>{LOST_REASON_LABEL[r]}</option>)}
          </select>
        )}
      </div>
      {c.leadStageBy === "staff" ? (
        <p className="text-xs text-stone-500">
          Set by staff, so it won&apos;t change by itself (a booking still moves it to Booked).{" "}
          <button disabled={busy} onClick={() => void save({ auto: true })} className="text-orange-700 underline dark:text-orange-400">Back to automatic</button>
        </p>
      ) : (
        <p className="text-xs text-stone-500">Moves by itself from messages, the booking link and bookings.</p>
      )}
    </div>
  );
}

function TagEditor({ detail, onChanged }: { detail: Detail; onChanged: () => void }) {
  const { data: session } = useSession();
  const canEdit = session?.user.permissions.includes("inbox.reply") ?? false;
  const [busy, setBusy] = useState(false);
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

  if (!detail.allTags.length) return <p className="text-stone-500">No tags yet.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {detail.allTags.map((t) => {
        const on = current.has(t.id);
        return canEdit ? (
          <button key={t.id} disabled={busy} onClick={() => toggle(t.id)} className={cn("rounded transition", on ? "" : "opacity-40 hover:opacity-80")} title={on ? `Remove ${t.name}` : `Add ${t.name}`}>
            <TagChip name={(on ? "✓ " : "+ ") + t.name} color={t.color} />
          </button>
        ) : on ? (
          <TagChip key={t.id} name={t.name} color={t.color} />
        ) : null;
      })}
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
    <div className="space-y-2 rounded-md border border-red-300 p-2 text-xs dark:border-red-900">
      <p>This permanently deletes this customer&apos;s conversation, messages, photos, notes and tags. Bookings are not affected.</p>
      <div className="flex gap-2">
        <button disabled={busy} onClick={run} className="rounded bg-red-600 px-2 py-1 font-medium text-white disabled:opacity-60">Delete permanently</button>
        <button onClick={() => setArmed(false)} className="rounded px-2 py-1">Cancel</button>
      </div>
    </div>
  ) : (
    <button onClick={() => setArmed(true)} className="text-xs text-red-600 underline">Delete customer data (on request)</button>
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
        <span className={cn("rounded px-1.5 py-0.5 font-medium", current.method === "meta_referral" ? "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" : current.method === "booking_link" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300")} title={current.reason ?? undefined}>
          {current.method === "meta_referral" ? "From ad (verified)" : current.method === "booking_link" ? (current.lastTouchAdId ? "Booking link · from ad" : "Booking link (verified)") : "Manual"}
        </span>
        <span className="truncate text-stone-500">by {current.byUserName ?? "staff"}</span>
        {canEdit && <button disabled={busy} onClick={() => send("DELETE")} className="ml-auto text-stone-500 underline">Remove</button>}
      </div>
    );
  }
  if (!canEdit) return null;
  if (asking) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void send("POST", { bookingId, reason }); }} className="mt-1 space-y-1">
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why is this booking from this chat?" className="w-full rounded-md border border-stone-300 bg-transparent px-2 py-1 text-xs outline-none dark:border-stone-700" />
        <div className="flex gap-2 text-xs">
          <button disabled={busy || !reason.trim()} className="rounded-md bg-stone-900 px-2 py-0.5 font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900">Attribute</button>
          <button type="button" onClick={() => setAsking(false)} className="text-stone-500 underline">Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <button disabled={busy} onClick={() => (hasAd ? send("POST", { bookingId }) : setAsking(true))} className="mt-1 text-xs font-medium text-stone-700 underline disabled:opacity-50 dark:text-stone-300">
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
    <div className="space-y-1">
      <div className="flex justify-between gap-2"><span className="text-stone-500">Email</span><span className="truncate">{ct.customerEmail ?? "Not linked"}</span></div>
      <div className="flex justify-between gap-2"><span className="text-stone-500">Phone</span><span>{ct.customerPhone ?? "Not linked"}</span></div>
      {canEdit && suggestions.length > 0 && (
        <div className="rounded-md bg-sky-50 p-2 text-xs text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          <div className="mb-1">Found in the chat. Check it against bookings:</div>
          <div className="flex flex-wrap gap-1">
            {suggestions.map((v) => (
              <button key={v} onClick={() => { setOpen(true); setQ(v); }} className="rounded border border-sky-300 bg-white px-1.5 py-0.5 font-medium dark:border-sky-800 dark:bg-sky-900">
                {v}
              </button>
            ))}
          </div>
        </div>
      )}
      {canEdit && !open && (
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 underline dark:text-stone-300">
          <Link2 className="h-3 w-3" /> {linked ? "Change linked customer" : "Link customer"}
        </button>
      )}
      {open && (
        <div className="space-y-2 rounded-md border border-stone-200 p-2 dark:border-stone-800">
          <label className="flex items-center gap-1 rounded-md border border-stone-300 px-2 dark:border-stone-700">
            <Search className="h-3.5 w-3.5 text-stone-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bookings: name, email, phone, ref" className="w-full bg-transparent py-1 text-xs outline-none" />
          </label>
          {results !== null && (
            results.length === 0 ? (
              <p className="text-xs text-stone-500">No booking customer matches. Enter their details below instead.</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto">
                {results.map((r) => (
                  <li key={r.clientEmail}>
                    <button
                      disabled={busy}
                      onClick={() => save({ customerEmail: r.clientEmail, customerPhone: r.clientPhone || null })}
                      className="w-full rounded px-2 py-1 text-left text-xs hover:bg-stone-100 disabled:opacity-50 dark:hover:bg-stone-800"
                    >
                      <div className="font-medium">{r.clientName}</div>
                      <div className="truncate text-stone-500">{r.clientEmail} · {r.clientPhone}</div>
                      <div className="text-stone-500">{r.bookingCount} booking{r.bookingCount === 1 ? "" : "s"} · last {formatInTimeZone(new Date(r.lastSessionDate), "Asia/Manila", "MMM d, yyyy")} ({r.lastReferenceCode})</div>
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
            className="space-y-1 border-t border-stone-100 pt-2 dark:border-stone-800"
          >
            <p className="text-xs text-stone-500">Or enter what the customer gave in the chat:</p>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" className="w-full rounded-md border border-stone-300 bg-transparent px-2 py-1 text-xs outline-none dark:border-stone-700" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone, e.g. 0917 123 4567" className="w-full rounded-md border border-stone-300 bg-transparent px-2 py-1 text-xs outline-none dark:border-stone-700" />
            <div className="flex gap-2">
              <button disabled={busy} className="rounded-md bg-stone-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900">Save</button>
              <button type="button" onClick={() => setOpen(false)} className="text-xs text-stone-500 underline">Cancel</button>
              {linked && (
                <button type="button" disabled={busy} onClick={() => save({ customerEmail: null, customerPhone: null })} className="ml-auto text-xs text-red-600 underline">Unlink</button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function ContactSidebar({ detail, onChanged, onDeleted }: { detail: Detail; onChanged: () => void; onDeleted: () => void }) {
  const { data: session } = useSession();
  const canManage = session?.user.permissions.includes("inbox.manage_settings") ?? false;
  const { conversation: c, bookings } = detail;
  const ct = c.contact;
  const name = ct.name ?? (ct.username ? `@${ct.username}` : "Unknown customer");
  const { referrals, attributions } = detail.attribution;
  const attributionFor = new Map(attributions.map((a) => [a.bookingId, a]));

  return (
    <div className="space-y-5 p-4 text-sm">
      <div className="flex flex-col items-center gap-2 text-center">
        <Avatar name={name} src={ct.profilePicUrl} size={56} />
        <div className="font-medium">{name}</div>
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <PlatformBadge platform={c.platform} />
          {ct.username && <span>@{ct.username}</span>}
        </div>
        <span className={cn("rounded px-2 py-0.5 text-xs font-medium capitalize", STATUS_STYLE[c.status])}>{c.status}</span>
      </div>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Lead stage</h3>
        <StageEditor detail={detail} onChanged={onChanged} />
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Tags</h3>
        <TagEditor detail={detail} onChanged={onChanged} />
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Customer details</h3>
        <LinkCustomer detail={detail} onChanged={onChanged} />
        <div className="mt-1 flex justify-between gap-2"><span className="text-stone-500">First message</span><span>{fullTime(c.createdAt)}</span></div>
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Source</h3>
        {referrals.length ? (
          <ul className="space-y-1">
            {referrals.map((r) => (
              <li key={r.id} className="flex items-start gap-2 rounded-md bg-orange-50 p-2 text-orange-900 dark:bg-orange-950 dark:text-orange-100">
                <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate">{r.source === "ADS" ? r.adName ?? "Meta ad" : r.source ?? "Link"}{r.ref ? ` (${r.ref})` : ""}</div>
                  {r.campaignName && <div className="truncate text-xs">{r.campaignName}</div>}
                  <div className="text-xs opacity-70">{fullTime(r.receivedAt)}{r.adId && !r.adName ? ` · Ad ID ${r.adId}` : ""}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-stone-500">Direct message (no ad data from Meta)</p>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Bookings{bookings.length ? ` (${bookings.length}${bookings.length === 10 ? "+" : ""})` : ""}</h3>
        {bookings.length === 0 ? (
          <p className="text-stone-500">{ct.customerEmail || ct.customerPhone ? "No bookings with these details yet." : "Link the customer above to see their bookings."}</p>
        ) : (
          <ul className="space-y-2">
            {bookings.map((b) => (
              <li key={b.id} className="rounded-md border border-stone-200 p-2 dark:border-stone-800">
                <a href={`${BOOKING_APP}/admin/bookings/${b.referenceCode}`} target="_blank" rel="noreferrer" className="font-medium underline">{b.referenceCode}</a>
                <div className="text-xs text-stone-500">{b.packageName} · {formatInTimeZone(new Date(b.sessionDate), "Asia/Manila", "MMM d, yyyy")} · {b.status}</div>
                <div className="text-xs">{formatPeso(b.amountPaid)} paid of {formatPeso(b.totalAmount)}</div>
                <AttributionControl conversationId={c.id} bookingId={b.id} current={attributionFor.get(b.id) ?? null} hasAd={referrals.some((r) => r.adId && new Date(r.receivedAt) <= new Date(b.createdAt))} onChanged={onChanged} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Activity</h3>
        {c.events.length === 0 ? (
          <p className="text-stone-500">No staff actions yet.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {c.events.map((e) => (
              <li key={e.id} className="flex justify-between gap-2">
                <span>{eventLabel(e, detail.staffNames)}{e.actorName ? ` · ${e.actorName}` : ""}</span>
                <span className="shrink-0 text-stone-500">{fullTime(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {canManage && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Privacy</h3>
          <DeleteCustomerData contactId={ct.id} onDeleted={onDeleted} />
        </section>
      )}
    </div>
  );
}
