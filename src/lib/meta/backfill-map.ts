/**
 * Pure mapping for the go-live import (Conversations API → our rows). Unit tested with
 * Meta-shaped fixtures in backfill-map.test.ts.
 */

export interface GraphParticipant { id: string; name?: string; email?: string }
export interface GraphAttachment {
  id?: string;
  mime_type?: string;
  name?: string;
  image_data?: { url?: string; preview_url?: string };
  video_data?: { url?: string };
  file_url?: string;
}
export interface GraphMessage {
  id: string;
  created_time: string;
  from?: GraphParticipant;
  message?: string;
  attachments?: { data?: GraphAttachment[] };
}
export interface GraphConversation {
  id: string;
  updated_time: string;
  participants?: { data?: GraphParticipant[] };
  messages?: { data?: GraphMessage[] };
}

export interface ImportedMessage {
  mid: string;
  fromCustomer: boolean;
  text: string | null;
  sentAt: Date;
  attachments: { type: string; url: string | null }[];
}

export interface ImportedConversation {
  customerId: string;
  customerName: string | null;
  updatedAt: Date;
  /** Oldest first. */
  messages: ImportedMessage[];
}

/** The fields asked for per conversation: participants and the latest messages with attachments. */
export const BACKFILL_FIELDS =
  "id,updated_time,participants,messages.limit(50){id,created_time,from,message,attachments{mime_type,name,image_data,video_data,file_url}}";

function attachmentType(a: GraphAttachment): string {
  const mime = a.mime_type ?? "";
  if (a.image_data || mime.startsWith("image/")) return "image";
  if (a.video_data || mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

/** Maps one Graph conversation; null when it has no customer participant (or no messages). */
export function mapConversation(conv: GraphConversation, pageId: string): ImportedConversation | null {
  const customer = conv.participants?.data?.find((p) => p.id !== pageId);
  const raw = conv.messages?.data ?? [];
  if (!customer || !raw.length) return null;
  const messages = raw
    .filter((m) => m.id && m.created_time)
    .map<ImportedMessage>((m) => ({
      mid: m.id,
      fromCustomer: m.from?.id ? m.from.id !== pageId : false,
      text: m.message?.trim() ? m.message : null,
      sentAt: new Date(m.created_time),
      attachments: (m.attachments?.data ?? []).map((a) => ({
        type: attachmentType(a),
        url: a.image_data?.url ?? a.video_data?.url ?? a.file_url ?? null,
      })),
    }))
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  return { customerId: customer.id, customerName: customer.name ?? null, updatedAt: new Date(conv.updated_time), messages };
}

/** Preview text for the inbox list, matching the live path's style. */
export function importedPreview(m: ImportedMessage): string {
  if (m.text) return m.text.slice(0, 200);
  const a = m.attachments[0];
  return a ? `[${a.type}]` : "";
}
