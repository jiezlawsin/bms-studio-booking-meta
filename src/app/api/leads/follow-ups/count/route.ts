import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { countFollowUpsToday } from "@/lib/leads/follow-ups-server";

export const dynamic = "force-dynamic";

/** Sidebar badge: shoot date today or follow-up due, not followed up yet. One count, cached 60s. */
export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  return NextResponse.json({ count: await countFollowUpsToday(guard.session) }, { headers: { "Cache-Control": "private, max-age=60" } });
}
