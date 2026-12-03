import type { Session } from "next-auth";
import type { ConversationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { broadcastInbox } from "@/lib/realtime";
import { findStaffById } from "@/lib/booking-read";
import { visibilityWhere } from "./queries";
import { actorName } from "./send";
import { slaOnResolved } from "@/lib/sla/record";

type ActionResult = { ok: true } | { ok: false; status: number; error: string };

const notFound: ActionResult = { ok: false, status: 404, error: "Conversation not found" };

async function visible(session: Session, id: string) {
  return prisma.conversation.findFirst({ where: { AND: [{ id }, visibilityWhere(session)] } });
}

async function notify(conversationId: string, platform: string) {
  await broadcastInbox({ type: "conversation_updated", conversationId, platform, inbound: false });
}

/** Assign to an active staff member, or unassign with null. Every change is audited. */
export async function assignConversation(session: Session, id: string, assignedUserId: string | null): Promise<ActionResult> {
  const c = await visible(session, id);
  if (!c) return notFound;
  if (c.assignedUserId === assignedUserId) return { ok: true };
  if (assignedUserId) {
    const staff = await findStaffById(assignedUserId);
    if (!staff || staff.status !== "active") return { ok: false, status: 400, error: "That staff member isn't active" };
  }
  await prisma.$transaction([
    prisma.conversation.update({ where: { id }, data: { assignedUserId } }),
    prisma.conversationEvent.create({
      data: { conversationId: id, type: "assigned", actorUserId: session.user.id, actorName: actorName(session), before: { assignedUserId: c.assignedUserId }, after: { assignedUserId } },
    }),
  ]);
  await notify(id, c.platform);
  return { ok: true };
}

export async function setConversationStatus(session: Session, id: string, status: ConversationStatus): Promise<ActionResult> {
  const c = await visible(session, id);
  if (!c) return notFound;
  if (c.status === status) return { ok: true };
  await prisma.$transaction(async (tx) => {
    await tx.conversation.update({ where: { id }, data: { status, ...(status === "resolved" ? { unreadCount: 0 } : {}) } });
    await tx.conversationEvent.create({
      data: { conversationId: id, type: "status_changed", actorUserId: session.user.id, actorName: actorName(session), before: { status: c.status }, after: { status } },
    });
    // Resolving stops the reply timer; the next customer message starts a new SLA cycle.
    if (status === "resolved") await slaOnResolved(tx, id, new Date());
  });
  await notify(id, c.platform);
  return { ok: true };
}

export const MAX_NOTE_LENGTH = 4000;

/** Internal note. Stored only here; there is no code path that sends a note to Meta. */
export async function addNote(session: Session, id: string, body: string): Promise<ActionResult> {
  const text = body.trim();
  if (!text) return { ok: false, status: 400, error: "Note is empty" };
  if (text.length > MAX_NOTE_LENGTH) return { ok: false, status: 400, error: `Notes are limited to ${MAX_NOTE_LENGTH} characters` };
  const c = await visible(session, id);
  if (!c) return notFound;
  await prisma.$transaction([
    prisma.conversationNote.create({ data: { conversationId: id, authorUserId: session.user.id, authorName: actorName(session), body: text } }),
    prisma.conversationEvent.create({ data: { conversationId: id, type: "note_added", actorUserId: session.user.id, actorName: actorName(session) } }),
  ]);
  await notify(id, c.platform);
  return { ok: true };
}

/** Replaces the conversation's tags with `tagIds`; the audit event lists names added and removed. */
export async function setConversationTags(session: Session, id: string, tagIds: string[]): Promise<ActionResult> {
  const c = await visible(session, id);
  if (!c) return notFound;
  const wanted = Array.from(new Set(tagIds));
  const [existing, found] = await Promise.all([
    prisma.conversationTag.findMany({ where: { conversationId: id }, select: { tagId: true } }),
    prisma.tag.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }),
  ]);
  if (found.length !== wanted.length) return { ok: false, status: 400, error: "Unknown tag" };
  const have = new Set(existing.map((t) => t.tagId));
  const add = wanted.filter((t) => !have.has(t));
  const remove = Array.from(have).filter((t) => !wanted.includes(t));
  if (!add.length && !remove.length) return { ok: true };
  const names = new Map((await prisma.tag.findMany({ where: { id: { in: [...add, ...remove] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const nameOf = (t: string) => names.get(t) ?? t;
  await prisma.$transaction([
    prisma.conversationTag.deleteMany({ where: { conversationId: id, tagId: { in: remove } } }),
    prisma.conversationTag.createMany({ data: add.map((tagId) => ({ conversationId: id, tagId, addedByUserId: session.user.id })), skipDuplicates: true }),
    prisma.conversationEvent.create({
      data: {
        conversationId: id,
        type: "tagged",
        actorUserId: session.user.id,
        actorName: actorName(session),
        before: { removed: remove.map(nameOf) },
        after: { added: add.map(nameOf) },
      },
    }),
  ]);
  await notify(id, c.platform);
  return { ok: true };
}

export { TAG_COLORS } from "./tag-colors";
