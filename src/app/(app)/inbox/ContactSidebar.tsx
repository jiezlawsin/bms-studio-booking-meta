import { Megaphone } from "lucide-react";
import { cn, formatPeso, fullTime } from "@/lib/utils";
import { formatInTimeZone } from "date-fns-tz";
import type { Detail } from "./types";
import { Avatar, PlatformBadge, STATUS_STYLE } from "./bits";

const BOOKING_APP = process.env.NEXT_PUBLIC_BOOKING_APP_URL ?? "";

const EVENT_LABEL: Record<string, string> = {
  reopened: "Reopened by a new customer message",
  status_changed: "Status changed",
  assigned: "Assigned",
  note_added: "Note added",
  tagged: "Tags changed",
};

export function ContactSidebar({ detail }: { detail: Detail }) {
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
                <span>{EVENT_LABEL[e.type] ?? e.type}{e.actorName ? ` · ${e.actorName}` : ""}</span>
                <span className="shrink-0 text-stone-500">{fullTime(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
