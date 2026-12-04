import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { normalizeEmail, phoneKey, searchTerms } from "./inbox/customer-link";

/**
 * Read-only access to studio-booking data, through the views created by
 * docs/database-setup.sql. The meta_app role can only SELECT these views; there is no code path
 * here (or anywhere in this app) that writes to the booking app's tables.
 */

export interface StaffAuthRow {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  passwordHash: string | null;
  status: string;
  roleId: string;
  roleName: string;
  sessionMaxAgeSeconds: number | null;
}

export async function findStaffForLogin(email: string): Promise<StaffAuthRow | null> {
  const rows = await prisma.$queryRaw<StaffAuthRow[]>`
    SELECT id, email, name, "avatarUrl", "passwordHash", status, "roleId", "roleName", "sessionMaxAgeSeconds"
    FROM meta.booking_staff_auth WHERE lower(email) = lower(${email}) LIMIT 1`;
  return rows[0] ?? null;
}

export interface StaffRow {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  status: string;
  roleId: string;
}

export async function findStaffById(id: string): Promise<StaffRow | null> {
  const rows = await prisma.$queryRaw<StaffRow[]>`
    SELECT id, email, name, "avatarUrl", status, "roleId" FROM meta.booking_staff WHERE id = ${id} LIMIT 1`;
  return rows[0] ?? null;
}

export async function listActiveStaff(): Promise<StaffRow[]> {
  return prisma.$queryRaw<StaffRow[]>`
    SELECT id, email, name, "avatarUrl", status, "roleId" FROM meta.booking_staff
    WHERE status = 'active' ORDER BY coalesce(name, email)`;
}

export async function rolePermissions(roleId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ permission: string }[]>`
    SELECT permission FROM meta.booking_role_permissions WHERE "roleId" = ${roleId}`;
  return rows.map((r) => r.permission);
}

export interface BookingSummary {
  id: string;
  referenceCode: string;
  status: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  sessionDate: Date;
  startTime: Date;
  packageName: string;
  totalAmount: string;
  amountPaid: string;
  createdAt: Date;
}

/**
 * Bookings whose email or phone a staff member has confirmed for this contact, plus any booking
 * already tied to the chat (`tiedIds`, e.g. through its booking link under another email).
 */
export async function bookingsForContact(email: string | null, phone: string | null, tiedIds: string[] = []): Promise<BookingSummary[]> {
  const digits = phoneKey(phone);
  email = normalizeEmail(email);
  if (!email && !digits && !tiedIds.length) return [];
  return prisma.$queryRaw<BookingSummary[]>`
    SELECT id, "referenceCode", status, "clientName", "clientEmail", "clientPhone", "sessionDate", "startTime",
           "packageName", "totalAmount"::text AS "totalAmount", "amountPaid"::text AS "amountPaid", "createdAt"
    FROM meta.booking_bookings
    WHERE "isArchived" = false
      AND ((${email}::text IS NOT NULL AND lower("clientEmail") = lower(${email}))
        OR (${digits}::text IS NOT NULL AND right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) = ${digits})
        OR id = ANY(${tiedIds}::text[]))
    ORDER BY "sessionDate" DESC LIMIT 10`;
}

/** One booking, only if it matches the contact's confirmed email or phone (attribution guard). */
export async function bookingForContact(bookingId: string, email: string | null, phone: string | null): Promise<{ id: string; createdAt: Date; referenceCode: string } | null> {
  const digits = phoneKey(phone);
  email = normalizeEmail(email);
  if (!email && !digits) return null;
  const rows = await prisma.$queryRaw<{ id: string; createdAt: Date; referenceCode: string }[]>`
    SELECT id, "createdAt", "referenceCode" FROM meta.booking_bookings
    WHERE id = ${bookingId}
      AND ((${email}::text IS NOT NULL AND lower("clientEmail") = lower(${email}))
        OR (${digits}::text IS NOT NULL AND right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) = ${digits}))`;
  return rows[0] ?? null;
}

/** Received payments and refunds for a set of bookings (ROAS). */
export async function paymentsForBookings(ids: string[]): Promise<Array<{ bookingId: string; amount: number; isReceived: boolean; isRefund: boolean }>> {
  if (!ids.length) return [];
  const rows = await prisma.$queryRaw<Array<{ bookingId: string; amount: string; isReceived: boolean; isRefund: boolean }>>`
    SELECT "bookingId", amount::text AS amount, "isReceived", "isRefund" FROM meta.booking_payments WHERE "bookingId" = ANY(${ids})`;
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

/** Non-archived bookings created in a window, for the "unattributed" count. */
export async function bookingIdsCreatedBetween(from: Date, to: Date): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM meta.booking_bookings WHERE "isArchived" = false AND "createdAt" >= ${from} AND "createdAt" < ${to}`;
  return rows.map((r) => r.id);
}

export interface BookingCustomer {
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  bookingCount: number;
  lastSessionDate: Date;
  lastReferenceCode: string;
}

/**
 * Customer search for linking a chat: matches name, email, phone or booking reference and groups
 * bookings by email, newest first. One indexed-or-small scan of the bookings view per search;
 * the UI debounces typing, so this runs a few times per link at most.
 */
export async function searchBookingCustomers(raw: string): Promise<BookingCustomer[]> {
  const terms = searchTerms(raw);
  if (!terms) return [];
  const like = `%${terms.text.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const phoneMatch = terms.phone
    ? Prisma.sql`OR right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) = ${terms.phone}`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<(Omit<BookingCustomer, "bookingCount"> & { bookingCount: bigint })[]>`
    SELECT DISTINCT ON (lower("clientEmail"))
           "clientName", "clientEmail", "clientPhone", "sessionDate" AS "lastSessionDate", "referenceCode" AS "lastReferenceCode",
           count(*) OVER (PARTITION BY lower("clientEmail")) AS "bookingCount"
    FROM meta.booking_bookings
    WHERE "isArchived" = false
      AND (lower("clientName") LIKE ${like} OR lower("clientEmail") LIKE ${like} OR lower("referenceCode") LIKE ${like} ${phoneMatch})
    ORDER BY lower("clientEmail"), "sessionDate" DESC
    LIMIT 8`;
  return rows
    .map((r) => ({ ...r, bookingCount: Number(r.bookingCount) }))
    .sort((a, b) => new Date(b.lastSessionDate).getTime() - new Date(a.lastSessionDate).getTime());
}

/**
 * Which of these linked contacts have at least one booking, for the "Booked" marker in the list.
 * One query per list page; contacts without an email or phone are skipped without touching the DB.
 */
export async function contactsWithBookings(contacts: { id: string; customerEmail: string | null; customerPhone: string | null }[]): Promise<Set<string>> {
  const keyed = contacts
    .map((c) => ({ id: c.id, email: normalizeEmail(c.customerEmail), phone: phoneKey(c.customerPhone) }))
    .filter((c) => c.email || c.phone);
  if (!keyed.length) return new Set();
  const emails = Array.from(new Set(keyed.map((c) => c.email).filter((e): e is string => !!e)));
  const phones = Array.from(new Set(keyed.map((c) => c.phone).filter((p): p is string => !!p)));
  const rows = await prisma.$queryRaw<{ email: string | null; phone: string | null }[]>`
    SELECT DISTINCT lower("clientEmail") AS email, right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) AS phone
    FROM meta.booking_bookings
    WHERE "isArchived" = false
      AND (lower("clientEmail") = ANY(${emails}::text[]) OR right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) = ANY(${phones}::text[]))`;
  const hitEmails = new Set(rows.map((r) => r.email));
  const hitPhones = new Set(rows.map((r) => r.phone));
  return new Set(keyed.filter((c) => (c.email && hitEmails.has(c.email)) || (c.phone && hitPhones.has(c.phone))).map((c) => c.id));
}

/** Statuses that count as a real booking for marketing reports (not pending, rejected, cancelled or expired). */
export const COUNTED_BOOKING_STATUSES = ["confirmed", "completed", "no_show"];

export interface MonthlyBookingRow {
  month: string; // YYYY-MM, Manila time
  bookings: number;
  /** The customer's first counted booking ever (by email, else last 10 phone digits). */
  newCustomers: number;
  bookedValue: number;
  cancelled: number;
}

/**
 * Bookings per month since `from`, with new vs repeat customers. "New" looks at the customer's whole
 * history, not just the window. One scan of the bookings view; called once per Ads page view.
 */
export async function monthlyBookingStats(from: Date): Promise<MonthlyBookingRow[]> {
  const rows = await prisma.$queryRaw<Array<{ month: string; bookings: number; newCustomers: number; bookedValue: string | null; cancelled: number }>>`
    WITH b AS (
      SELECT status, "totalAmount", "createdAt",
             coalesce(nullif(lower(trim("clientEmail")), ''), nullif(right(regexp_replace("clientPhone", '\\D', '', 'g'), 10), ''), id) AS ckey
      FROM meta.booking_bookings WHERE "isArchived" = false
    ), counted AS (
      SELECT *, row_number() OVER (PARTITION BY ckey ORDER BY "createdAt") AS n
      FROM b WHERE status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])
    ), months AS (
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS month, 1 AS booking, (n = 1)::int AS is_new, "totalAmount" AS value, 0 AS cancelled
      FROM counted WHERE "createdAt" >= ${from}
      UNION ALL
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila', 'YYYY-MM'), 0, 0, 0, 1
      FROM b WHERE status::text = 'cancelled' AND "createdAt" >= ${from}
    )
    SELECT month, sum(booking)::int AS bookings, sum(is_new)::int AS "newCustomers", sum(value)::text AS "bookedValue", sum(cancelled)::int AS cancelled
    FROM months GROUP BY month ORDER BY month`;
  return rows.map((r) => ({ ...r, bookedValue: Number(r.bookedValue ?? 0) }));
}

/** Received payments minus refunds per month (by received date), for non-archived bookings. */
export async function monthlyPaidRevenue(from: Date): Promise<Array<{ month: string; paid: number }>> {
  const rows = await prisma.$queryRaw<Array<{ month: string; paid: string | null }>>`
    SELECT to_char((coalesce(p."receivedAt", p."createdAt") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS month,
           sum(CASE WHEN p."isRefund" THEN -abs(p.amount) ELSE p.amount END)::text AS paid
    FROM meta.booking_payments p JOIN meta.booking_bookings b ON b.id = p."bookingId"
    WHERE p."isReceived" = true AND b."isArchived" = false AND coalesce(p."receivedAt", p."createdAt") >= ${from}
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ month: r.month, paid: Math.round(Number(r.paid ?? 0) * 100) / 100 }));
}

export interface ChatRefBooking {
  id: string;
  chatRef: string;
  createdAt: Date;
  referenceCode: string;
  clientEmail: string;
  clientPhone: string;
}

/**
 * Recent bookings made through a chat booking link (bookings."chatRef") that aren't tied to a chat
 * yet. Needs the chatRef column in meta.booking_bookings (docs/sql/booking-chat-ref-view.sql).
 */
export async function unattributedChatRefBookings(since: Date, limit = 50): Promise<ChatRefBooking[]> {
  return prisma.$queryRaw<ChatRefBooking[]>`
    SELECT b.id, b."chatRef", b."createdAt", b."referenceCode", b."clientEmail", b."clientPhone"
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    WHERE b."chatRef" IS NOT NULL AND b."isArchived" = false AND b."createdAt" >= ${since} AND a.id IS NULL
    ORDER BY b."createdAt" ASC
    LIMIT ${limit}`;
}

export interface MatchableBooking {
  id: string;
  referenceCode: string;
  createdAt: Date;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
}

/**
 * Bookings with no chat tie that the match finder hasn't looked at yet, plus recent ones (made in
 * the last 3 days) last looked at over an hour ago, since their chat may still be arriving.
 * Rejected and expired bookings are skipped. Newest first.
 */
export async function bookingsToMatch(since: Date, limit: number): Promise<MatchableBooking[]> {
  return prisma.$queryRaw<MatchableBooking[]>`
    SELECT b.id, b."referenceCode", b."createdAt", b."clientName", b."clientEmail", b."clientPhone"
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    LEFT JOIN meta.booking_match_scans s ON s."bookingId" = b.id
    WHERE b."isArchived" = false AND a.id IS NULL AND b."createdAt" >= ${since}
      AND b.status::text NOT IN ('rejected', 'expired')
      AND (s."bookingId" IS NULL OR (b."createdAt" > now() - interval '3 days' AND s."scannedAt" < now() - interval '1 hour'))
    ORDER BY b."createdAt" DESC
    LIMIT ${limit}`;
}

/** The booking form's social media answers (meta.booking_social_handles). Empty if the view isn't there yet. */
export async function socialHandlesFor(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  try {
    const rows = await prisma.$queryRaw<{ bookingId: string; value: string }[]>`
      SELECT "bookingId", value FROM meta.booking_social_handles WHERE "bookingId" = ANY(${ids}::text[])`;
    for (const r of rows) out.set(r.bookingId, [...(out.get(r.bookingId) ?? []), r.value]);
  } catch {
    // view not created yet (docs/sql/booking-chat-ref-view.sql): no clue, matching still works
  }
  return out;
}

export interface BookingBrief {
  id: string;
  referenceCode: string;
  clientName: string;
  packageName: string;
  sessionDate: Date;
  createdAt: Date;
  totalAmount: string;
  status: string;
}

export async function bookingBriefs(ids: string[]): Promise<BookingBrief[]> {
  if (!ids.length) return [];
  return prisma.$queryRaw<BookingBrief[]>`
    SELECT id, "referenceCode", "clientName", "packageName", "sessionDate", "createdAt", "totalAmount"::text AS "totalAmount", status::text AS status
    FROM meta.booking_bookings WHERE id = ANY(${ids}::text[])`;
}

let packageCache: { at: number; names: string[] } | null = null;

/**
 * Package names customers book (for reading "Duo", "Family Plus" etc. out of chats). One small
 * DISTINCT read of the bookings view per hour per server instance.
 */
export async function listPackageNames(): Promise<string[]> {
  if (packageCache && Date.now() - packageCache.at < 3600_000) return packageCache.names;
  const rows = await prisma.$queryRaw<{ name: string }[]>`
    SELECT DISTINCT "packageName" AS name FROM meta.booking_bookings
    WHERE "isArchived" = false AND "packageName" IS NOT NULL AND "createdAt" > now() - interval '365 days'
    LIMIT 200`;
  packageCache = { at: Date.now(), names: rows.map((r) => r.name).filter(Boolean) };
  return packageCache.names;
}

export interface CountedBookingRow {
  id: string;
  createdAt: Date;
  clientName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  packageName: string | null;
  paid: number;
}

/**
 * Counted bookings (confirmed / completed / no-show, not archived) by any of these emails, phone
 * keys (last 10 digits) or lower-cased single-spaced names, with net paid. For new vs repeat
 * customers; one scan of the bookings view per batch of chats.
 */
export async function countedBookingsFor(emails: string[], phones: string[], names: string[]): Promise<CountedBookingRow[]> {
  if (!emails.length && !phones.length && !names.length) return [];
  const rows = await prisma.$queryRaw<Array<Omit<CountedBookingRow, "paid"> & { paid: string | null }>>`
    SELECT b.id, b."createdAt", b."clientName", b."clientEmail", b."clientPhone", b."packageName",
           (SELECT sum(CASE WHEN p."isRefund" THEN -abs(p.amount) ELSE p.amount END)
              FROM meta.booking_payments p WHERE p."bookingId" = b.id AND p."isReceived" = true)::text AS paid
    FROM meta.booking_bookings b
    WHERE b."isArchived" = false AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])
      AND (lower(trim(b."clientEmail")) = ANY(${emails}::text[])
        OR right(regexp_replace(b."clientPhone", '\\D', '', 'g'), 10) = ANY(${phones}::text[])
        OR lower(regexp_replace(trim(b."clientName"), '\\s+', ' ', 'g')) = ANY(${names}::text[]))
    ORDER BY b."createdAt"
    LIMIT 2000`;
  return rows.map((r) => ({ ...r, paid: Math.round(Number(r.paid ?? 0) * 100) / 100 }));
}

/**
 * For each booking id: "repeat" when the same customer (email, else last 10 phone digits) had an
 * earlier counted booking, else "new". One scan of the bookings view; Ads page only.
 */
export async function bookingCustomerTypes(ids: string[]): Promise<Map<string, "new" | "repeat">> {
  if (!ids.length) return new Map();
  const rows = await prisma.$queryRaw<Array<{ id: string; repeat: boolean }>>`
    WITH b AS (
      SELECT id, status, "createdAt",
             coalesce(nullif(lower(trim("clientEmail")), ''), nullif(right(regexp_replace("clientPhone", '\\D', '', 'g'), 10), ''), id) AS ckey
      FROM meta.booking_bookings WHERE "isArchived" = false
    ), mine AS (SELECT id, ckey, "createdAt" FROM b WHERE id = ANY(${ids}::text[]))
    SELECT m.id, EXISTS (
      SELECT 1 FROM b WHERE b.ckey = m.ckey AND b.id <> m.id AND b."createdAt" < m."createdAt"
        AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])) AS repeat
    FROM mine m`;
  return new Map(rows.map((r) => [r.id, r.repeat ? "repeat" : "new"]));
}

export interface QueueBooking {
  id: string;
  referenceCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  packageName: string;
  sessionDate: Date;
  createdAt: Date;
  status: string;
  amountPaid: string;
}

const QUEUE_COLS = Prisma.sql`b.id, b."referenceCode", b."clientName", b."clientEmail", b."clientPhone", b."packageName", b."sessionDate", b."createdAt", b.status::text AS status, b."amountPaid"::text AS "amountPaid"`;

/**
 * Bookings that could belong to a booked chat: made in [from, to], not rejected/expired, not
 * tied to any chat yet, and sharing an email, phone, reference or name word with the chat.
 * One filtered scan of the bookings view per booked chat (at most 50 rows back).
 */
export async function bookingsForBookedChat(
  from: Date,
  to: Date,
  clues: { emails: string[]; phones: string[]; refWords: string[]; nameWords: string[] },
  linked: { email: string | null; phone: string | null },
): Promise<QueueBooking[]> {
  const emails = Array.from(new Set([...clues.emails, normalizeEmail(linked.email)].filter((e): e is string => !!e)));
  const phones = Array.from(new Set([...clues.phones, phoneKey(linked.phone)].filter((p): p is string => !!p)));
  if (!emails.length && !phones.length && !clues.refWords.length && !clues.nameWords.length) return [];
  return prisma.$queryRaw<QueueBooking[]>`
    SELECT ${QUEUE_COLS}
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    WHERE b."isArchived" = false AND a.id IS NULL AND b.status::text NOT IN ('rejected', 'expired')
      AND b."createdAt" >= ${from} AND b."createdAt" <= ${to}
      AND (lower(b."clientEmail") = ANY(${emails}::text[])
        OR right(regexp_replace(b."clientPhone", '\\D', '', 'g'), 10) = ANY(${phones}::text[])
        OR lower(b."referenceCode") = ANY(${clues.refWords}::text[])
        OR EXISTS (SELECT 1 FROM unnest(${clues.nameWords}::text[]) t WHERE position(t in lower(b."clientName")) > 0))
    ORDER BY b."createdAt" ASC
    LIMIT 50`;
}

/** Booking search on the Booking matches page (name, email, reference or phone), untied first. */
export async function searchBookings(raw: string): Promise<Array<QueueBooking & { tied: boolean }>> {
  const terms = searchTerms(raw);
  if (!terms) return [];
  const like = `%${terms.text.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const phoneMatch = terms.phone ? Prisma.sql`OR right(regexp_replace(b."clientPhone", '\\D', '', 'g'), 10) = ${terms.phone}` : Prisma.empty;
  return prisma.$queryRaw<Array<QueueBooking & { tied: boolean }>>`
    SELECT ${QUEUE_COLS}, (a.id IS NOT NULL) AS tied
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    WHERE b."isArchived" = false
      AND (lower(b."clientName") LIKE ${like} OR lower(b."clientEmail") LIKE ${like} OR lower(b."referenceCode") LIKE ${like} ${phoneMatch})
    ORDER BY (a.id IS NOT NULL), b."createdAt" DESC
    LIMIT 10`;
}

/**
 * "Bookings, no chat": counted bookings (confirmed, completed, no-show) made since `since` with
 * no chat tied and not marked as not from a chat. Newest first, plus the total count.
 */
export async function bookingsWithoutChat(since: Date, limit = 150): Promise<{ rows: QueueBooking[]; total: number }> {
  const where = Prisma.sql`
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    LEFT JOIN meta.booking_no_chat n ON n."bookingId" = b.id
    WHERE b."isArchived" = false AND a.id IS NULL AND n."bookingId" IS NULL
      AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[]) AND b."createdAt" >= ${since}`;
  const [rows, count] = await Promise.all([
    limit > 0 ? prisma.$queryRaw<QueueBooking[]>`SELECT ${QUEUE_COLS} ${where} ORDER BY b."createdAt" DESC LIMIT ${limit}` : Promise.resolve([] as QueueBooking[]),
    prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n ${where}`,
  ]);
  return { rows, total: Number(count[0]?.n ?? 0) };
}

/** Counted bookings made in [from, to) and how many have a chat tied / are marked not from a chat. */
export async function bookingChatCoverage(from: Date, to: Date): Promise<{ bookings: number; tied: number; noChat: number }> {
  const rows = await prisma.$queryRaw<{ bookings: bigint; tied: bigint; nochat: bigint }[]>`
    SELECT count(*) AS bookings, count(a.id) AS tied, count(n."bookingId") FILTER (WHERE a.id IS NULL) AS nochat
    FROM meta.booking_bookings b
    LEFT JOIN meta.booking_attributions a ON a."bookingId" = b.id
    LEFT JOIN meta.booking_no_chat n ON n."bookingId" = b.id
    WHERE b."isArchived" = false AND b.status::text = ANY(${COUNTED_BOOKING_STATUSES}::text[])
      AND b."createdAt" >= ${from} AND b."createdAt" < ${to}`;
  const r = rows[0];
  return { bookings: Number(r?.bookings ?? 0), tied: Number(r?.tied ?? 0), noChat: Number(r?.nochat ?? 0) };
}
