import { NextResponse } from "next/server";
import { hasPermission, requirePermission } from "@/lib/require-permission";
import { loadDeskStats } from "@/lib/inbox/desk-stats";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await loadDeskStats(hasPermission(guard.session, "marketing.view")));
}
