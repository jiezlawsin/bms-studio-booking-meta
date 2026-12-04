import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { markNoChat, undoNoChat } from "@/lib/attribution/booked-chats";
import { NO_CHAT_REASONS, type NoChatReason } from "@/lib/attribution/booked-match";

export const dynamic = "force-dynamic";

const Body = z.object({ bookingId: z.string().min(1).max(64), reason: z.enum(Object.keys(NO_CHAT_REASONS) as [NoChatReason, ...NoChatReason[]]) });

async function guardStaff() {
  const guard = await requirePermission("inbox.reply");
  if (guard.ok && !guard.session.user.permissions.includes("inbox.view_all")) return { ok: false as const, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return guard;
}

/** "Not from a chat" on a booking (walk-in, website, referral, other). */
export async function POST(req: NextRequest) {
  const guard = await guardStaff();
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = await markNoChat(guard.session, parsed.data.bookingId, parsed.data.reason);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}

/** Undo: back on the "Bookings, no chat" list. */
export async function DELETE(req: NextRequest) {
  const guard = await guardStaff();
  if (!guard.ok) return guard.response;
  const bookingId = req.nextUrl.searchParams.get("bookingId");
  if (!bookingId) return NextResponse.json({ error: "bookingId required" }, { status: 400 });
  await undoNoChat(bookingId);
  return NextResponse.json({ ok: true });
}
