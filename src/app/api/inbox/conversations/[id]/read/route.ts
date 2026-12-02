import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { visibilityWhere } from "@/lib/inbox/queries";

export const dynamic = "force-dynamic";

/** Marks a conversation read when staff open it. One indexed update; no-op if already 0. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  await prisma.conversation.updateMany({
    where: { AND: [{ id: params.id, unreadCount: { gt: 0 } }, visibilityWhere(guard.session)] },
    data: { unreadCount: 0 },
  });
  return NextResponse.json({ ok: true });
}
