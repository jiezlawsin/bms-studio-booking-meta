import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { BACKFILL_MAX_DAYS, backfillMessenger } from "@/lib/meta/backfill";
import { GraphApiError } from "@/lib/meta/graph-client";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ days: z.number().int().min(1).max(BACKFILL_MAX_DAYS), after: z.string().max(500).optional() });

/** One page of the go-live import (Integration health → Import recent chats). Owner only. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid import request" }, { status: 400 });
  try {
    return NextResponse.json(await backfillMessenger(parsed.data.days, parsed.data.after));
  } catch (e) {
    logError("backfill failed", e);
    const msg = e instanceof GraphApiError ? `Meta: ${e.message}` : e instanceof Error ? e.message : "Import failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
