/**
 * Meta's messaging windows for replies from a business:
 * - within 24 hours of the customer's last message: any reply (`messaging_type: RESPONSE`)
 * - 24 hours to 7 days: only a human agent reply (`MESSAGE_TAG` + `HUMAN_AGENT`; needs the
 *   Human Agent permission approved in App Review before it works for real customers)
 * - after 7 days: no reply possible until the customer writes again
 */
export type ReplyMode =
  | { kind: "standard"; endsAt: Date }
  | { kind: "human_agent"; endsAt: Date }
  | { kind: "closed" };

const HOUR = 3_600_000;
export const STANDARD_WINDOW_MS = 24 * HOUR;
export const HUMAN_AGENT_WINDOW_MS = 7 * 24 * HOUR;

export function replyMode(lastCustomerMessageAt: Date | string | null, now: Date = new Date()): ReplyMode {
  if (!lastCustomerMessageAt) return { kind: "closed" };
  const last = new Date(lastCustomerMessageAt).getTime();
  const age = now.getTime() - last;
  if (age < STANDARD_WINDOW_MS) return { kind: "standard", endsAt: new Date(last + STANDARD_WINDOW_MS) };
  if (age < HUMAN_AGENT_WINDOW_MS) return { kind: "human_agent", endsAt: new Date(last + HUMAN_AGENT_WINDOW_MS) };
  return { kind: "closed" };
}

/** Send API body fields for a reply mode (text replies only for now). */
export function sendApiFields(mode: ReplyMode): { messaging_type: string; tag?: string } | null {
  if (mode.kind === "standard") return { messaging_type: "RESPONSE" };
  if (mode.kind === "human_agent") return { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" };
  return null;
}

/**
 * Whether a failed send is worth retrying automatically. Network errors, Meta 5xx and throttling
 * are; anything about the request itself (window closed, user unavailable, permission missing,
 * bad token) is not and is shown to staff straight away.
 */
export function isTransientSendError(status: number, code?: number): boolean {
  if (status === 0 || status >= 500 || status === 429) return true;
  return code === 1 || code === 2 || code === 4 || code === 17 || code === 32 || code === 613;
}

/** Retry schedule for transient send failures: 1 min, then 5 min, then give up. */
export const SEND_RETRY_DELAYS_MS = [60_000, 5 * 60_000];

export function nextSendAttemptAt(attempts: number, now: Date = new Date()): Date | null {
  const delay = SEND_RETRY_DELAYS_MS[attempts - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay);
}
