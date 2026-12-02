import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { processWebhookEvent } from "@/lib/meta/process-event";

export const dynamic = "force-dynamic";

/** Replays one failed webhook event (dead letter) after the cause is fixed. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const body = z.object({ id: z.string().min(1) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const row = await prisma.webhookEvent.updateMany({
    where: { id: body.data.id, status: "failed" },
    data: { status: "pending", attempts: 0, nextAttemptAt: new Date() },
  });
  if (row.count === 0) return NextResponse.json({ error: "Not a failed event" }, { status: 404 });
  await processWebhookEvent(body.data.id);
  const after = await prisma.webhookEvent.findUnique({ where: { id: body.data.id }, select: { status: true, lastError: true } });
  return NextResponse.json(after);
}
