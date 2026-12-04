import { prisma } from "@/lib/prisma";
import { contactPhotoPath, removeImages } from "@/lib/media-store";

/** jiez, 2 Dec 2026: keep messages and media 90 days. */
export const RETENTION_DAYS = 90;
const BATCH = 1000;

export function retentionCutoff(now: Date, days = RETENTION_DAYS): Date {
  return new Date(now.getTime() - days * 86_400_000);
}

export interface PurgeResult {
  messages: number;
  conversations: number;
  contacts: number;
  events: number;
  obligations: number;
}

/**
 * Deletes customer data older than the retention window, in bounded batches so one run never
 * holds long locks:
 * - messages (and their attachments, by cascade) sent before the cutoff;
 * - conversations with no activity since the cutoff, with everything hanging off them (notes,
 *   tags, events, SLA rows cascade), except booked ones and ones tied to a booking: those rows
 *   (name, tags, stage, ad) are kept so conversions stay counted, while their messages still go;
 * - contacts left with no conversation and not updated since the cutoff;
 * - audit events and SLA rows older than the cutoff on conversations that are still active.
 * Only the meta schema is touched.
 */
export async function purgeOldData(now = new Date(), maxBatches = 20): Promise<PurgeResult> {
  const cutoff = retentionCutoff(now);
  const r: PurgeResult = { messages: 0, conversations: 0, contacts: 0, events: 0, obligations: 0 };
  const loop = async (run: () => Promise<number>) => {
    let total = 0;
    for (let i = 0; i < maxBatches; i++) {
      const n = await run();
      total += n;
      if (n < BATCH) break;
    }
    return total;
  };

  r.conversations = await loop(() =>
    prisma.$executeRaw`DELETE FROM meta.conversations WHERE id IN (
      SELECT c.id FROM meta.conversations c WHERE c."lastMessageAt" < ${cutoff}
        AND c."leadStage" <> 'booked'
        AND NOT EXISTS (SELECT 1 FROM meta.booking_attributions a WHERE a."conversationId" = c.id)
      LIMIT ${BATCH})`,
  );
  r.messages = await loop(() =>
    prisma.$executeRaw`DELETE FROM meta.messages WHERE id IN (
      SELECT id FROM meta.messages WHERE "sentAt" < ${cutoff} LIMIT ${BATCH})`,
  );
  r.events = await loop(() =>
    prisma.$executeRaw`DELETE FROM meta.conversation_events WHERE id IN (
      SELECT id FROM meta.conversation_events WHERE "createdAt" < ${cutoff} LIMIT ${BATCH})`,
  );
  r.obligations = await loop(() =>
    prisma.$executeRaw`DELETE FROM meta.sla_obligations WHERE id IN (
      SELECT id FROM meta.sla_obligations WHERE "openedAt" < ${cutoff} AND "closedAt" IS NOT NULL LIMIT ${BATCH})`,
  );
  r.contacts = await loop(async () => {
    const gone = await prisma.$queryRaw<{ id: string; photoPath: string | null }[]>`DELETE FROM meta.contacts WHERE id IN (
      SELECT k.id FROM meta.contacts k
      WHERE k."updatedAt" < ${cutoff} AND NOT EXISTS (SELECT 1 FROM meta.conversations c WHERE c."contactId" = k.id)
      LIMIT ${BATCH}) RETURNING id, "photoPath"`;
    // Their stored profile photos go too.
    await removeImages(gone.filter((g) => g.photoPath).map((g) => contactPhotoPath(g.id)));
    return gone.length;
  });
  return r;
}
