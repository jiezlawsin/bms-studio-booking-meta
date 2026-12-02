import { metaConfig } from "./config";

/**
 * Minimal typed Graph API client. Server-only: the token never reaches the browser.
 * - Pins the API version (META_GRAPH_API_VERSION) so Meta's version changes are deliberate.
 * - Retries transient failures (network, 5xx, rate limits) with backoff, a bounded number of times.
 * - Surfaces Meta's usage headers so callers (ads sync) can slow down before being throttled.
 */

export class GraphApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly fbtraceId?: string
  ) {
    super(message);
    this.name = "GraphApiError";
  }
}

// Meta error codes that mean "slow down / try again later".
const THROTTLE_CODES = new Set([4, 17, 32, 613, 80001, 80002, 80004, 80005, 80006, 80008]);

export function isRetryable(status: number, code?: number): boolean {
  if (status >= 500 || status === 429) return true;
  if (code === 1 || code === 2) return true; // unknown / temporary service error
  return code !== undefined && THROTTLE_CODES.has(code);
}

/**
 * Highest usage percentage reported in X-App-Usage / X-Business-Use-Case-Usage headers
 * (call_count, total_cputime, total_time). 0 when the headers are absent or unreadable.
 */
export function maxUsagePercent(headers: { get(name: string): string | null }): number {
  let max = 0;
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v)) {
        if (["call_count", "total_cputime", "total_time"].includes(k) && typeof val === "number") max = Math.max(max, val);
        else visit(val);
      }
    }
  };
  for (const name of ["x-app-usage", "x-business-use-case-usage", "x-ad-account-usage"]) {
    const raw = headers.get(name);
    if (!raw) continue;
    try {
      visit(JSON.parse(raw));
    } catch {
      /* ignore malformed header */
    }
  }
  return max;
}

export interface GraphResponse<T> {
  data: T;
  usagePercent: number;
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  params?: Record<string, string | number | undefined>;
  body?: unknown;
  token?: string;
  maxRetries?: number;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function graphRequest<T = unknown>(path: string, opts: RequestOptions = {}): Promise<GraphResponse<T>> {
  const token = opts.token ?? metaConfig.systemUserToken();
  if (!token) throw new GraphApiError("META_SYSTEM_USER_TOKEN is not configured", 0);
  const url = new URL(`${metaConfig.graphBaseUrl()}/${metaConfig.graphVersion()}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(opts.params ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));

  const maxRetries = opts.maxRetries ?? 2;
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    try {
      const res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { Authorization: `Bearer ${token}`, ...(opts.body ? { "Content-Type": "application/json" } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
        cache: "no-store",
      });
      const usagePercent = maxUsagePercent(res.headers);
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string } };
      if (res.ok && !json.error) return { data: json as T, usagePercent };
      const err = json.error ?? {};
      lastError = new GraphApiError(err.message ?? `Graph API ${res.status}`, res.status, err.code, err.error_subcode, err.fbtrace_id);
      if (!isRetryable(res.status, err.code)) throw lastError;
    } catch (e) {
      if (e instanceof GraphApiError && !isRetryable(e.status, e.code)) throw e;
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new GraphApiError("Graph API request failed", 0);
}
