import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runMatchFinder } from "@/lib/attribution/matcher-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Hourly (vercel.json). Looks at bookings from the last 14 days that have no chat tie: new ones,
 * and ones made in the last 3 days again (their chat may arrive after). Usually a handful of
 * bookings, about 3 queries each; nothing to do = one indexed query.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await runMatchFinder(new Date(Date.now() - 14 * 86_400_000), 40));
}
