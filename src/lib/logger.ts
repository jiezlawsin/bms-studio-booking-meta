/**
 * Logging goes to Vercel's function logs. Webhook and send failures are also kept on their own
 * rows (webhook_events.lastError, messages.errorMessage) and shown on Integration Health, so the
 * booking app's system_logs table is never written from here.
 */
type Ctx = Record<string, unknown>;

export function logError(message: string, error?: unknown, context?: Ctx): void {
  console.error(`[meta] ${message}`, error instanceof Error ? error.message : error ?? "", context ?? "");
}

export function logWarn(message: string, context?: Ctx): void {
  console.warn(`[meta] ${message}`, context ?? "");
}

export function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 1000);
}
