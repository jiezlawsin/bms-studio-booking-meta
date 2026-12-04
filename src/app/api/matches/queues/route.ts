import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { matchQueuesData } from "@/lib/attribution/matches-view";

export const dynamic = "force-dynamic";

/** "Booked, no booking" and "Bookings, no chat" lists for the Booking matches page. */
export async function GET() {
  const guard = await requirePermission("inbox.view_all");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await matchQueuesData());
}
