import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runMatchFinder } from "@/lib/attribution/matcher-server";
import { refreshLeads } from "@/lib/leads/server";
import { runBookedChatMatcher } from "@/lib/attribution/booked-chats";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Hourly (vercel.json). Looks at bookings from the last 14 days that have no chat tie: new ones,
 * and ones made in the last 3 days again (their chat may arrive after). Usually a handful of
 * bookings, about 3 queries each; nothing to do = one indexed query. Then refreshes lead stages
 * ("went quiet") and Hot/Warm/Cold for chats active in the last 30 days: 2 reads per 500 chats,
 * writes only rows that changed. Then booked chats with no booking that are due a look (new marks,
 * and marks under 45 days old once a day): up to 25, ~4 queries each; none due = one count-sized query.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const matches = await runMatchFinder(new Date(Date.now() - 14 * 86_400_000), 40);
  const leads = await refreshLeads();
  const booked = await runBookedChatMatcher(25);
  return NextResponse.json({ ...matches, leads, booked });
}
