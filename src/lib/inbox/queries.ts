import type { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { listActiveStaff } from "@/lib/booking-read";

export const STATUS_FILTERS = ["open", "pending", "resolved", "all"] as const;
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
              { lastMessagePreview: { contains: p.q, mode: "insensitive" } },
            ],
          }
        : {},
      p.tagId ? { tags: { some: { tagId: p.tagId } } } : {},
      p.cursor ? { lastMessageAt: { lt: new Date(p.cursor) } } : {},
    ],
  };
  const [rows, staff] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 40,
      include: {
        contact: { select: { id: true, name: true, username: true, profilePicUrl: true } },
        tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
      },
    }),
    listActiveStaff(),
  ]);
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
      assignedUserId: c.assignedUserId,
      assignedUserName: c.assignedUserId ? names.get(c.assignedUserId) ?? "Unknown user" : null,
      contact: c.contact,
      tags: c.tags.map((t) => t.tag),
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
