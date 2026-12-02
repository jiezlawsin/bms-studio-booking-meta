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
