import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { linkByStaff } from "@/lib/attribution/booked-chats";

export const dynamic = "force-dynamic";

const Body = z.object({ conversationId: z.string().min(1).max(64), bookingId: z.string().min(1).max(64) });

/** Staff link a booking and a chat from either "to match" list. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  if (!guard.session.user.permissions.includes("inbox.view_all")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = await linkByStaff(guard.session, parsed.data.conversationId, parsed.data.bookingId);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
