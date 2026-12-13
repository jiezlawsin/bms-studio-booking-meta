import type { Session } from "next-auth";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { errorText, logError } from "@/lib/logger";
import { broadcastInbox } from "@/lib/realtime";
import { metaConfig } from "@/lib/meta/config";
import { GraphApiError, graphRequest } from "@/lib/meta/graph-client";
import { visibilityWhere } from "./queries";
import { slaOnHumanReply } from "@/lib/sla/record";
import { applyLeadTrigger, mentionsBookingLink } from "@/lib/leads/server";
import { isTransientSendError, nextSendAttemptAt, replyMode, sendApiFields } from "./reply-window";

export const MAX_REPLY_LENGTH = 2000; // Messenger's text limit

export type SendResult =
  | { ok: true; messageId: string; status: "sent" | "queued" | "failed"; error?: string }
  | { ok: false; status: number; error: string };

export const actorName = (s: Session) => s.user.name ?? s.user.email ?? "Staff";

/**
 * Staff reply from the inbox. The message row is written first (status `queued`) so nothing is
 * lost if the Send API call fails; `clientId` makes a double-submitted Send a no-op. An
 * unassigned conversation is assigned to whoever replies first.
 */
export async function sendReply(session: Session, conversationId: string, text: string, clientId: string): Promise<SendResult> {
  const body = text.trim();
  if (!body) return { ok: false, status: 400, error: "Message is empty" };
  if (body.length > MAX_REPLY_LENGTH) return { ok: false, status: 400, error: `Messages are limited to ${MAX_REPLY_LENGTH} characters` };

  const already = await prisma.message.findUnique({ where: { clientId } });
  if (already) return { ok: true, messageId: already.id, status: already.deliveryStatus === "failed" ? "failed" : already.deliveryStatus === "queued" ? "queued" : "sent" };

  const conversation = await prisma.conversation.findFirst({ where: { AND: [{ id: conversationId }, visibilityWhere(session)] } });
  if (!conversation) return { ok: false, status: 404, error: "Conversation not found" };
  if (replyMode(conversation.lastCustomerMessageAt).kind === "closed") {
    return { ok: false, status: 409, error: "Meta only allows replies within 7 days of the customer's last message" };
  }

  const now = new Date();
  const message = await prisma.$transaction(async (tx) => {
    const m = await tx.message.create({
      data: {
        conversationId,
        direction: "outbound",
        sender: "staff",
        sentByUserId: session.user.id,
        text: body,
        sentAt: now,
        deliveryStatus: "queued",
        clientId,
        // Safety net: if this request dies before the first attempt finishes, the cron picks it up.
        nextSendAt: new Date(now.getTime() + 60_000),
      },
    });
    const data: Prisma.ConversationUpdateInput = { lastMessageAt: now, lastMessagePreview: body.slice(0, 200), unreadCount: 0 };
    if (!conversation.assignedUserId) {
      data.assignedUserId = session.user.id;
      await tx.conversationEvent.create({
        data: { conversationId, type: "assigned", actorUserId: session.user.id, actorName: actorName(session), before: { assignedUserId: null }, after: { assignedUserId: session.user.id, reason: "first reply" } },
      });
    }
    await tx.conversation.update({ where: { id: conversationId }, data });
    return m;
  });

  if (mentionsBookingLink(body, conversation.bookingRef)) await applyLeadTrigger(conversationId, { kind: "booking_link_sent" });

  const status = await attemptSend(message.id);
  const after = await prisma.message.findUnique({ where: { id: message.id }, select: { errorMessage: true } });
  return { ok: true, messageId: message.id, status, error: after?.errorMessage ?? undefined };
}

/**
 * One Send API attempt for a queued message. Transient failures are rescheduled for the retry
 * cron; permanent ones (window closed, user unavailable, missing permission) fail at once so
 * staff see them. Safe to call repeatedly.
 */
export async function attemptSend(messageId: string): Promise<"sent" | "queued" | "failed"> {
  const m = await prisma.message.findUnique({
    where: { id: messageId },
    include: { conversation: { include: { contact: true } } },
  });
  if (!m || m.deliveryStatus !== "queued" || m.direction !== "outbound") return "sent";
  const c = m.conversation;
  const attempts = m.sendAttempts + 1;

  const fields = sendApiFields(replyMode(c.lastCustomerMessageAt));
  if (!fields) {
    await markFailed(m.id, attempts, "window_closed", "The 7-day reply window closed before this could be sent");
    return "failed";
  }
  if (!c.contact.platformUserId) {
    await markFailed(m.id, attempts, "no_recipient", "This chat has no Meta customer id to send to");
    return "failed";
  }
  const accountId = c.platform === "instagram" ? metaConfig.igAccountId() : metaConfig.pageId();

  try {
    const { data } = await graphRequest<{ message_id?: string }>(`${accountId}/messages`, {
      method: "POST",
      body: { recipient: { id: c.contact.platformUserId }, ...fields, message: { text: m.text } },
      maxRetries: 0, // retries are ours (rescheduled), so a slow Meta never holds the request
      timeoutMs: 8000,
    });
    await markSent(m.id, c.id, attempts, data.message_id ?? null, { sentAt: m.sentAt, userId: m.sentByUserId });
    await broadcastInbox({ type: "conversation_updated", conversationId: c.id, platform: c.platform, inbound: false });
    return "sent";
  } catch (e) {
    const status = e instanceof GraphApiError ? e.status : 0;
    const code = e instanceof GraphApiError ? e.code : undefined;
    const next = isTransientSendError(status, code) ? nextSendAttemptAt(attempts) : null;
    if (next) {
      await prisma.message.update({ where: { id: m.id }, data: { sendAttempts: attempts, nextSendAt: next, errorMessage: errorText(e) } });
      logError("reply send failed, will retry", e, { messageId: m.id, attempts });
      return "queued";
    }
    const transient = isTransientSendError(status, code);
    await markFailed(m.id, attempts, code ? String(code) : "error", transient ? `Meta didn't accept it after ${attempts} tries. Press Retry` : friendlySendError(e));
    logError("reply send failed", e, { messageId: m.id, attempts });
    await broadcastInbox({ type: "conversation_updated", conversationId: c.id, platform: c.platform, inbound: false });
    return "failed";
  }
}

/**
 * Stores Meta's message id. If Meta's echo of this send got here first, it created its own row
 * with the same mid; that duplicate is removed so the thread shows one message, attributed to
 * the staff member who sent it.
 */
async function markSent(id: string, conversationId: string, attempts: number, mid: string | null, reply: { sentAt: Date; userId: string | null }) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (mid) await tx.message.deleteMany({ where: { mid, id: { not: id } } });
    await tx.message.update({
      where: { id },
      data: { mid, deliveryStatus: "sent", sendAttempts: attempts, nextSendAt: null, errorCode: null, errorMessage: null, appId: metaConfig.appId() || null },
    });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastStaffReplyAt: now } });
    // The reply timer stops at the moment staff pressed Send, but only once Meta accepted it,
    // so a failed send never counts as a response.
    await slaOnHumanReply(tx, conversationId, { messageId: id, sentAt: reply.sentAt, responder: "staff", userId: reply.userId });
  });
}

async function markFailed(id: string, attempts: number, code: string, message: string) {
  await prisma.message.update({
    where: { id },
    data: { deliveryStatus: "failed", sendAttempts: attempts, nextSendAt: null, errorCode: code, errorMessage: message.slice(0, 500) },
  });
}

function friendlySendError(e: unknown): string {
  if (!(e instanceof GraphApiError)) return "Couldn't reach Meta. Try again.";
  if (e.code === 10 || e.subcode === 2018278) return "Outside Meta's reply window, or the Human Agent permission isn't approved yet";
  if (e.code === 551 || e.subcode === 1545041) return "This person isn't available on Messenger right now";
  if (e.code === 190) return "Meta token expired or invalid. Ask the owner to update META_SYSTEM_USER_TOKEN";
  if (e.code === 200) return "The app doesn't have permission to message this account yet";
  return e.message;
}

/** Staff pressed Retry on a failed message: queue it again and try once now. */
export async function retryFailed(session: Session, messageId: string): Promise<SendResult> {
  const m = await prisma.message.findFirst({
    where: { id: messageId, deliveryStatus: "failed", direction: "outbound", sender: "staff", conversation: visibilityWhere(session) },
  });
  if (!m) return { ok: false, status: 404, error: "Message not found" };
  await prisma.message.update({ where: { id: m.id }, data: { deliveryStatus: "queued", sendAttempts: 0, errorCode: null, errorMessage: null } });
  const status = await attemptSend(m.id);
  const after = await prisma.message.findUnique({ where: { id: m.id }, select: { errorMessage: true } });
  return { ok: true, messageId: m.id, status, error: after?.errorMessage ?? undefined };
}

/** Retry pass for the cron. Usually an indexed query that returns nothing. */
export async function sendDueReplies(limit = 20): Promise<{ sent: number }> {
  const due = await prisma.message.findMany({
    where: { deliveryStatus: "queued", direction: "outbound", nextSendAt: { lte: new Date() } },
    orderBy: { sentAt: "asc" },
    take: limit,
    select: { id: true },
  });
  for (const { id } of due) await attemptSend(id).catch((e) => logError("send retry crashed", e, { id }));
  return { sent: due.length };
}
