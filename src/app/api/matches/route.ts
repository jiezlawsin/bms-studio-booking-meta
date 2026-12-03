import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { matchesPageData } from "@/lib/attribution/matches-view";

export const dynamic = "force-dynamic";

/** Booking matches: needs inbox.view_all (it lists every staff member's chats). */
export async function GET() {
  const guard = await requirePermission("inbox.view_all");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await matchesPageData());
}
