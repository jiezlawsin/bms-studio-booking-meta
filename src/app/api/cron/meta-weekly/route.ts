import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { saveRecentWeeks } from "@/lib/weekly/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Monday 8:05 AM Manila (vercel.json, 00:05 UTC). Saves the week that just ended and re-saves the
 * 4 before it, so late booking links and Meta's corrections land; weeks older than 5 stay as saved.
 * 5 weeks x ~11 small queries, 5 upserts of ~2 KB: once a week.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const weeks = await saveRecentWeeks();
  return NextResponse.json({ saved: weeks });
}
