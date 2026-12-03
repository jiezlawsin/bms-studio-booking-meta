import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { syncAds } from "@/lib/meta/ads-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily at 04:00 Manila (last 3 days, which Meta still corrects) and Sundays at 04:30 (last 28
 * days, to catch later corrections). See vercel.json. About 5-10 Graph calls per run.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const days = Number(req.nextUrl.searchParams.get("days") ?? 3) || 3;
  return NextResponse.json(await syncAds(days));
}
