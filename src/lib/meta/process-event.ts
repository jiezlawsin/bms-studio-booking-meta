import { Prisma, type WebhookEvent } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { errorText, logError } from "@/lib/logger";
import { broadcastInbox } from "@/lib/realtime";
import { metaConfig } from "./config";
import { normalizeMessagingItem, previewText, type MessageEvent, type NormalizedEvent, type Platform, type Referral } from "./normalize";
import { classifySender } from "./sender";
import { nextAttemptAt } from "./retry";
import { refreshContactProfile } from "./profiles";
import { slaOnCustomerMessage, slaOnHumanReply } from "@/lib/sla/record";
import { applyLeadFacts, applyLeadTrigger, mentionsBookingLink } from "@/lib/leads/server";

/** Stored payload shape: one messaging item plus the envelope fields needed to re-normalize it. */
export interface StoredItem {
  object: "page" | "instagram";
  businessId: string;
  item: Record<string, unknown>;
}

const platformOf = (object: string): Platform => (object === "instagram" ? "instagram" : "messenger");

/** True when the event belongs to the configured Page / Instagram account (or none is configured yet). */
function isOurAccount(e: NormalizedEvent): boolean {
  const expected = e.platform === "messenger" ? metaConfig.pageId() : metaConfig.igAccountId();
  return !expected || expected === e.businessId;
}

interface Outcome {
  status: "processed" | "ignored";
  conversationId?: string;
  inbound?: boolean;
  contactIdToRefresh?: string;
}

async function upsertConversation(tx: Prisma.TransactionClient, e: NormalizedEvent, at: Date) {
  const contact = await tx.metaContact.upsert({
    where: { platform_platformUserId: { platform: e.platform, platformUserId: e.customerId } },
    create: { platform: e.platform, platformUserId: e.customerId },
    update: {},
  });
  const conversation = await tx.conversation.upsert({
    where: { platform_contactId: { platform: e.platform, contactId: contact.id } },
    create: { platform: e.platform, contactId: contact.id, lastMessageAt: at },
    update: {},
  });
  return { contact, conversation };
}

async function saveReferral(tx: Prisma.TransactionClient, platform: Platform, contactId: string, r: Referral, at: Date, messageId: string | null) {
  await tx.metaReferral.create({
    data: {
      platform,
      contactId,
      messageId,
      source: r.source ?? null,
      type: r.type ?? null,
      ref: r.ref ?? null,
      adId: r.adId ?? null,
      adTitle: r.adTitle ?? null,
      receivedAt: at,
      raw: r.raw ? (r.raw as Prisma.InputJsonValue) : undefined,
    },
  });
}

async function handleMessage(tx: Prisma.TransactionClient, e: MessageEvent, text?: string): Promise<Outcome> {
  const sender = classifySender(e, metaConfig.appId(), metaConfig.automatedAppIds());

  // Our own send coming back as an echo: the row already exists (stored by mid at send time).
  const existing = await tx.message.findUnique({ where: { mid: e.mid } });
  if (existing) {
    if (e.isEcho && existing.deliveryStatus === "queued") {
      await tx.message.update({ where: { id: existing.id }, data: { deliveryStatus: "sent", appId: e.appId } });
    }
    return { status: "processed", conversationId: existing.conversationId, inbound: false };
  }

  const { contact, conversation } = await upsertConversation(tx, e, e.timestamp);
  const metadata: Record<string, unknown> = {};
  if (e.referral) metadata.referral = { ...e.referral, raw: undefined, receivedAt: e.timestamp.toISOString() };
  if (e.replyToMid) metadata.replyToMid = e.replyToMid;
  if (e.quickReplyPayload) metadata.quickReplyPayload = e.quickReplyPayload;
  if (e.isUnsupported) metadata.unsupported = true;
  if (e.isDeleted) metadata.deleted = true;

  const created = await tx.message.create({
    data: {
      conversationId: conversation.id,
      mid: e.mid,
      direction: e.isEcho ? "outbound" : "inbound",
      sender,
      text: text ?? e.text ?? null,
      sentAt: e.timestamp,
      deliveryStatus: e.isEcho ? "sent" : "received",
      appId: e.appId ?? null,
      metadata: Object.keys(metadata).length ? (metadata as Prisma.InputJsonValue) : undefined,
      attachments: e.attachments.length
        ? { create: e.attachments.map((a) => ({ type: a.type, metaUrl: a.url ?? null })) }
        : undefined,
    },
  });

  // Attribution: remember which ad/link opened or continued this chat (customer messages only).
  if (e.referral && sender === "customer") await saveReferral(tx, e.platform, contact.id, e.referral, e.timestamp, created.id);

  // SLA, using the conversation as it was before this message (status, last reply time).
  // Our own app's echoes ("staff") are skipped: markSent closes the timer with the sender's id.
  if (sender === "customer") await slaOnCustomerMessage(tx, conversation, { id: created.id, sentAt: e.timestamp });
  else if (sender === "business_suite") {
    await slaOnHumanReply(tx, conversation.id, { messageId: created.id, sentAt: e.timestamp, responder: "business_suite", userId: null });
  }

  const isNewest = e.timestamp >= conversation.lastMessageAt;
  const data: Prisma.ConversationUpdateInput = {};
  if (isNewest) {
    data.lastMessageAt = e.timestamp;
    data.lastMessagePreview = (text ?? previewText(e)) || null;
  }
  if (sender === "customer") {
    data.unreadCount = { increment: 1 };
    if (!conversation.lastCustomerMessageAt || e.timestamp > conversation.lastCustomerMessageAt) data.lastCustomerMessageAt = e.timestamp;
    if (conversation.status !== "open") {
      data.status = "open";
      await tx.conversationEvent.create({
        data: {
          conversationId: conversation.id,
          type: conversation.status === "resolved" ? "reopened" : "status_changed",
          actorName: "Customer message",
          before: { status: conversation.status },
          after: { status: "open" },
        },
      });
    }
  } else if (sender === "staff" || sender === "business_suite") {
    if (!conversation.lastStaffReplyAt || e.timestamp > conversation.lastStaffReplyAt) data.lastStaffReplyAt = e.timestamp;
  }
  if (Object.keys(data).length) await tx.conversation.update({ where: { id: conversation.id }, data });

  // Lead stage: customer messages (price questions, answers after a reply) and booking links
  // pasted from Business Suite. Never throws.
  if (sender === "customer") {
    await applyLeadTrigger(conversation.id, { kind: "customer_message", text: text ?? e.text ?? null, staffHasReplied: !!conversation.lastStaffReplyAt }, tx);
    await applyLeadFacts(conversation.id, text ?? e.text ?? null, created.id, e.timestamp, tx);
  } else if (sender === "business_suite" && mentionsBookingLink(text ?? e.text, conversation.bookingRef)) {
    await applyLeadTrigger(conversation.id, { kind: "booking_link_sent" }, tx);
  }

  return {
    status: "processed",
    conversationId: conversation.id,
    inbound: sender === "customer",
    contactIdToRefresh: contact.profileFetchedAt ? undefined : contact.id,
  };
}

async function applyEvent(tx: Prisma.TransactionClient, e: NormalizedEvent): Promise<Outcome> {
  switch (e.kind) {
    case "message":
      return handleMessage(tx, e);
    case "postback":
      // A button tap (e.g. Get Started from an ad) reads as a customer message in the thread.
      return handleMessage(tx, {
        ...e,
        kind: "message",
        mid: e.mid ?? `postback:${e.customerId}:${e.timestamp.getTime()}`,
        text: e.title ?? e.payload,
        attachments: [],
        isEcho: false,
        referral: e.referral,
      });
    case "read": {
      const contact = await tx.metaContact.findUnique({
        where: { platform_platformUserId: { platform: e.platform, platformUserId: e.customerId } },
        include: { conversations: { select: { id: true } } },
      });
      const conversationId = contact?.conversations[0]?.id;
      if (!conversationId) return { status: "ignored" };
      const upTo = e.watermark ?? e.timestamp;
      await tx.message.updateMany({
        where: { conversationId, direction: "outbound", sentAt: { lte: upTo }, deliveryStatus: { in: ["sent", "delivered"] } },
        data: { deliveryStatus: "read" },
      });
      return { status: "processed", conversationId, inbound: false };
    }
    case "delivery": {
      if (!e.mids.length) return { status: "ignored" };
      await tx.message.updateMany({ where: { mid: { in: e.mids }, deliveryStatus: { in: ["queued", "sent"] } }, data: { deliveryStatus: "delivered" } });
      return { status: "processed" };
    }
    case "referral": {
      // Thread opened from an ad/link without a message yet: remember it on the contact, but
      // don't create an empty conversation. The first message then shows the ad in the sidebar.
      const contact = await tx.metaContact.upsert({
        where: { platform_platformUserId: { platform: e.platform, platformUserId: e.customerId } },
        create: { platform: e.platform, platformUserId: e.customerId },
        update: {},
      });
      await saveReferral(tx, e.platform, contact.id, e.referral, e.timestamp, null);
      return { status: "processed" };
    }
    default:
      return { status: "ignored" };
  }
}

/**
 * Processes one stored webhook event. Idempotent: safe to call again for the same row (the
 * retry cron, a manual replay, or a duplicate waitUntil). Failures are recorded on the row and
 * scheduled for retry; after the last attempt the row becomes `failed` (the dead-letter queue).
 */
export async function processWebhookEvent(id: string): Promise<void> {
  const row = await prisma.webhookEvent.findUnique({ where: { id } });
  if (!row || row.status === "processed" || row.status === "ignored") return;
  await processRow(row);
}

async function processRow(row: WebhookEvent): Promise<void> {
  const stored = row.payload as unknown as StoredItem;
  const event = normalizeMessagingItem(platformOf(stored.object), stored.businessId, stored.item);
  try {
    if (!event || !isOurAccount(event)) {
      await prisma.webhookEvent.update({ where: { id: row.id }, data: { status: "ignored", processedAt: new Date() } });
      return;
    }
    const outcome = await prisma.$transaction((tx) => applyEvent(tx, event), { timeout: 15_000 });
    await prisma.webhookEvent.update({
      where: { id: row.id },
      data: { status: outcome.status, processedAt: new Date(), attempts: { increment: 1 }, lastError: null, nextAttemptAt: null },
    });
    if (outcome.conversationId) {
      await broadcastInbox({ type: "conversation_updated", conversationId: outcome.conversationId, platform: event.platform, inbound: !!outcome.inbound });
    }
    if (outcome.contactIdToRefresh) await refreshContactProfile(outcome.contactIdToRefresh);
  } catch (e) {
    const attempts = row.attempts + 1;
    const next = nextAttemptAt(attempts);
    logError("webhook event processing failed", e, { id: row.id, dedupKey: row.dedupKey, attempts });
    await prisma.webhookEvent
      .update({
        where: { id: row.id },
        data: { attempts, lastError: errorText(e), status: next ? "pending" : "failed", nextAttemptAt: next },
      })
      .catch((err) => logError("could not record webhook failure", err, { id: row.id }));
  }
}

/** Retry pass for the cron: due pending rows, oldest first, bounded per run. */
export async function processDueEvents(limit = 50): Promise<{ processed: number }> {
  const due = await prisma.webhookEvent.findMany({
    where: { status: "pending", nextAttemptAt: { lte: new Date() } },
    orderBy: { receivedAt: "asc" },
    take: limit,
  });
  for (const row of due) await processRow(row);
  return { processed: due.length };
}
