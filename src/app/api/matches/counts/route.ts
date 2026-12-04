import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { matchQueueCounts } from "@/lib/attribution/booked-chats";

export const dynamic = "force-dynamic";

/** Sidebar badge: booked chats with no booking + bookings with no chat. Two count queries. */
export async function GET() {
  const guard = await requirePermission("inbox.view_all");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await matchQueueCounts(), { headers: { "Cache-Control": "private, max-age=60" } });
}
