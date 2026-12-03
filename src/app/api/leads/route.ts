import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { loadBoard } from "@/lib/leads/board";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  return NextResponse.json(await loadBoard(guard.session, req.nextUrl.searchParams.get("side") === "1"));
}
