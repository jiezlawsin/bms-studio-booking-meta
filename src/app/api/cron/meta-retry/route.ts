import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCronAuthorized } from "@/lib/cron-auth";
import { processDueEvents } from "@/lib/meta/process-event";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RAW_EVENT_RETENTION_DAYS = 30;

/**
 * Every 10 minutes (vercel.json). Cheap when idle: one indexed query on (status, nextAttemptAt)
 * that usually returns nothing. Also purges handled raw webhook payloads after 30 days.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { processed } = await processDueEvents(50);
  const cutoff = new Date(Date.now() - RAW_EVENT_RETENTION_DAYS * 86_400_000);
  const purged = await prisma.webhookEvent.deleteMany({
    where: { status: { in: ["processed", "ignored"] }, receivedAt: { lt: cutoff } },
  });
  return NextResponse.json({ processed, purged: purged.count });
}
