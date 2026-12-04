import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { unmarkBooked } from "@/lib/leads/server";
import { findBookingForChat } from "@/lib/attribution/booked-chats";

export const dynamic = "force-dynamic";

const Body = z.object({ action: z.enum(["not_booked", "find"]) });

/** A booked chat with no booking: "Not booked" (clears the mark) or "find" (run the match finder now). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const visible = await prisma.conversation.findFirst({ where: { AND: [{ id: params.id }, visibilityWhere(guard.session)] }, select: { id: true } });
  if (!visible) return NextResponse.json({ error: "Chat not found" }, { status: 404 });
  if (parsed.data.action === "find") return NextResponse.json({ result: await findBookingForChat(params.id) });
  const tied = await prisma.bookingAttribution.count({ where: { conversationId: params.id } });
  if (tied) return NextResponse.json({ error: "A booking is tied to this chat. Remove it first." }, { status: 409 });
  await unmarkBooked(params.id, { userId: guard.session.user.id, name: actorName(guard.session) });
  return NextResponse.json({ ok: true });
}
