import { createHash } from "node:crypto";

/**
 * Turns Meta webhook payloads (Messenger `object: "page"` and Instagram `object: "instagram"`)
 * into one flat event shape. Pure: no I/O, so every message type is covered by fixture tests.
 *
 * One webhook POST can batch several entries, each with several `messaging` items; every item
 * becomes one NormalizedEvent with its own dedup key, so retries of the same delivery are
 * dropped by the unique index on webhook_events.dedupKey.
 */

export type Platform = "messenger" | "instagram";

export interface Referral {
  source?: string; // ADS | SHORTLINK | CUSTOMER_CHAT_PLUGIN | ...
  type?: string; // OPEN_THREAD
  ref?: string;
  adId?: string;
  adTitle?: string;
  photoUrl?: string;
  postId?: string;
  raw: unknown;
}

export interface Attachment {
  type: string;
  url?: string;
  title?: string;
  stickerId?: string;
}

interface Base {
  platform: Platform;
  /** Page id (Messenger) or Instagram professional account id */
  businessId: string;
  /** PSID / IGSID of the customer, whichever side of the event they are on */
  customerId: string;
  timestamp: Date;
  dedupKey: string;
}

export interface MessageEvent extends Base {
  kind: "message";
  mid: string;
  text?: string;
  attachments: Attachment[];
  /** true when the business sent it (our app, Business Suite, Instagram app or an automation) */
  isEcho: boolean;
  appId?: string;
  referral?: Referral;
  replyToMid?: string;
  quickReplyPayload?: string;
  isDeleted?: boolean;
  isUnsupported?: boolean;
}

export interface PostbackEvent extends Base {
  kind: "postback";
  mid?: string;
  title?: string;
  payload?: string;
  referral?: Referral;
}

export interface ReadEvent extends Base {
  kind: "read";
  watermark?: Date;
  mid?: string;
}

export interface DeliveryEvent extends Base {
  kind: "delivery";
  mids: string[];
  watermark?: Date;
}

export interface ReferralEvent extends Base {
  kind: "referral";
  referral: Referral;
}

export interface UnknownEvent extends Base {
  kind: "unknown";
  raw: unknown;
}

export type NormalizedEvent =
  | MessageEvent
  | PostbackEvent
  | ReadEvent
  | DeliveryEvent
  | ReferralEvent
  | UnknownEvent;

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;

function platformOf(object: unknown): Platform | null {
  if (object === "page") return "messenger";
  if (object === "instagram") return "instagram";
  return null;
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

function toDate(ms: unknown): Date {
  const n = typeof ms === "number" ? ms : Number(ms);
  return Number.isFinite(n) && n > 0 ? new Date(n) : new Date(0);
}

export function parseReferral(r: AnyObj | undefined | null): Referral | undefined {
  if (!r || typeof r !== "object") return undefined;
  const ads = (r.ads_context_data ?? {}) as AnyObj;
  return {
    source: r.source,
    type: r.type,
    ref: r.ref,
    adId: r.ad_id ?? undefined,
    adTitle: ads.ad_title ?? undefined,
    photoUrl: ads.photo_url ?? undefined,
    postId: ads.post_id ?? undefined,
    raw: r,
  };
}

function parseAttachments(list: unknown): Attachment[] {
  if (!Array.isArray(list)) return [];
  return list.map((a: AnyObj) => ({
    type: String(a?.type ?? "unknown"),
    url: a?.payload?.url ?? undefined,
    title: a?.payload?.title ?? a?.title ?? undefined,
    stickerId: a?.payload?.sticker_id != null ? String(a.payload.sticker_id) : undefined,
  }));
}

/** Normalizes one `messaging` item. Returns null for items that aren't customer conversations. */
export function normalizeMessagingItem(
  platform: Platform,
  businessId: string,
  item: AnyObj
): NormalizedEvent | null {
  const senderId: string | undefined = item?.sender?.id;
  const recipientId: string | undefined = item?.recipient?.id;
  const timestamp = toDate(item?.timestamp);
  const p = platform;

  if (item.message) {
    const m = item.message as AnyObj;
    const isEcho = m.is_echo === true;
    const customerId = isEcho ? recipientId : senderId;
    if (!customerId || !m.mid) return null;
    return {
      kind: "message",
      platform,
      businessId,
      customerId,
      timestamp,
      dedupKey: `${p}:msg:${m.mid}`,
      mid: String(m.mid),
      text: typeof m.text === "string" ? m.text : undefined,
      attachments: parseAttachments(m.attachments),
      isEcho,
      appId: m.app_id != null ? String(m.app_id) : undefined,
      referral: parseReferral(m.referral),
      replyToMid: m.reply_to?.mid ?? undefined,
      quickReplyPayload: m.quick_reply?.payload ?? undefined,
      isDeleted: m.is_deleted === true || undefined,
      isUnsupported: m.is_unsupported === true || undefined,
    };
  }

  if (!senderId) return null;

  if (item.postback) {
    const pb = item.postback as AnyObj;
    return {
      kind: "postback",
      platform,
      businessId,
      customerId: senderId,
      timestamp,
      dedupKey: pb.mid ? `${p}:postback:${pb.mid}` : `${p}:postback:${senderId}:${timestamp.getTime()}`,
      mid: pb.mid ?? undefined,
      title: pb.title ?? undefined,
      payload: pb.payload ?? undefined,
      referral: parseReferral(pb.referral),
    };
  }

  if (item.read) {
    const r = item.read as AnyObj;
    const watermark = r.watermark != null ? toDate(r.watermark) : undefined;
    return {
      kind: "read",
      platform,
      businessId,
      customerId: senderId,
      timestamp,
      dedupKey: `${p}:read:${senderId}:${r.watermark ?? r.mid ?? timestamp.getTime()}`,
      watermark,
      mid: r.mid ?? undefined,
    };
  }

  if (item.delivery) {
    const d = item.delivery as AnyObj;
    return {
      kind: "delivery",
      platform,
      businessId,
      customerId: senderId,
      timestamp,
      dedupKey: `${p}:delivery:${senderId}:${d.watermark ?? hash(d.mids)}`,
      mids: Array.isArray(d.mids) ? d.mids.map(String) : [],
      watermark: d.watermark != null ? toDate(d.watermark) : undefined,
    };
  }

  if (item.referral) {
    return {
      kind: "referral",
      platform,
      businessId,
      customerId: senderId,
      timestamp,
      dedupKey: `${p}:referral:${senderId}:${timestamp.getTime()}`,
      referral: parseReferral(item.referral)!,
    };
  }

  return {
    kind: "unknown",
    platform,
    businessId,
    customerId: senderId,
    timestamp,
    dedupKey: `${p}:unknown:${hash(item)}`,
    raw: item,
  };
}

export interface EnvelopeItem {
  object: string;
  businessId: string;
  item: AnyObj;
  event: NormalizedEvent;
}

/** Splits a whole webhook body into normalized events. Unrecognized objects yield nothing. */
export function normalizeWebhookBody(body: unknown): EnvelopeItem[] {
  const b = body as AnyObj;
  const platform = platformOf(b?.object);
  if (!platform || !Array.isArray(b.entry)) return [];
  const out: EnvelopeItem[] = [];
  for (const entry of b.entry as AnyObj[]) {
    const businessId = String(entry?.id ?? "");
    if (!businessId || !Array.isArray(entry.messaging)) continue;
    for (const item of entry.messaging as AnyObj[]) {
      const event = normalizeMessagingItem(platform, businessId, item ?? {});
      if (event) out.push({ object: b.object, businessId, item, event });
    }
  }
  return out;
}

/** Short text for the conversation list. */
export function previewText(e: Pick<MessageEvent, "text" | "attachments" | "isDeleted" | "isUnsupported">): string {
  if (e.isDeleted) return "Message deleted";
  if (e.text) return e.text.slice(0, 140);
  const a = e.attachments[0];
  if (a) {
    const labels: Record<string, string> = {
      image: "Photo", video: "Video", audio: "Voice message", file: "File",
      sticker: "Sticker", story_mention: "Mentioned you in a story", share: "Shared a post",
      ig_reel: "Shared a reel", reel: "Shared a reel", template: "Card", fallback: "Link",
    };
    return labels[a.type] ?? "Attachment";
  }
  if (e.isUnsupported) return "Unsupported message";
  return "";
}
