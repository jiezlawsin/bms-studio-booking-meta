import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { countedBookingsFor } from "@/lib/booking-read";
import { normalizeEmail, phoneKey } from "@/lib/inbox/customer-link";
import { classifyCustomer, inquiryStart, nameKey, typedContacts, type PastBooking } from "./customer-type";

/** Stored on conversations.customerPast: what the lead panel shows. No email or phone. */
export interface PastBookingBrief {
  id: string;
  at: string;
  name: string | null;
  pkg: string | null;
  paid: number;
}

const BATCH = 100;

/** Chats whose customer type is due: never checked, or a customer wrote since the last check. */
async function dueIds(limit: number): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM meta.conversations
    WHERE "customerTypeBy" = 'auto'
      AND ("customerCheckedAt" IS NULL OR "lastCustomerMessageAt" > "customerCheckedAt")
    ORDER BY "lastMessageAt" DESC
    LIMIT ${limit}`;
  return rows.map((r) => r.id);
}

/** Marks chats for a refresh on the next cron run (after a booking tie or untie). */
export async function customerTypeDue(conversationIds: string[]): Promise<void> {
  if (!conversationIds.length) return;
  await prisma.conversation.updateMany({ where: { id: { in: conversationIds } }, data: { customerCheckedAt: null } });
}

/**
 * Works out new / repeat / maybe for a batch of chats (given ids, else the due ones). Per batch:
 * 3 small reads in this schema, one bookings-view read for tied bookings, one counted-bookings scan,
 * then one update per chat. Staff-set types are left alone. Returns how many changed.
 */
export async function refreshCustomerTypes(ids?: string[], now = new Date()): Promise<{ checked: number; changed: number }> {
  const target = ids ?? (await dueIds(BATCH));
  if (!target.length) return { checked: 0, changed: 0 };
  const convs = await prisma.conversation.findMany({
    where: { id: { in: target }, customerTypeBy: "auto" },
    select: { id: true, createdAt: true, customerType: true, customerPast: true, customerMaybeDismissed: true, contact: { select: { name: true, customerEmail: true, customerPhone: true } } },
  });
  if (!convs.length) return { checked: 0, changed: 0 };
  const convIds = convs.map((c) => c.id);
  const [messages, ties] = await Promise.all([
    prisma.message.findMany({ where: { conversationId: { in: convIds }, sender: "customer" }, select: { conversationId: true, sentAt: true, text: true } }),
    prisma.bookingAttribution.findMany({ where: { conversationId: { in: convIds } }, select: { conversationId: true, bookingId: true } }),
  ]);
  const tied = await bookingContacts(ties.map((t) => t.bookingId));

  const inputs = convs.map((c) => {
    const msgs = messages.filter((m) => m.conversationId === c.id);
    const typed = typedContacts(msgs.map((m) => m.text ?? "").filter(Boolean));
    const myTies = ties.filter((t) => t.conversationId === c.id).map((t) => tied.get(t.bookingId)).filter((x): x is { email: string | null; phone: string | null } => !!x);
    return {
      c,
      input: {
        inquiryStart: inquiryStart(msgs.map((m) => m.sentAt), c.createdAt),
        knownEmails: [c.contact.customerEmail, ...myTies.map((t) => t.email)].filter((x): x is string => !!x),
        knownPhones: [c.contact.customerPhone, ...myTies.map((t) => t.phone)].filter((x): x is string => !!x),
        typedEmails: typed.emails,
        typedPhones: typed.phones,
        contactName: c.contact.name,
        maybeDismissed: c.customerMaybeDismissed,
      },
    };
  });

  const emails = new Set<string>();
  const phones = new Set<string>();
  const names = new Set<string>();
  for (const { input } of inputs) {
    [...input.knownEmails, ...input.typedEmails].forEach((e) => { const k = normalizeEmail(e); if (k) emails.add(k); });
    [...input.knownPhones, ...input.typedPhones].forEach((p) => { const k = phoneKey(p); if (k) phones.add(k); });
    const n = nameKey(input.contactName);
    if (n) names.add(n);
  }
  const bookings: PastBooking[] = await countedBookingsFor(Array.from(emails), Array.from(phones), Array.from(names));

  let changed = 0;
  for (const { c, input } of inputs) {
    const r = classifyCustomer({ ...input, bookings });
    const past: PastBookingBrief[] = r.past.map((b) => ({ id: b.id, at: b.createdAt.toISOString(), name: b.clientName, pkg: b.packageName, paid: b.paid }));
    const same = r.type === c.customerType && JSON.stringify(past) === JSON.stringify(c.customerPast ?? []);
    if (!same) changed++;
    await prisma.conversation.update({
      where: { id: c.id },
      data: { ...(same ? {} : { customerType: r.type, customerPast: past.length ? (past as unknown as Prisma.InputJsonValue) : Prisma.DbNull }), customerCheckedAt: now },
    });
  }
  return { checked: convs.length, changed };
}

async function bookingContacts(ids: string[]): Promise<Map<string, { email: string | null; phone: string | null }>> {
  if (!ids.length) return new Map();
  const rows = await prisma.$queryRaw<Array<{ id: string; clientEmail: string | null; clientPhone: string | null }>>`
    SELECT id, "clientEmail", "clientPhone" FROM meta.booking_bookings WHERE id = ANY(${ids}::text[])`;
  return new Map(rows.map((r) => [r.id, { email: r.clientEmail, phone: r.clientPhone }]));
}


export const CUSTOMER_ACTIONS = ["auto", "new", "repeat", "confirm", "dismiss"] as const;
export type CustomerAction = (typeof CUSTOMER_ACTIONS)[number];

/**
 * Staff changes from the lead panel. new/repeat = set by hand (refreshes leave it alone); auto =
 * back to automatic; confirm = "Same person" on a name match: links that booking's email/phone to
 * the contact (only fields that are empty); dismiss = "Not them". Audited on the conversation.
 */
export async function setCustomerType(
  conversationId: string,
  action: CustomerAction,
  actor: { id: string; name: string | null },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { id: true, contactId: true, customerType: true, customerPast: true, contact: { select: { customerEmail: true, customerPhone: true } } } });
  if (!conv) return { ok: false, status: 404, error: "Conversation not found" };
  const before = { type: conv.customerType };
  if (action === "new" || action === "repeat") {
    await prisma.conversation.update({ where: { id: conversationId }, data: { customerType: action, customerTypeBy: "staff", customerCheckedAt: new Date() } });
  } else if (action === "auto" || action === "dismiss") {
    await prisma.conversation.update({ where: { id: conversationId }, data: { customerTypeBy: "auto", ...(action === "dismiss" ? { customerMaybeDismissed: true } : {}) } });
    await refreshCustomerTypes([conversationId]);
  } else {
    const past = (Array.isArray(conv.customerPast) ? conv.customerPast : []) as unknown as PastBookingBrief[];
    if (conv.customerType !== "maybe" || !past.length) return { ok: false, status: 400, error: "Nothing to confirm" };
    const b = (await bookingContacts([past[past.length - 1].id])).get(past[past.length - 1].id);
    const fill: { customerEmail?: string; customerPhone?: string } = {};
    const email = normalizeEmail(b?.email);
    const digits = phoneKey(b?.phone);
    if (!conv.contact.customerEmail && email) fill.customerEmail = email;
    if (!conv.contact.customerPhone && digits && digits.length === 10) fill.customerPhone = "0" + digits;
    if (!Object.keys(fill).length) return { ok: false, status: 400, error: "That booking has no email or phone to link" };
    await prisma.metaContact.update({ where: { id: conv.contactId }, data: fill });
    await prisma.conversation.update({ where: { id: conversationId }, data: { customerTypeBy: "auto" } });
    await refreshCustomerTypes([conversationId]);
  }
  const after = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { customerType: true } });
  await prisma.conversationEvent.create({
    data: { conversationId, type: "customer_type", actorUserId: actor.id, actorName: actor.name, before, after: { action, type: after?.customerType ?? null } },
  });
  return { ok: true };
}
