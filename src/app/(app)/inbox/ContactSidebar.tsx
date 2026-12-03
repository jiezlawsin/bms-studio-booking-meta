import { useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Megaphone } from "lucide-react";
import { cn, formatPeso, fullTime } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { Detail } from "./types";
import { Avatar, PlatformBadge, STATUS_STYLE, TagChip } from "./bits";

const BOOKING_APP = process.env.NEXT_PUBLIC_BOOKING_APP_URL ?? "";

function eventLabel(e: Detail["conversation"]["events"][number], names: Record<string, string>): string {
  const after = (e.after ?? {}) as Record<string, unknown>;
  const before = (e.before ?? {}) as Record<string, unknown>;
  if (e.type === "assigned") {
    const to = typeof after.assignedUserId === "string" ? names[after.assignedUserId] ?? "someone" : null;
    return to ? `Assigned to ${to}${after.reason === "first reply" ? " (first reply)" : ""}` : "Unassigned";
  }
  if (e.type === "status_changed" && typeof after.status === "string") return `Marked ${after.status}`;
  if (e.type === "tagged") {
    const added = (after.added as string[] | undefined) ?? [];
    const removed = (before.removed as string[] | undefined) ?? [];
    return [added.length ? `Tagged ${added.join(", ")}` : "", removed.length ? `Removed ${removed.join(", ")}` : ""].filter(Boolean).join(" · ") || "Tags changed";
  }
  return EVENT_LABEL[e.type] ?? e.type;
}

const EVENT_LABEL: Record<string, string> = {
  reopened: "Reopened by a new customer message",
  status_changed: "Status changed",
  assigned: "Assigned",
  note_added: "Note added",
  tagged: "Tags changed",
};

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

export function ContactSidebar({ detail, onChanged, onDeleted }: { detail: Detail; onChanged: () => void; onDeleted: () => void }) {
  const { data: session } = useSession();
  const canManage = session?.user.permissions.includes("inbox.manage_settings") ?? false;
  const { conversation: c, bookings } = detail;
  const ct = c.contact;
  const name = ct.name ?? (ct.username ? `@${ct.username}` : "Unknown customer");
  const firstReferral = c.messages.find((m) => m.metadata?.referral)?.metadata?.referral;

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
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Tags</h3>
        <TagEditor detail={detail} onChanged={onChanged} />
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Customer details</h3>
        <dl className="space-y-1">
          <div className="flex justify-between gap-2"><dt className="text-stone-500">Email</dt><dd className="truncate">{ct.customerEmail ?? "Not linked"}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-stone-500">Phone</dt><dd>{ct.customerPhone ?? "Not linked"}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-stone-500">First message</dt><dd>{fullTime(c.createdAt)}</dd></div>
        </dl>
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Source</h3>
        {firstReferral ? (
          <div className="flex items-start gap-2 rounded-md bg-orange-50 p-2 text-orange-900 dark:bg-orange-950 dark:text-orange-100">
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div>{firstReferral.source === "ADS" ? "Meta ad" : firstReferral.source ?? "Link"}</div>
              {firstReferral.adTitle && <div className="text-xs">{firstReferral.adTitle}</div>}
              {firstReferral.adId && <div className="text-xs opacity-70">Ad ID {firstReferral.adId}</div>}
            </div>
          </div>
        ) : (
          <p className="text-stone-500">Direct message (no ad data from Meta)</p>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Bookings</h3>
        {bookings.length === 0 ? (
          <p className="text-stone-500">{ct.customerEmail || ct.customerPhone ? "No bookings with these details." : "Link an email or phone to see bookings (coming next)."}</p>
        ) : (
          <ul className="space-y-2">
            {bookings.map((b) => (
              <li key={b.id} className="rounded-md border border-stone-200 p-2 dark:border-stone-800">
                <a href={`${BOOKING_APP}/admin/bookings/${b.referenceCode}`} target="_blank" rel="noreferrer" className="font-medium underline">{b.referenceCode}</a>
                <div className="text-xs text-stone-500">{b.packageName} · {formatInTimeZone(new Date(b.sessionDate), "Asia/Manila", "MMM d, yyyy")} · {b.status}</div>
                <div className="text-xs">{formatPeso(b.amountPaid)} paid of {formatPeso(b.totalAmount)}</div>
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
