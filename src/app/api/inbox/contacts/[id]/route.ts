import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logWarn } from "@/lib/logger";
import { requirePermission } from "@/lib/require-permission";
import { LinkCustomerBody } from "@/lib/inbox/customer-link";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { broadcastInbox } from "@/lib/realtime";
import { contactPhotoPath, removeImages } from "@/lib/media-store";
import { refreshCustomerTypes } from "@/lib/customers/server";

export const dynamic = "force-dynamic";

/**
 * A customer asked (in chat or by email) for their data to be deleted. Removes the contact and,
 * by cascade, their conversation, messages, attachments, notes and tags. Owner-level permission.
 */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const { count } = await prisma.metaContact.deleteMany({ where: { id: params.id } });
  if (!count) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await removeImages([contactPhotoPath(params.id)]);
  logWarn("customer data deleted by staff", { contactId: params.id, by: guard.session.user.id });
  return NextResponse.json({ ok: true });
}

/**
 * Link the chat contact to a booking customer by email and/or phone (or clear them). Only this
 * app's contact row changes; bookings are matched on read. The audit event records which fields
 * changed, not their values.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = LinkCustomerBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid details" }, { status: 400 });
  const conversations = await prisma.conversation.findMany({
    where: { AND: [{ contactId: params.id }, visibilityWhere(guard.session)] },
    select: { id: true, platform: true },
  });
  if (!conversations.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const contact = await prisma.metaContact.findUnique({ where: { id: params.id }, select: { customerEmail: true, customerPhone: true } });
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data = parsed.data;
  const changed = (["customerEmail", "customerPhone"] as const).filter((k) => data[k] !== undefined && data[k] !== contact[k]);
  if (!changed.length) return NextResponse.json({ ok: true });
  const linked = { email: !!(data.customerEmail !== undefined ? data.customerEmail : contact.customerEmail), phone: !!(data.customerPhone !== undefined ? data.customerPhone : contact.customerPhone) };
  await prisma.$transaction([
    prisma.metaContact.update({ where: { id: params.id }, data }),
    ...conversations.map((c) =>
      prisma.conversationEvent.create({
        data: { conversationId: c.id, type: "customer_linked", actorUserId: guard.session.user.id, actorName: actorName(guard.session), after: { changed, ...linked } },
      })
    ),
  ]);
  await refreshCustomerTypes(conversations.map((c) => c.id));
  for (const c of conversations) await broadcastInbox({ type: "conversation_updated", conversationId: c.id, platform: c.platform, inbound: false });
  return NextResponse.json({ ok: true });
}
