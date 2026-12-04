import { normalizeEmail, phoneKey } from "@/lib/inbox/customer-link";
import { INQUIRY_GAP_DAYS } from "@/lib/inbox/booking-progress";

/**
 * New vs repeat customers (design: https://claude.ai/artifact/Cf9RD4VMs9UpVBWn4gKqsY).
 *
 * - repeat: a counted booking (confirmed / completed / no-show) made before this chat's current
 *   inquiry started, matched by email or by the last 10 phone digits.
 * - new: we know who they are (linked email/phone, or a booking tied to the chat) and they had no
 *   earlier counted booking. A first booking made from this chat is "new".
 * - maybe: nothing confirmed, but the exact Facebook/Instagram name matches a past booking. Staff
 *   confirm ("Same person" links that booking's email/phone) or dismiss it. Not counted.
 * - null: not known yet.
 * An email or phone the customer typed in the chat that matches a past booking counts as repeat.
 * Staff can override (customerTypeBy = "staff"); automatic refreshes leave that alone.
 */
export type CustomerType = "new" | "repeat" | "maybe";

export interface PastBooking {
  id: string;
  createdAt: Date;
  clientName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  packageName: string | null;
  paid: number;
}

export interface CustomerTypeInput {
  /** When the current inquiry started (see inquiryStart). */
  inquiryStart: Date;
  /** Emails/phones staff linked, or from bookings tied to this chat. */
  knownEmails: string[];
  knownPhones: string[];
  /** Emails/phones the customer typed in their messages. */
  typedEmails: string[];
  typedPhones: string[];
  contactName: string | null;
  /** Counted bookings that share any of the above emails/phones or the exact name, any time. */
  bookings: PastBooking[];
  /** "Not them" was pressed for the name suggestion. */
  maybeDismissed: boolean;
}

export interface CustomerTypeResult {
  type: CustomerType | null;
  /** Earlier bookings behind "repeat" (or the name match behind "maybe"), oldest first. */
  past: PastBooking[];
}

/** Lower-cased, single-spaced name with at least two words (one word is too common to match). */
export function nameKey(name: string | null | undefined): string | null {
  const n = (name ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u00C0-\u024F\s'-]/g, " ").replace(/\s+/g, " ").trim();
  return n.split(" ").length >= 2 ? n : null;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
// PH mobiles: 09XXXXXXXXX, +63 9XX..., 639XX...; separators allowed.
const PHONE_RE = /(?:\+?63|0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}/g;

/** Emails and phone keys a customer typed in their messages. */
export function typedContacts(texts: string[]): { emails: string[]; phones: string[] } {
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const t of texts) {
    for (const m of t.match(EMAIL_RE) ?? []) emails.add(normalizeEmail(m)!);
    for (const m of t.match(PHONE_RE) ?? []) {
      const k = phoneKey(m);
      if (k) phones.add(k);
    }
  }
  return { emails: Array.from(emails), phones: Array.from(phones) };
}

/** Start of the current inquiry: the customer's first message after the last quiet gap. */
export function inquiryStart(customerTimes: Date[], fallback: Date, gapDays = INQUIRY_GAP_DAYS): Date {
  const ts = customerTimes.map((d) => d.getTime()).sort((a, b) => a - b);
  if (!ts.length) return fallback;
  let start = ts[0];
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] >= gapDays * 86_400_000) start = ts[i];
  return new Date(start);
}

function matches(b: PastBooking, emails: Set<string>, phones: Set<string>): boolean {
  const e = normalizeEmail(b.clientEmail);
  const p = phoneKey(b.clientPhone);
  return (!!e && emails.has(e)) || (!!p && phones.has(p));
}

export function classifyCustomer(input: CustomerTypeInput): CustomerTypeResult {
  const before = input.bookings.filter((b) => b.createdAt < input.inquiryStart).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const known = { emails: new Set(input.knownEmails.map(normalizeEmail).filter(Boolean) as string[]), phones: new Set(input.knownPhones.map(phoneKey).filter(Boolean) as string[]) };
  const typed = { emails: new Set(input.typedEmails.map(normalizeEmail).filter(Boolean) as string[]), phones: new Set(input.typedPhones.map(phoneKey).filter(Boolean) as string[]) };
  const isKnown = known.emails.size > 0 || known.phones.size > 0;

  const byKnown = before.filter((b) => matches(b, known.emails, known.phones));
  if (byKnown.length) return { type: "repeat", past: byKnown };
  const byTyped = before.filter((b) => matches(b, typed.emails, typed.phones));
  if (byTyped.length) return { type: "repeat", past: byTyped };
  if (isKnown) return { type: "new", past: [] };

  const key = nameKey(input.contactName);
  if (key && !input.maybeDismissed) {
    const byName = before.filter((b) => nameKey(b.clientName) === key);
    if (byName.length) return { type: "maybe", past: byName };
  }
  return { type: null, past: [] };
}
