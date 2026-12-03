import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { loadDeskStats } from "@/lib/inbox/desk-stats";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  // The footer shows no money (jiez, 2026-12-03), so skip the spend and payment reads.
  return NextResponse.json(await loadDeskStats(false));
}
