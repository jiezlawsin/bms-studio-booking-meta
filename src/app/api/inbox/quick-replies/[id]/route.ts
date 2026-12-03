import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { QuickReplyBody } from "@/lib/inbox/quick-replies";

export const dynamic = "force-dynamic";

const missing = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = QuickReplyBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid quick reply" }, { status: 400 });
  try {
    const quickReply = await prisma.quickReply.update({ where: { id: params.id }, data: parsed.data, select: { id: true, shortcut: true, title: true, body: true, updatedAt: true } });
    return NextResponse.json({ quickReply });
  } catch (e) {
    if (missing(e)) return NextResponse.json({ error: "Quick reply not found" }, { status: 404 });
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: `/${parsed.data.shortcut} already exists` }, { status: 409 });
    throw e;
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  try {
    await prisma.quickReply.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (missing(e)) return NextResponse.json({ error: "Quick reply not found" }, { status: 404 });
    throw e;
  }
}
