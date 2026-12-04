import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { BACKFILL_MAX_DAYS, backfillMessenger } from "@/lib/meta/backfill";
import { labelsErrorMessage } from "@/lib/meta/page-labels";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  days: z.number().int().min(1).max(BACKFILL_MAX_DAYS),
  after: z.string().max(500).optional(),
  labels: z.boolean().optional(),
  copyLabels: z.boolean().optional(),
});

/** One page of the import (Integration health → Import older chats), with Page labels. Owner only. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid import request" }, { status: 400 });
  try {
    return NextResponse.json(await backfillMessenger(parsed.data.days, parsed.data.after, { labels: parsed.data.labels, copyLabels: parsed.data.copyLabels }));
  } catch (e) {
    logError("backfill failed", e);
    const msg = labelsErrorMessage(e);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
