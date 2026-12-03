import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { loadSlaConfig, SlaSettingsBody } from "@/lib/sla/settings";

export const dynamic = "force-dynamic";

/** SLA targets and chat hours. Readable by anyone with inbox access (the inbox needs them for labels). */
export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  return NextResponse.json({ settings: await loadSlaConfig() });
}

/** Changes apply to obligations opened from now on; running timers keep the due time they started with. */
export async function PUT(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = SlaSettingsBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid SLA settings" }, { status: 400 });
  const { chatHours, ...rest } = parsed.data;
  const data = { ...rest, chatHours: chatHours ?? Prisma.DbNull, updatedByUserId: guard.session.user.id };
  await prisma.slaSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  return NextResponse.json({ settings: await loadSlaConfig() });
}
