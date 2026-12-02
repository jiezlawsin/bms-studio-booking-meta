import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { getConversation, replyWindowEndsAt } from "@/lib/inbox/queries";
import { bookingsForContact, listActiveStaff } from "@/lib/booking-read";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const conversation = await getConversation(guard.session, params.id);
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [bookings, staff] = await Promise.all([
    bookingsForContact(conversation.contact.customerEmail, conversation.contact.customerPhone),
    listActiveStaff(),
  ]);
  const names = Object.fromEntries(staff.map((s) => [s.id, s.name ?? s.email]));
  return NextResponse.json({
    conversation,
    bookings,
    staffNames: names,
    replyWindowEndsAt: replyWindowEndsAt(conversation.lastCustomerMessageAt),
  });
}
