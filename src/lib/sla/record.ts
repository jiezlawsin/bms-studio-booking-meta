import type { Conversation, Prisma } from "@prisma/client";
import { planClose, planCustomerMessage } from "./engine";
import { loadSlaConfig } from "./settings";

/**
 * Database side of the SLA engine. Every function runs inside the caller's transaction, so the
 * message row and its SLA effect are written together.
 */

/** A customer message: opens an obligation unless one is already open. Call with the conversation as it was BEFORE this message changed its status. */
export async function slaOnCustomerMessage(
  tx: Prisma.TransactionClient,
  conversation: Conversation,
  message: { id: string; sentAt: Date },
): Promise<void> {
  if (conversation.isImported) return;
  const open = await tx.slaObligation.findFirst({ where: { conversationId: conversation.id, closedAt: null }, select: { id: true } });
  const cfg = open ? null : await loadSlaConfig(tx);
  if (!cfg) return;
  const plan = planCustomerMessage({
    at: message.sentAt,
    cfg,
    currentCycle: conversation.slaCycle,
    conversationWasResolved: conversation.status === "resolved",
    hasOpenObligation: false,
    lastHumanReplyAt: conversation.lastStaffReplyAt,
  });
  if (!plan) return;
  await tx.slaObligation.create({
    data: {
      conversationId: conversation.id,
      kind: plan.kind,
      cycle: plan.cycle,
      openedAt: message.sentAt,
      openedByMessageId: message.id,
      targetSeconds: plan.targetSeconds,
      dueAt: plan.dueAt,
      warnAt: plan.warnAt,
      assignedUserIdAtOpen: conversation.assignedUserId,
    },
  });
  await tx.conversation.update({
    where: { id: conversation.id },
    data: { slaCycle: plan.cycle, slaDueAt: plan.dueAt, slaWarnAt: plan.warnAt },
  });
}

/** A human reply (staff in this app, or Business Suite): closes the open obligation, if any. */
export async function slaOnHumanReply(
  tx: Prisma.TransactionClient,
  conversationId: string,
  reply: { messageId: string; sentAt: Date; responder: "staff" | "business_suite"; userId: string | null },
): Promise<void> {
  const open = await tx.slaObligation.findFirst({
    where: { conversationId, closedAt: null, openedAt: { lte: reply.sentAt } },
    orderBy: { openedAt: "asc" },
  });
  if (!open) return;
  const [cfg, conversation] = await Promise.all([
    loadSlaConfig(tx),
    tx.conversation.findUnique({ where: { id: conversationId }, select: { assignedUserId: true } }),
  ]);
  const close = planClose({ openedAt: open.openedAt, dueAt: open.dueAt, closedAt: reply.sentAt, hours: cfg.chatHours });
  await tx.slaObligation.update({
    where: { id: open.id },
    data: {
      closedAt: reply.sentAt,
      closeReason: "reply",
      closedByMessageId: reply.messageId,
      responder: reply.responder,
      respondingUserId: reply.userId,
      assignedUserIdAtClose: conversation?.assignedUserId ?? null,
      ...close,
    },
  });
  await tx.conversation.update({ where: { id: conversationId }, data: { slaDueAt: null, slaWarnAt: null } });
}

/** Staff resolved the chat without replying (e.g. the customer just said thanks): close the wait so it stops counting down. */
export async function slaOnResolved(tx: Prisma.TransactionClient, conversationId: string, at: Date): Promise<void> {
  const open = await tx.slaObligation.findFirst({ where: { conversationId, closedAt: null } });
  if (!open) return;
  const [cfg, conversation] = await Promise.all([
    loadSlaConfig(tx),
    tx.conversation.findUnique({ where: { id: conversationId }, select: { assignedUserId: true } }),
  ]);
  const close = planClose({ openedAt: open.openedAt, dueAt: open.dueAt, closedAt: at, hours: cfg.chatHours });
  await tx.slaObligation.update({
    where: { id: open.id },
    data: { closedAt: at, closeReason: "resolved", assignedUserIdAtClose: conversation?.assignedUserId ?? null, ...close },
  });
  await tx.conversation.update({ where: { id: conversationId }, data: { slaDueAt: null, slaWarnAt: null } });
}
