import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { visibilityWhere } from "@/lib/inbox/queries";
import { ensureBookingLink } from "@/lib/attribution/booking-link-server";

export const dynamic = "force-dynamic";

/** This chat's booking link (makes the code on first use). Bookings made through it tie to this chat. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const visible = await prisma.conversation.findFirst({ where: { AND: [{ id: params.id }, visibilityWhere(guard.session)] }, select: { id: true } });
  if (!visible) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  const link = await ensureBookingLink(params.id);
  return link ? NextResponse.json(link) : NextResponse.json({ error: "Couldn't make a booking link" }, { status: 500 });
}
