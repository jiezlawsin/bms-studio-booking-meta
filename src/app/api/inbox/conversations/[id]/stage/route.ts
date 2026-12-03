import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { prisma } from "@/lib/prisma";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { LEAD_STAGES, LOST_REASONS } from "@/lib/leads/stages";
import { releaseStageToAuto, setStageByStaff } from "@/lib/leads/server";

export const dynamic = "force-dynamic";

const Body = z.union([
  z.object({ stage: z.enum(LEAD_STAGES), lostReason: z.enum(LOST_REASONS).nullable().optional() }),
  z.object({ auto: z.literal(true) }),
]);

/** Staff set a chat's lead stage by hand, or hand it back to the automatic rules ({ auto: true }). */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid stage" }, { status: 400 });
  const visible = await prisma.conversation.findFirst({ where: { AND: [{ id: params.id }, visibilityWhere(guard.session)] }, select: { id: true } });
  if (!visible) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  const actor = { userId: guard.session.user.id, name: actorName(guard.session) };
  const ok =
    "auto" in parsed.data
      ? await releaseStageToAuto(params.id, actor)
      : await setStageByStaff(params.id, parsed.data.stage, parsed.data.stage === "lost" ? parsed.data.lostReason ?? null : null, actor);
  if (!ok) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
