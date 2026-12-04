import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logWarn } from "@/lib/logger";
import { metaConfig } from "./config";
import { graphRequest } from "./graph-client";
import { BACKFILL_FIELDS, importedPreview, mapConversation, type GraphConversation, type ImportedConversation } from "./backfill-map";
import { fetchLabelsFor, tagsForLabels, type PageLabel } from "./page-labels";
import { markBookedFromLabel } from "@/lib/leads/server";
import { findBookingForChat } from "@/lib/attribution/booked-chats";

export const BACKFILL_MAX_DAYS = 90;
/** Past this many days, only chats with a label that means booked are imported (saves DB space). */
export const FULL_IMPORT_DAYS = 30;
const PAGE_SIZE = 25;

export interface BackfillOptions {
  /** Read each chat's Page labels: booked ones mark the chat booked; others become tags when copyLabels. */
  labels?: boolean;
  copyLabels?: boolean;
}

export interface BackfillResult {
  conversations: number;
  newConversations: number;
  messages: number;
  /** Chats with a label that means booked, and what the match finder did with them. */
  booked: number;
  linked: number;
  suggested: number;
  /** Older chats left out because they had no booked label. */
  skipped: number;
  /** Pass back as `after` to continue; null when done. */
  next: string | null;
}

/**
 * Go-live import of recent Messenger threads (Conversations API), one page of up to 25 threads
 * per call so a request stays well inside Vercel's time limit; the Health page keeps calling
 * with `next` until it is null.
 *
 * - Safe to run more than once: messages are keyed by Meta's mid, so existing ones are skipped.
 * - Never creates SLA obligations (messages are written directly), so history doesn't count
 *   against reply targets. Imported messages carry metadata.imported = true.
 * - Threads new to the inbox are marked isImported; a thread whose last message is from the
 *   customer is left open, otherwise it is resolved.
 */
export async function backfillMessenger(days: number, after?: string, opts: BackfillOptions = {}): Promise<BackfillResult> {
  const pageId = metaConfig.pageId();
  if (!pageId) throw new Error("META_PAGE_ID is not configured");
  const cutoff = new Date(Date.now() - Math.min(Math.max(days, 1), BACKFILL_MAX_DAYS) * 86_400_000);
  const fullCutoff = new Date(Date.now() - FULL_IMPORT_DAYS * 86_400_000);

  const { data } = await graphRequest<{ data: GraphConversation[]; paging?: { cursors?: { after?: string }; next?: string } }>(`${pageId}/conversations`, {
    params: { platform: "messenger", fields: BACKFILL_FIELDS, limit: PAGE_SIZE, after },
    timeoutMs: 20_000,
  });

  const result: BackfillResult = { conversations: 0, newConversations: 0, messages: 0, booked: 0, linked: 0, suggested: 0, skipped: 0, next: null };
  let reachedCutoff = false;
  // Meta lists threads by most recent activity, so the first one older than the cutoff ends the import.
  const threads: ImportedConversation[] = [];
  for (const raw of data.data ?? []) {
    if (new Date(raw.updated_time) < cutoff) {
      reachedCutoff = true;
      break;
    }
    const conv = mapConversation(raw, pageId);
    if (conv) threads.push(conv);
  }

  // Page labels for this page of threads: one Graph batch call.
  const labelsByPsid: Map<string, PageLabel[]> = opts.labels && threads.length ? await fetchLabelsFor(threads.map((t) => t.customerId)) : new Map();
  const tagByLabel = await tagsForLabels(Array.from(labelsByPsid.values()).flat());

  for (const conv of threads) {
    const labels = labelsByPsid.get(conv.customerId) ?? [];
    const tags = labels.map((l) => tagByLabel.get(l.id)).filter((t): t is { id: string; meansBooked: boolean } => !!t);
    const booked = tags.some((t) => t.meansBooked);
    // Older chats: only booked ones (they matter for conversions; the rest would only fill the DB).
    if (conv.updatedAt < fullCutoff && !booked) {
      result.skipped++;
      continue;
    }
    try {
      const r = await prisma.$transaction((tx) => importConversation(tx, conv), { timeout: 20_000 });
      result.conversations++;
      if (r.created) result.newConversations++;
      result.messages += r.messages;
      const keep = opts.copyLabels ? tags : tags.filter((t) => t.meansBooked);
      if (keep.length) {
        await prisma.conversationTag.createMany({ data: keep.map((t) => ({ conversationId: r.conversationId, tagId: t.id })), skipDuplicates: true });
      }
      if (booked) {
        result.booked++;
        await markBookedFromLabel(r.conversationId);
        const tied = await prisma.bookingAttribution.count({ where: { conversationId: r.conversationId } });
        if (!tied) {
          const m = await findBookingForChat(r.conversationId);
          if (m === "linked") result.linked++;
          if (m === "suggested") result.suggested++;
        } else result.linked++;
      }
    } catch (e) {
      logWarn("backfill: conversation skipped", { thread: conv.customerId, error: String(e) });
    }
  }
  if (!reachedCutoff && data.paging?.next && data.paging.cursors?.after) result.next = data.paging.cursors.after;
  return result;
}

async function importConversation(tx: Prisma.TransactionClient, c: ImportedConversation): Promise<{ conversationId: string; created: boolean; messages: number }> {
  const contact = await tx.metaContact.upsert({
    where: { platform_platformUserId: { platform: "messenger", platformUserId: c.customerId } },
    create: { platform: "messenger", platformUserId: c.customerId, name: c.customerName },
    update: {},
  });
  if (!contact.name && c.customerName) await tx.metaContact.update({ where: { id: contact.id }, data: { name: c.customerName } });

  const last = c.messages[c.messages.length - 1];
  const lastCustomer = [...c.messages].reverse().find((m) => m.fromCustomer);
  const lastPage = [...c.messages].reverse().find((m) => !m.fromCustomer);

  let conversation = await tx.conversation.findUnique({ where: { platform_contactId: { platform: "messenger", contactId: contact.id } } });
  const created = !conversation;
  if (!conversation) {
    conversation = await tx.conversation.create({
      data: {
        platform: "messenger",
        contactId: contact.id,
        isImported: true,
        status: last.fromCustomer ? "open" : "resolved",
        lastMessageAt: last.sentAt,
        lastMessagePreview: importedPreview(last) || null,
        lastCustomerMessageAt: lastCustomer?.sentAt ?? null,
        lastStaffReplyAt: lastPage?.sentAt ?? null,
      },
    });
    await tx.conversationEvent.create({ data: { conversationId: conversation.id, type: "imported", actorName: "Go-live import", after: { messages: c.messages.length } } });
  }

  const existing = new Set(
    (await tx.message.findMany({ where: { mid: { in: c.messages.map((m) => m.mid) } }, select: { mid: true } })).map((m) => m.mid),
  );
  let added = 0;
  for (const m of c.messages) {
    if (existing.has(m.mid)) continue;
    await tx.message.create({
      data: {
        conversationId: conversation.id,
        mid: m.mid,
        direction: m.fromCustomer ? "inbound" : "outbound",
        // Who on the Page side sent it isn't known from history.
        sender: m.fromCustomer ? "customer" : "business_suite",
        text: m.text,
        sentAt: m.sentAt,
        deliveryStatus: m.fromCustomer ? "received" : "sent",
        metadata: { imported: true },
        attachments: m.attachments.length ? { create: m.attachments.map((a) => ({ type: a.type, metaUrl: a.url })) } : undefined,
      },
    });
    added++;
  }

  // An existing thread only moves its "last" fields forward, never back.
  if (!created && added) {
    const data: Prisma.ConversationUpdateInput = {};
    if (last.sentAt > conversation.lastMessageAt) {
      data.lastMessageAt = last.sentAt;
      data.lastMessagePreview = importedPreview(last) || null;
    }
    if (lastCustomer && (!conversation.lastCustomerMessageAt || lastCustomer.sentAt > conversation.lastCustomerMessageAt)) data.lastCustomerMessageAt = lastCustomer.sentAt;
    if (lastPage && (!conversation.lastStaffReplyAt || lastPage.sentAt > conversation.lastStaffReplyAt)) data.lastStaffReplyAt = lastPage.sentAt;
    if (Object.keys(data).length) await tx.conversation.update({ where: { id: conversation.id }, data });
  }
  return { conversationId: conversation.id, created, messages: added };
}
