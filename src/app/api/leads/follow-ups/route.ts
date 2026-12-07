import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { loadFollowUps } from "@/lib/leads/follow-ups-server";

export const dynamic = "force-dynamic";

/** Follow-ups page data: 6 small indexed queries. Read on page open and on Refresh only. */
export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await loadFollowUps(guard.session));
}
