import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies Meta's `X-Hub-Signature-256` header: `sha256=<hex HMAC of the raw body, keyed with
 * the app secret>`. Must be computed over the exact raw bytes Meta sent, before any JSON parse.
 * Constant-time compare so the check can't be probed byte by byte.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const [algo, received] = header.split("=", 2);
  if (algo !== "sha256" || !received || !/^[0-9a-f]{64}$/i.test(received)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Webhook subscription handshake (GET). Returns the challenge to echo, or null to reject. */
export function verifySubscription(
  params: URLSearchParams,
  verifyToken: string
): string | null {
  if (!verifyToken) return null;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (mode !== "subscribe" || token !== verifyToken || !challenge) return null;
  return challenge;
}

export interface SignedRequestPayload {
  algorithm?: string;
  issued_at?: number;
  user_id?: string;
  [k: string]: unknown;
}

const b64urlDecode = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/**
 * Verifies and decodes a Meta `signed_request` (data deletion and deauthorize callbacks):
 * `<base64url HMAC-SHA256 of the payload segment>.<base64url JSON payload>`, keyed with the app
 * secret. Returns null when the signature or format is wrong.
 */
export function parseSignedRequest(signedRequest: string | null | undefined, appSecret: string): SignedRequestPayload | null {
  if (!signedRequest || !appSecret) return null;
  const parts = signedRequest.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [sigPart, payloadPart] = parts;
  const expected = createHmac("sha256", appSecret).update(payloadPart).digest();
  const received = b64urlDecode(sigPart);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const payload = JSON.parse(b64urlDecode(payloadPart).toString("utf8")) as SignedRequestPayload;
    if (payload.algorithm && payload.algorithm.toUpperCase() !== "HMAC-SHA256") return null;
    return payload;
  } catch {
    return null;
  }
}
