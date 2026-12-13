import type { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { contactsWithBookings, listActiveStaff } from "@/lib/booking-read";

export const STATUS_FILTERS = ["open", "pending", "resolved", "all"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** Staff without inbox.view_all see conversations assigned to them plus unassigned ones. */
/** Chats with a Meta customer id. Leads added by hand in the studio app's side panel have none, can't be replied to here, and stay out of the inbox. */
const META_CHAT: Prisma.ConversationWhereInput = { contact: { platformUserId: { not: null } } };

export function visibilityWhere(session: Session): Prisma.ConversationWhereInput {
  if (session.user.permissions.includes("inbox.view_all")) return META_CHAT;
  return { AND: [META_CHAT, { OR: [{ assignedUserId: session.user.id }, { assignedUserId: null }] }] };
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
      p.cursor ? { lastMessageAt: { lt: new Date(p.cursor) } } : {},
    ],
  };
  const [rows, staff] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 40,
      include: {
        contact: { select: { id: true, name: true, username: true, profilePicUrl: true, customerEmail: true, customerPhone: true } },
        tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
      },
    }),
    listActiveStaff(),
  ]);
  // One small query per page for the "Booked" marker; skipped when no contact on the page is linked.
  const booked = await contactsWithBookings(rows.map((r) => r.contact)).catch(() => new Set<string>());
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
      contact: { id: c.contact.id, name: c.contact.name, username: c.contact.username, profilePicUrl: c.contact.profilePicUrl },
      linked: !!(c.contact.customerEmail || c.contact.customerPhone),
      hasBookings: booked.has(c.contact.id),
      tags: c.tags.map((t) => t.tag),
      leadStage: c.leadStage,
      leadStageBy: c.leadStageBy,
      leadPriority: c.leadPriority,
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
