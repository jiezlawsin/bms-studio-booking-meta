import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { ADS_MAX_SYNC_DAYS, syncAds } from "@/lib/meta/ads-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ days: z.number().int().min(1).max(ADS_MAX_SYNC_DAYS) });

/** "Sync now" on the Marketing page (owner): also the first-time backfill of up to 90 days. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid sync request" }, { status: 400 });
  const result = await syncAds(parsed.data.days, "ads_manual");
  return NextResponse.json(result, { status: result.status === "ok" ? 200 : result.status === "not_configured" ? 409 : 502 });
}
