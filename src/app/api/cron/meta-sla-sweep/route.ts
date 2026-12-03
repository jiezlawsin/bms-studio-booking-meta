import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { sweepSlaAlerts } from "@/lib/sla/sweep";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Every minute (vercel.json). Countdowns in the inbox run in the browser; this only sends the
 * "reply soon" and "overdue" alerts. Idle cost: two indexed queries on sla_obligations
 * (closedAt, warnAt / dueAt) that return nothing, ~1,440 invocations a day.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sweepSlaAlerts());
}
