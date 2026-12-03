import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasPermission, requirePermission } from "@/lib/require-permission";
import { getConversation, replyWindowEndsAt } from "@/lib/inbox/queries";
import { replyMode } from "@/lib/inbox/reply-window";
import { assignConversation, setConversationStatus } from "@/lib/inbox/actions";
import { bookingsForContact, listActiveStaff } from "@/lib/booking-read";
import { attributionContext } from "@/lib/attribution/actions";
import { parseLeadFields } from "@/lib/leads/fields";
import { bookingLinkState, latestAdChain } from "@/lib/inbox/lead-panel";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const conversation = await getConversation(guard.session, params.id);
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [bookings, staff, allTags, attribution] = await Promise.all([
    prisma.bookingAttribution
      .findMany({ where: { conversationId: conversation.id }, select: { bookingId: true } })
      .then((tied) => bookingsForContact(conversation.contact.customerEmail, conversation.contact.customerPhone, tied.map((t) => t.bookingId))),
    listActiveStaff(),
    prisma.tag.findMany({ orderBy: [{ isSystem: "desc" }, { name: "asc" }], select: { id: true, name: true, color: true, isSystem: true } }),
    attributionContext(conversation.contactId, conversation.id, { email: conversation.contact.customerEmail, phone: conversation.contact.customerPhone }),
  ]);
  const names = Object.fromEntries(staff.map((s) => [s.id, s.name ?? s.email]));
  const mode = replyMode(conversation.lastCustomerMessageAt);
  const [bookingLink, adChain] = await Promise.all([
    bookingLinkState(conversation, bookings, attribution.attributions).catch(() => null),
    latestAdChain(conversation.platform, attribution.referrals, hasPermission(guard.session, "marketing.view")).catch(() => null),
  ]);
  return NextResponse.json({
    conversation,
    lead: parseLeadFields(conversation.leadFields),
    bookingLink,
    adChain,
    bookings,
    staffNames: names,
    staff: staff.map((s) => ({ id: s.id, name: s.name ?? s.email })),
    allTags,
    attribution,
    replyWindowEndsAt: replyWindowEndsAt(conversation.lastCustomerMessageAt),
    replyMode: mode.kind,
    replyModeEndsAt: mode.kind === "closed" ? null : mode.endsAt,
  });
}

const Patch = z.object({
  status: z.enum(["open", "pending", "resolved"]).optional(),
  assignedUserId: z.string().min(1).max(64).nullable().optional(),
});

/** Status (needs inbox.reply) and assignment (needs inbox.assign, or inbox.reply to take it yourself). */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { status, assignedUserId } = parsed.data;
  const s = guard.session;

  if (assignedUserId !== undefined) {
    const selfAssign = assignedUserId === s.user.id && hasPermission(s, "inbox.reply");
    if (!hasPermission(s, "inbox.assign") && !selfAssign) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const r = await assignConversation(s, params.id, assignedUserId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  }
  if (status) {
    if (!hasPermission(s, "inbox.reply")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const r = await setConversationStatus(s, params.id, status);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  }
  return NextResponse.json({ ok: true });
}
