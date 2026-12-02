/** Webhook/outbox retry policy. After MAX_ATTEMPTS a row becomes `failed` (dead letter). */
export const MAX_ATTEMPTS = 5;

/** Delay before attempt n+1, given n attempts so far: 1, 5, 15, 60 minutes. */
export function nextAttemptDelayMs(attemptsSoFar: number): number | null {
  if (attemptsSoFar >= MAX_ATTEMPTS) return null;
  const minutes = [1, 5, 15, 60][Math.max(0, attemptsSoFar - 1)] ?? 60;
  return minutes * 60_000;
}

export function nextAttemptAt(attemptsSoFar: number, now: Date = new Date()): Date | null {
  const delay = nextAttemptDelayMs(attemptsSoFar);
  return delay === null ? null : new Date(now.getTime() + delay);
}
