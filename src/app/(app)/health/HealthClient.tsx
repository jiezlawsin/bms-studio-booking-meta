"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, Link2, RotateCcw, XCircle } from "lucide-react";
import { CONNECT_ERRORS, CONNECT_SCOPES } from "@/lib/meta/connect";

const missingScopes = (granted: string | null) => CONNECT_SCOPES.filter((s) => !(granted ?? "").split(",").includes(s));
import { fullTime } from "@/lib/utils";

interface Health {
  config: { appSecret: boolean; verifyToken: boolean; systemUserToken: boolean; pageId: string | null; igAccountId: string | null; graphVersion: string; realtime: boolean };
  counts: Record<string, number>;
  last24h: number;
  pending: number;
  lastEventAt: string | null;
  failed: { id: string; dedupKey: string; field: string; attempts: number; lastError: string | null; receivedAt: string }[];
  echoAppIds: { appId: string; sender: string; count: number }[];
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail?: string | null }) {
  return (
    <li className="flex items-center gap-2">
      {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}
      <span>{label}</span>
      {detail && <span className="text-stone-500">{detail}</span>}
    </li>
  );
}

interface MetaLive {
  ok: boolean;
  error?: string;
  page?: { id: string; name: string };
  webhook?: { subscribed: boolean; fields: string[]; missing: string[] };
}

/** Live Page status from Meta plus the "Connect Facebook Page" login (owner only). */
type Diag = { granted: string | null; declined: string | null; login: string | null };

function PageConnection({ connect, connectedPage, diag }: { connect: string | null; connectedPage: string | null; diag?: Diag }) {
  const [live, setLive] = useState<MetaLive | null>(null);
  useEffect(() => {
    fetch("/api/health/meta", { cache: "no-store" })
      .then((r) => r.json())
      .then(setLive)
      .catch(() => setLive({ ok: false, error: "Couldn't load" }));
  }, []);
  const card = "rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900";
  return (
    <section className={card}>
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h2 className="text-sm font-semibold">Facebook Page connection</h2>
          <p className="text-xs text-stone-500">Checked live with Meta each time this page opens.</p>
        </div>
        <a
          href="/api/meta/connect/start"
          className="ml-auto inline-flex items-center gap-2 rounded-md bg-[#1877F2] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#166FE5]"
        >
          <Link2 className="h-4 w-4" /> Connect Facebook Page
        </a>
      </div>
      {connect === "ok" && (
        <p className="mt-3 rounded-md bg-emerald-50 p-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          Connected{connectedPage ? ` ${connectedPage}` : ""}. The Page is subscribed to the inbox webhook.
        </p>
      )}
      {connect && connect !== "ok" && (
        <div className="mt-3 space-y-1 rounded-md bg-red-50 p-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          <p>{CONNECT_ERRORS[connect] ?? "Connecting didn't finish. Try again."}</p>
          {diag && (diag.granted !== null || diag.login) && (
            <ul className="text-xs">
              {diag.login && <li>Login type: {diag.login === "business" ? "Facebook Login for Business (configuration)" : "classic scopes (META_LOGIN_CONFIG_ID not set)"}</li>}
              <li>Granted: {diag.granted || "none"}</li>
              {diag.declined && <li>Declined or removed: {diag.declined}</li>}
              {missingScopes(diag.granted).length > 0 && <li className="font-medium">Missing: {missingScopes(diag.granted).join(", ")}</li>}
            </ul>
          )}
        </div>
      )}
      <ul className="mt-3 space-y-1 text-sm">
        {live === null ? (
          <li className="text-stone-500">Checking with Meta…</li>
        ) : live.ok && live.page && live.webhook ? (
          <>
            <Check ok label="Page" detail={`${live.page.name} (${live.page.id})`} />
            <Check
              ok={live.webhook.subscribed && live.webhook.missing.length === 0}
              label={live.webhook.subscribed ? "Webhook subscribed" : "Webhook not subscribed. Press Connect Facebook Page"}
              detail={live.webhook.missing.length && live.webhook.subscribed ? `missing: ${live.webhook.missing.join(", ")}` : null}
            />
          </>
        ) : (
          <Check ok={false} label="Can't reach the Page with the stored token" detail={live.error} />
        )}
      </ul>
    </section>
  );
}

/** Go-live import of recent Messenger threads, one page per request until done. */
function ImportHistory() {
  const [days, setDays] = useState(7);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ conversations: number; newConversations: number; messages: number } | null>(null);

  async function run() {
    if (!window.confirm(`Import Messenger chats active in the last ${days} days? Existing messages are skipped, and imported history doesn't count toward reply times.`)) return;
    setRunning(true);
    const total = { conversations: 0, newConversations: 0, messages: 0 };
    setProgress(total);
    let after: string | undefined;
    try {
      for (let i = 0; i < 40; i++) {
        const res = await fetch("/api/meta/backfill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days, after }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Import failed");
        total.conversations += body.conversations;
        total.newConversations += body.newConversations;
        total.messages += body.messages;
        setProgress({ ...total });
        if (!body.next) break;
        after = body.next;
      }
      toast.success(`Imported ${total.messages} messages from ${total.conversations} chats`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
    }
    setRunning(false);
  }

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <h2 className="mb-1 text-sm font-semibold">Import recent chats</h2>
      <p className="mb-3 text-sm text-stone-500">
        Run once at go-live so the inbox doesn&apos;t start empty. Pulls the latest 50 messages of each Messenger chat active in the period. Safe to run again: messages already here are skipped. Imported history is left out of reply times.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={running} className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900">
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
        </select>
        <button onClick={run} disabled={running} className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900">
          <Download className="h-4 w-4" />
          {running ? "Importing…" : "Import"}
        </button>
        {progress && (
          <span className="text-sm text-stone-500">
            {progress.conversations} chats ({progress.newConversations} new), {progress.messages} messages
          </span>
        )}
      </div>
    </section>
  );
}

export function HealthClient({ connect = null, connectedPage = null, diag }: { connect?: string | null; connectedPage?: string | null; diag?: Diag }) {
  const [data, setData] = useState<Health | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (res.ok) setData(await res.json());
    else toast.error("Couldn't load integration health");
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function replay(id: string) {
    setBusy(id);
    const res = await fetch("/api/health/replay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    if (res.ok && body.status === "processed") toast.success("Replayed");
    else toast.error(body.lastError ?? body.error ?? "Replay failed");
    void load();
  }

  if (!data) return <div className="p-6 text-sm text-stone-500">Loading…</div>;
  const c = data.config;
  const card = "rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900";

  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 md:p-6">
      <h1 className="text-lg font-semibold">Integration health</h1>
      <PageConnection connect={connect} connectedPage={connectedPage} diag={diag} />
      <ImportHistory />
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <h2 className="mb-2 text-sm font-semibold">Setup</h2>
          <ul className="space-y-1 text-sm">
            <Check ok={c.appSecret} label="App secret (webhook signatures)" />
            <Check ok={c.verifyToken} label="Webhook verify token" />
            <Check ok={c.systemUserToken} label="System User token" />
            <Check ok={!!c.pageId} label="Facebook Page" detail={c.pageId} />
            <Check ok={!!c.igAccountId} label="Instagram account" detail={c.igAccountId} />
            <Check ok={c.realtime} label="Live updates (Supabase Realtime)" />
            <li className="text-stone-500">Graph API {c.graphVersion}</li>
          </ul>
        </section>
        <section className={card}>
          <h2 className="mb-2 text-sm font-semibold">Webhook events</h2>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-stone-500">Last 24 hours</dt><dd>{data.last24h}</dd>
            <dt className="text-stone-500">Last received</dt><dd>{data.lastEventAt ? fullTime(data.lastEventAt) : "Never"}</dd>
            <dt className="text-stone-500">Waiting to retry</dt><dd>{data.pending}</dd>
            <dt className="text-stone-500">Failed</dt><dd className={data.failed.length ? "font-semibold text-red-600" : ""}>{data.counts.failed ?? 0}</dd>
            <dt className="text-stone-500">Processed (kept 30 days)</dt><dd>{data.counts.processed ?? 0}</dd>
          </dl>
        </section>
      </div>

      <section className={card}>
        <h2 className="mb-2 text-sm font-semibold">Failed events</h2>
        {data.failed.length === 0 ? (
          <p className="text-sm text-stone-500">None. Every event was processed.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-stone-500">
                <tr><th className="py-1 pr-3">Received</th><th className="pr-3">Type</th><th className="pr-3">Attempts</th><th className="pr-3">Error</th><th /></tr>
              </thead>
              <tbody>
                {data.failed.map((f) => (
                  <tr key={f.id} className="border-t border-stone-100 align-top dark:border-stone-800">
                    <td className="py-2 pr-3 whitespace-nowrap">{fullTime(f.receivedAt)}</td>
                    <td className="pr-3">{f.field}</td>
                    <td className="pr-3">{f.attempts}</td>
                    <td className="max-w-md pr-3 text-xs text-stone-600 dark:text-stone-400">{f.lastError}</td>
                    <td>
                      <button disabled={busy === f.id} onClick={() => replay(f.id)} className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2 py-1 text-xs hover:bg-stone-100 disabled:opacity-50 dark:border-stone-700 dark:hover:bg-stone-800">
                        <RotateCcw className="h-3 w-3" /> Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={card}>
        <h2 className="mb-1 text-sm font-semibold">Reply sources seen</h2>
        <p className="mb-2 text-xs text-stone-500">
          App ids on outgoing messages. Ids that belong to Meta&apos;s automated replies (instant replies, away messages) go in META_AUTOMATED_APP_IDS so they don&apos;t count as staff responses.
        </p>
        {data.echoAppIds.length === 0 ? (
          <p className="text-sm text-stone-500">No outgoing messages yet.</p>
        ) : (
          <ul className="text-sm">
            {data.echoAppIds.map((e) => (
              <li key={`${e.appId}-${e.sender}`}>{e.appId} · {e.sender.replace("_", " ")} · {e.count} messages</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
