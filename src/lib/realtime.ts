import { logWarn } from "./logger";

/**
 * Live inbox updates over Supabase Realtime Broadcast. The browser listens with the public anon
 * key, so payloads carry ids and counts only, never names or message text; the inbox then
 * refetches through the permission-checked API. A failed broadcast is harmless: open inboxes
 * still catch up on their 2-minute fallback refresh.
 */
export const INBOX_CHANNEL = "meta-inbox";

export type InboxBroadcast =
  | { type: "conversation_updated"; conversationId: string; platform: string; inbound: boolean }
  | { type: "counts"; unassigned: number; unread: number }
  | { type: "sla_alert"; level: "warning" | "breach"; conversationId: string; platform: string };

export async function broadcastInbox(payload: InboxBroadcast): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: INBOX_CHANNEL, event: payload.type, payload }] }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) logWarn("realtime broadcast failed", { status: res.status });
  } catch (e) {
    logWarn("realtime broadcast error", { error: String(e) });
  }
}
