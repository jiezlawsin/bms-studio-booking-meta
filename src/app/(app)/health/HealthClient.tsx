"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, Link2, RotateCcw, XCircle } from "lucide-react";
import { CONNECT_ERRORS, CONNECT_SCOPES } from "@/lib/meta/connect";

const missingScopes = (granted: string | null) => CONNECT_SCOPES.filter((s) => !(granted ?? "").split(",").includes(s));
import { cn, fullTime } from "@/lib/utils";
import { InfoTip } from "@/components/InfoTip";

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
      {ok ? <CheckCircle2 className="h-4 w-4 text-ok" /> : <XCircle className="h-4 w-4 text-danger" />}
      <span>{label}</span>
      {detail && <span className="text-muted">{detail}</span>}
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
  const card = "rounded-xl border border-line bg-panel p-4";
  return (
    <section className={card}>
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h2 className="lbl text-ink">Facebook Page connection</h2>
          <p className="text-xs text-muted">Checked live with Meta each time this page opens.</p>
        </div>
        <a
          href="/api/meta/connect/start"
          className="ml-auto inline-flex items-center gap-2 rounded-md bg-[#1877F2] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#166FE5]"
        >
          <Link2 className="h-4 w-4" /> Connect Facebook Page
        </a>
      </div>
      {connect === "ok" && (
        <p className="mt-3 rounded-md bg-ok/10 p-2 text-sm text-ok">
          Connected{connectedPage ? ` ${connectedPage}` : ""}. The Page is subscribed to the inbox webhook.
        </p>
      )}
      {connect && connect !== "ok" && (
        <div className="mt-3 space-y-1 rounded-md bg-danger/10 p-2 text-sm text-danger">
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
          <li className="text-muted">Checking with Meta…</li>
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

type LabelRow = { tagId: string; name: string; meansBooked: boolean; chats: number };
type ImportTotals = { conversations: number; newConversations: number; messages: number; booked: number; linked: number; suggested: number; skipped: number };

/**
 * Import of older Messenger chats with their Page labels, one page of 25 threads per request until
 * done. Labels that mean booked (Booked, Paid by default) mark the chat booked and run it through
 * the match finder. Past 30 days only booked chats are kept.
 */
function ImportHistory() {
  const [days, setDays] = useState(90);
  const [running, setRunning] = useState(false);
  const [labels, setLabels] = useState<LabelRow[] | null>(null);
  const [labelsError, setLabelsError] = useState<string | null>(null);
  const [copyLabels, setCopyLabels] = useState(true);
  const [progress, setProgress] = useState<ImportTotals | null>(null);

  useEffect(() => {
    fetch("/api/meta/labels", { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (r.ok) setLabels(body.labels ?? []);
        else setLabelsError(body.error ?? "Couldn't read labels");
      })
      .catch(() => setLabelsError("Couldn't read labels"));
  }, []);

  async function toggle(l: LabelRow) {
    setLabels((ls) => ls?.map((x) => (x.tagId === l.tagId ? { ...x, meansBooked: !l.meansBooked } : x)) ?? null);
    const res = await fetch("/api/meta/labels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tagId: l.tagId, meansBooked: !l.meansBooked }) });
    if (!res.ok) {
      toast.error("Couldn't save");
      setLabels((ls) => ls?.map((x) => (x.tagId === l.tagId ? { ...x, meansBooked: l.meansBooked } : x)) ?? null);
    }
  }

  async function run() {
    const useLabels = !!labels && !labelsError;
    if (!window.confirm(`Import Messenger chats active in the last ${days} days${days > 30 ? " (older than 30 days: only chats with a booked label)" : ""}? Existing messages are skipped, and imported history doesn't count toward reply times. Keep this tab open.`)) return;
    setRunning(true);
    const total: ImportTotals = { conversations: 0, newConversations: 0, messages: 0, booked: 0, linked: 0, suggested: 0, skipped: 0 };
    setProgress({ ...total });
    let after: string | undefined;
    try {
      for (let i = 0; i < 600; i++) {
        const res = await fetch("/api/meta/backfill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days, after, labels: useLabels, copyLabels }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Import failed");
        for (const k of Object.keys(total) as (keyof ImportTotals)[]) total[k] += body[k] ?? 0;
        setProgress({ ...total });
        if (!body.next) break;
        after = body.next;
      }
      toast.success(`Imported ${total.conversations} chats: ${total.booked} booked, ${total.linked} linked to a booking`);
      window.dispatchEvent(new Event("matches-changed"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
    }
    setRunning(false);
  }

  const noBooking = progress ? Math.max(0, progress.booked - progress.linked - progress.suggested) : 0;
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="lbl text-ink">Import older chats</h2>
        <InfoTip className="text-muted" text="Pulls the latest 50 messages of each Messenger chat, with its Business Suite labels. Safe to run again: chats and messages already here are skipped. Imported history never counts toward reply times." />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="lbl">How far back</div>
          <div className="mb-3 mt-1.5 flex flex-wrap gap-1.5">
            {[7, 30, 60, 90].map((d) => (
              <button key={d} disabled={running} onClick={() => setDays(d)} className={cn("rounded-[9px] border px-2.5 py-1 text-[11px] font-semibold", days === d ? "border-ink bg-ink text-bg" : "border-line")}>
                {d} days
              </button>
            ))}
          </div>
          <div className="lbl flex items-center gap-1.5">
            Labels that mean booked <InfoTip text="Your Page's labels from Business Suite. Chats with a ticked label count as booked and go through the match finder. Converted stage and order status can't be read by apps: add a Booked label to those chats in Business Suite first." />
          </div>
          <div className="mb-3 mt-1.5 max-h-48 space-y-1 overflow-y-auto">
            {labelsError && <p className="text-[11px] text-danger">{labelsError}</p>}
            {!labels && !labelsError && <p className="text-[11px] text-muted">Loading labels…</p>}
            {labels?.length === 0 && <p className="text-[11px] text-muted">No labels on the Page.</p>}
            {labels?.map((l) => (
              <label key={l.tagId} className="flex cursor-pointer items-center gap-2 text-[11.5px]">
                <input type="checkbox" checked={l.meansBooked} disabled={running} onChange={() => void toggle(l)} className="accent-[rgb(var(--c-accent))]" />
                {l.name}
                {l.chats > 0 && <span className="font-mono text-[10px] text-muted">{l.chats} chats</span>}
              </label>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[11.5px]">
            <input type="checkbox" checked={copyLabels} disabled={running} onChange={(e) => setCopyLabels(e.target.checked)} className="accent-[rgb(var(--c-accent))]" />
            Copy other labels as tags
          </label>
          <button onClick={run} disabled={running} className="btn btn-primary mt-3">
            <Download className="h-3.5 w-3.5" />
            {running ? "Importing…" : "Import"}
          </button>
        </div>
        {progress && (
          <div className="ticket p-3">
            <div className="lbl !text-card-muted">{running ? "Running · keep this tab open" : "Done"}</div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11.5px]">
              <dt className="text-card-muted">Chats imported</dt><dd className="num text-right font-bold">{progress.conversations.toLocaleString()}</dd>
              <dt className="text-card-muted">Marked booked</dt><dd className="num text-right font-bold">{progress.booked.toLocaleString()}</dd>
              <dt className="text-card-muted">Linked automatically</dt><dd className="num text-right font-bold text-ok">{progress.linked.toLocaleString()}</dd>
              <dt className="text-card-muted">Suggestions to confirm</dt><dd className="num text-right font-bold">{progress.suggested.toLocaleString()}</dd>
              <dt className="text-card-muted">No booking found</dt><dd className="num text-right font-bold text-accent">{noBooking.toLocaleString()}</dd>
              <dt className="text-card-muted">Older, not booked (skipped)</dt><dd className="num text-right font-bold">{progress.skipped.toLocaleString()}</dd>
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}

/** One-time refill of preferred date, visit plan and the other lead fields from stored messages. */
function RereadLeads() {
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<{ chats: number; changed: number } | null>(null);
  async function run() {
    if (!window.confirm("Re-read open chats from the last 30 days for preferred date, visit plan and lead details? Staff edits are kept. Keep this tab open.")) return;
    setRunning(true);
    const total = { chats: 0, changed: 0 };
    setDone({ ...total });
    let cursor: string | null = null;
    try {
      for (let i = 0; i < 200; i++) {
        const res: Response = await fetch("/api/leads/reread", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days: 30, cursor }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Re-read failed");
        total.chats += body.done ?? 0;
        total.changed += body.changed ?? 0;
        setDone({ ...total });
        if (!body.next) break;
        cursor = body.next;
      }
      toast.success(`Re-read ${total.chats} chats, ${total.changed} updated`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Re-read failed");
    }
    setRunning(false);
  }
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="lbl text-ink">Re-read lead details</h2>
        <InfoTip className="text-muted" text="Reads the stored messages of open chats (last 30 days) again for preferred date, walk-in or reserve, package and people. Staff edits are kept. Run once after an update to the rules." />
        {done && <span className="font-mono text-[11px] text-muted">{running ? "Running · " : "Done · "}{done.chats} chats · {done.changed} updated</span>}
        <button onClick={run} disabled={running} className="btn ml-auto">
          <RotateCcw className="h-3.5 w-3.5" />
          {running ? "Reading…" : "Re-read"}
        </button>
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

  if (!data) return <div className="p-6 text-sm text-muted">Loading…</div>;
  const c = data.config;
  const card = "rounded-xl border border-line bg-panel p-4";

  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 md:p-6">
      <h1 className="text-[18px] font-extrabold tracking-tight">Integration health</h1>
      <PageConnection connect={connect} connectedPage={connectedPage} diag={diag} />
      <ImportHistory />
      <RereadLeads />
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <h2 className="mb-2 lbl text-ink">Setup</h2>
          <ul className="space-y-1 text-sm">
            <Check ok={c.appSecret} label="App secret (webhook signatures)" />
            <Check ok={c.verifyToken} label="Webhook verify token" />
            <Check ok={c.systemUserToken} label="System User token" />
            <Check ok={!!c.pageId} label="Facebook Page" detail={c.pageId} />
            <Check ok={!!c.igAccountId} label="Instagram account" detail={c.igAccountId} />
            <Check ok={c.realtime} label="Live updates (Supabase Realtime)" />
            <li className="text-muted">Graph API {c.graphVersion}</li>
          </ul>
        </section>
        <section className={card}>
          <h2 className="mb-2 lbl text-ink">Webhook events</h2>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">Last 24 hours</dt><dd>{data.last24h}</dd>
            <dt className="text-muted">Last received</dt><dd>{data.lastEventAt ? fullTime(data.lastEventAt) : "Never"}</dd>
            <dt className="text-muted">Waiting to retry</dt><dd>{data.pending}</dd>
            <dt className="text-muted">Failed</dt><dd className={data.failed.length ? "font-semibold text-danger" : ""}>{data.counts.failed ?? 0}</dd>
            <dt className="text-muted">Processed (kept 30 days)</dt><dd>{data.counts.processed ?? 0}</dd>
          </dl>
        </section>
      </div>

      <section className={card}>
        <h2 className="mb-2 lbl text-ink">Failed events</h2>
        {data.failed.length === 0 ? (
          <p className="text-sm text-muted">None. Every event was processed.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="py-1 pr-3">Received</th><th className="pr-3">Type</th><th className="pr-3">Attempts</th><th className="pr-3">Error</th><th /></tr>
              </thead>
              <tbody>
                {data.failed.map((f) => (
                  <tr key={f.id} className="border-t border-line align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{fullTime(f.receivedAt)}</td>
                    <td className="pr-3">{f.field}</td>
                    <td className="pr-3">{f.attempts}</td>
                    <td className="max-w-md pr-3 text-xs text-muted">{f.lastError}</td>
                    <td>
                      <button disabled={busy === f.id} onClick={() => replay(f.id)} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs hover:bg-panel2 disabled:opacity-50">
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
        <h2 className="mb-1 lbl text-ink">Reply sources seen</h2>
        <p className="mb-2 text-xs text-muted">
          App ids on outgoing messages. Ids that belong to Meta&apos;s automated replies (instant replies, away messages) go in META_AUTOMATED_APP_IDS so they don&apos;t count as staff responses.
        </p>
        {data.echoAppIds.length === 0 ? (
          <p className="text-sm text-muted">No outgoing messages yet.</p>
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
