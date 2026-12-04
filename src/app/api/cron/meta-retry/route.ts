import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCronAuthorized } from "@/lib/cron-auth";
import { processDueEvents } from "@/lib/meta/process-event";
import { sendDueReplies } from "@/lib/inbox/send";
import { autoTieLinkedBookings } from "@/lib/attribution/booking-link-server";
import { refreshCustomerTypes } from "@/lib/customers/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RAW_EVENT_RETENTION_DAYS = 30;

/**
 * Every 10 minutes (vercel.json). Cheap when idle: two indexed queries (webhook retries on
 * (status, nextAttemptAt), reply retries on (deliveryStatus, nextSendAt)) that usually return nothing. Also purges handled raw webhook payloads after 30 days, and ties
 * bookings made through a chat's booking link to that chat (one indexed query when there are none),
 * and refreshes new vs repeat for up to 100 chats a customer wrote in since their last check (one
 * small query when none are due).
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { processed } = await processDueEvents(50);
  const { sent } = await sendDueReplies(20);
  const cutoff = new Date(Date.now() - RAW_EVENT_RETENTION_DAYS * 86_400_000);
  const purged = await prisma.webhookEvent.deleteMany({
    where: { status: { in: ["processed", "ignored"] }, receivedAt: { lt: cutoff } },
  });
  const { tied } = await autoTieLinkedBookings();
  const customers = await refreshCustomerTypes();
  return NextResponse.json({ processed, repliesRetried: sent, purged: purged.count, bookingsTied: tied, customerTypes: customers.changed });
}
