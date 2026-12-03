import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { purgeOldData } from "@/lib/meta/retention";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily at 03:00 Manila (vercel.json, 19:00 UTC): deletes chats, messages and related rows older
 * than 90 days. One invocation a day; a handful of batched DELETEs that touch nothing on most days.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await purgeOldData());
}
