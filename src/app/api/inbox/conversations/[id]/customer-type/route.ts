import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { broadcastInbox } from "@/lib/realtime";
import { CUSTOMER_ACTIONS, setCustomerType } from "@/lib/customers/server";

export const dynamic = "force-dynamic";

const Body = z.object({ action: z.enum(CUSTOMER_ACTIONS) });

/** New vs repeat from the lead panel: mark new/repeat, back to auto, or answer a name match. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const conv = await prisma.conversation.findFirst({ where: { AND: [{ id: params.id }, visibilityWhere(guard.session)] }, select: { id: true, platform: true } });
  if (!conv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = await setCustomerType(conv.id, parsed.data.action, { id: guard.session.user.id, name: actorName(guard.session) });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  await broadcastInbox({ type: "conversation_updated", conversationId: conv.id, platform: conv.platform, inbound: false });
  return NextResponse.json({ ok: true });
}
