"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";

/** Owner-only: pull the last N days from Meta now (also the first-time 90-day backfill). */
export function SyncButton({ days }: { days: number }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function run() {
    setBusy(true);
    const res = await fetch("/api/marketing/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days }) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) toast.success(`Synced ${body.rows} daily rows from Meta`);
    else toast.error(body.status === "not_configured" ? "Ads sync isn't set up yet (META_AD_ACCOUNT_ID / META_ADS_TOKEN)" : body.error ?? "Sync failed");
    router.refresh();
  }
  return (
    <button onClick={run} disabled={busy} className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2.5 py-1 text-xs font-medium disabled:opacity-50 dark:border-stone-700">
      <RefreshCw className={busy ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
      {busy ? "Syncing…" : `Sync last ${days} days`}
    </button>
  );
}
