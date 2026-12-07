import type { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { contactsWithBookings, listActiveStaff } from "@/lib/booking-read";
import { parseLeadFields } from "@/lib/leads/fields";
import { manilaDay } from "@/lib/leads/follow-ups";

/** Short lead line for cards: "Duo · 2 pax" (the date shows as its own chip). */
function leadSummary(raw: unknown): string | null {
  const f = parseLeadFields(raw).fields;
  const parts = [f.package?.value, f.date?.kind ? null : f.date?.value, f.people?.value ? `${f.people.value} pax` : null].filter((x) => x && x.trim());
  return parts.length ? parts.join(" · ") : null;
}

function sourceLine(r: { source: string | null; adId: string | null; adTitle: string | null } | undefined, adNames: Map<string, string>): { kind: "ad" | "link" | "organic"; label: string } {
  if (!r) return { kind: "organic", label: "Direct message" };
  if (r.adId || r.source === "ADS") return { kind: "ad", label: (r.adId && adNames.get(r.adId)) || r.adTitle || "Meta ad" };
  return { kind: "link", label: r.source ? r.source.toLowerCase().replace(/_/g, " ") : "Link" };
}

export const STATUS_FILTERS = ["open", "pending", "resolved", "all"] as const;

/**
 * Operational quick filters (jiez, 3 Dec 2026). Each works on chats that aren't resolved.
 * reply = customer is waiting for us; overdue = past the reply target (an SLA breach); soon = in
 * the warning window; customer = we replied last, so the reply clock is paused; followup = an
 * automatic or staff follow-up is due; repeat = a past customer (booked before this inquiry);
 * today = preferred shoot date is today and not booked (resolved chats included).
 */
export const OPS = ["reply", "overdue", "soon", "mine", "unassigned", "hot", "link", "customer", "followup", "today", "repeat"] as const;
export type Op = (typeof OPS)[number];

export function opWhere(op: Op, userId: string, now: Date): Prisma.ConversationWhereInput {
  const active: Prisma.ConversationWhereInput = { status: { not: "resolved" } };
  switch (op) {
    case "reply":
      return { ...active, slaDueAt: { not: null } };
    case "overdue":
      return { ...active, slaDueAt: { lte: now } };
    case "soon":
      return { ...active, slaDueAt: { gt: now }, slaWarnAt: { lte: now } };
    case "mine":
      return { ...active, assignedUserId: userId };
    case "unassigned":
      return { ...active, assignedUserId: null };
    case "hot":
      return { ...active, leadPriority: "hot" };
    case "link":
      return { ...active, leadStage: "link_sent" };
    case "customer":
      return { ...active, slaDueAt: null, lastStaffReplyAt: { not: null }, leadStage: { notIn: ["booked", "lost"] } };
    case "followup":
      return { ...active, followUpAt: { lte: now } };
    case "repeat":
      return { ...active, customerType: "repeat" };
    case "today":
      return { prefDateKind: "day", prefDate: new Date(`${manilaDay(now)}T00:00:00Z`), leadStage: { notIn: ["booked", "lost"] } };
  }
}

/** Counts for every quick filter in one round trip (small indexed table). */
export async function opCounts(session: Session, now = new Date()): Promise<Record<Op, number>> {
  const vis = visibilityWhere(session);
  const counts = await prisma.$transaction(OPS.map((op) => prisma.conversation.count({ where: { AND: [vis, opWhere(op, session.user.id, now)] } })));
  return Object.fromEntries(OPS.map((op, i) => [op, counts[i]])) as Record<Op, number>;
}
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** Staff without inbox.view_all see conversations assigned to them plus unassigned ones. */
export function visibilityWhere(session: Session): Prisma.ConversationWhereInput {
  if (session.user.permissions.includes("inbox.view_all")) return {};
  return { OR: [{ assignedUserId: session.user.id }, { assignedUserId: null }] };
}

export interface ListParams {
  status: StatusFilter;
  platform?: "messenger" | "instagram";
  mine?: boolean;
  unassigned?: boolean;
  q?: string;
  tagId?: string;
  /** waiting = a customer is waiting for a reply; overdue = and the reply target has passed */
  sla?: "waiting" | "overdue";
  /** Lead stage (src/lib/leads/stages.ts). */
  stage?: string;
  /** hot | warm | cold; "followup" = hot or warm and not booked. */
  priority?: "hot" | "warm" | "cold" | "followup";
  /** Quick filter (see OPS). */
  op?: Op;
  cursor?: string; // ISO lastMessageAt of the last row seen
}

export async function listConversations(session: Session, p: ListParams) {
  const where: Prisma.ConversationWhereInput = {
    AND: [
      visibilityWhere(session),
      p.status === "all" ? {} : { status: p.status },
      p.platform ? { platform: p.platform } : {},
      p.mine ? { assignedUserId: session.user.id } : {},
      p.unassigned ? { assignedUserId: null } : {},
      p.q
        ? {
            OR: [
              { contact: { name: { contains: p.q, mode: "insensitive" } } },
              { contact: { username: { contains: p.q, mode: "insensitive" } } },
              { contact: { customerEmail: { contains: p.q, mode: "insensitive" } } },
              { contact: { customerPhone: { contains: p.q } } },
              { lastMessagePreview: { contains: p.q, mode: "insensitive" } },
            ],
          }
        : {},
      p.tagId ? { tags: { some: { tagId: p.tagId } } } : {},
      p.sla === "waiting" ? { slaDueAt: { not: null } } : p.sla === "overdue" ? { slaDueAt: { lte: new Date() } } : {},
      p.stage ? { leadStage: p.stage } : {},
      p.priority === "followup" ? { leadPriority: { in: ["hot", "warm"] } } : p.priority ? { leadPriority: p.priority } : {},
      p.op ? opWhere(p.op, session.user.id, new Date()) : {},
      p.cursor ? { lastMessageAt: { lt: new Date(p.cursor) } } : {},
    ],
  };
  const [rows, staff] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 40,
      include: {
        contact: { select: { id: true, name: true, username: true, profilePicUrl: true, photoPath: true, customerEmail: true, customerPhone: true } },
        tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
      },
    }),
    listActiveStaff(),
  ]);
  // One small query per page for the "Booked" marker; skipped when no contact on the page is linked.
  // One more for each chat's latest ad (the source line on the card).
  const [booked, refs] = await Promise.all([
    contactsWithBookings(rows.map((r) => r.contact)).catch(() => new Set<string>()),
    rows.length
      ? prisma.metaReferral.findMany({
          where: { contactId: { in: rows.map((r) => r.contactId) } },
          orderBy: { receivedAt: "desc" },
          distinct: ["contactId"],
          select: { contactId: true, source: true, adId: true, adTitle: true },
        })
      : [],
  ]);
  const adIds = Array.from(new Set(refs.map((r) => r.adId).filter((x): x is string => !!x)));
  const adNames = new Map(adIds.length ? (await prisma.metaAd.findMany({ where: { id: { in: adIds } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]) : []);
  const refBy = new Map(refs.map((r) => [r.contactId, r]));
  const names = new Map(staff.map((s) => [s.id, s.name ?? s.email]));
  return {
    conversations: rows.map((c) => ({
      id: c.id,
      platform: c.platform,
      status: c.status,
      unreadCount: c.unreadCount,
      lastMessageAt: c.lastMessageAt,
      lastMessagePreview: c.lastMessagePreview,
      lastCustomerMessageAt: c.lastCustomerMessageAt,
      lastStaffReplyAt: c.lastStaffReplyAt,
      slaDueAt: c.slaDueAt,
      slaWarnAt: c.slaWarnAt,
      assignedUserId: c.assignedUserId,
      assignedUserName: c.assignedUserId ? names.get(c.assignedUserId) ?? "Unknown user" : null,
      contact: { id: c.contact.id, name: c.contact.name, username: c.contact.username, profilePicUrl: c.contact.profilePicUrl, hasPhoto: !!(c.contact.photoPath || c.contact.profilePicUrl) },
      linked: !!(c.contact.customerEmail || c.contact.customerPhone),
      hasBookings: booked.has(c.contact.id),
      tags: c.tags.map((t) => t.tag),
      leadStage: c.leadStage,
      leadStageBy: c.leadStageBy,
      leadPriority: c.leadPriority,
      followUpAt: c.followUpAt,
      customerType: c.customerType,
      pastBookings: Array.isArray(c.customerPast) ? c.customerPast.length : 0,
      lead: leadSummary(c.leadFields),
      prefDate: c.prefDate ? c.prefDate.toISOString().slice(0, 10) : null,
      prefDateKind: c.prefDateKind,
      prefDateLabel: parseLeadFields(c.leadFields).fields.date?.value ?? null,
      visitPlan: c.visitPlan,
      source: sourceLine(refBy.get(c.contactId), adNames),
    })),
    nextCursor: rows.length === 40 ? rows[rows.length - 1].lastMessageAt.toISOString() : null,
  };
}

export async function getConversation(session: Session, id: string) {
  const conversation = await prisma.conversation.findFirst({
    where: { AND: [{ id }, visibilityWhere(session)] },
    include: {
      contact: true,
      messages: { orderBy: { sentAt: "desc" }, take: 200, include: { attachments: true } },
      events: { orderBy: { createdAt: "desc" }, take: 50 },
      notes: { orderBy: { createdAt: "asc" }, take: 200 },
      tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
    },
  });
  if (!conversation) return null;
  return { ...conversation, messages: conversation.messages.reverse(), tags: conversation.tags.map((t) => t.tag) };
}

/** Meta's standard messaging window: replies allowed until 24h after the customer's last message. */
export function replyWindowEndsAt(lastCustomerMessageAt: Date | null): Date | null {
  return lastCustomerMessageAt ? new Date(lastCustomerMessageAt.getTime() + 24 * 3600_000) : null;
}
