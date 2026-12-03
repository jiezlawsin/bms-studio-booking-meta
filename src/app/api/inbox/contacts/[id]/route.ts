import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logWarn } from "@/lib/logger";
import { requirePermission } from "@/lib/require-permission";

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
  logWarn("customer data deleted by staff", { contactId: params.id, by: guard.session.user.id });
  return NextResponse.json({ ok: true });
}
