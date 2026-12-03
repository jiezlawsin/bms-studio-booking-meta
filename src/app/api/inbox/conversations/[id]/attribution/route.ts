import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { attributeBooking, removeAttribution } from "@/lib/attribution/actions";

export const dynamic = "force-dynamic";

const Body = z.object({ bookingId: z.string().min(1).max(64), reason: z.string().max(300).nullable().optional() });

/** Attribute one of this customer's bookings to the chat (staff click; audited). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = await attributeBooking(guard.session, params.id, parsed.data.bookingId, parsed.data.reason ?? null);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const bookingId = req.nextUrl.searchParams.get("bookingId");
  if (!bookingId) return NextResponse.json({ error: "bookingId required" }, { status: 400 });
  const r = await removeAttribution(guard.session, params.id, bookingId);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
