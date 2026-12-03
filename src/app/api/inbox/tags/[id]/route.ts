import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { TAG_COLORS } from "@/lib/inbox/tag-colors";

export const dynamic = "force-dynamic";

const Body = z.object({ name: z.string().trim().min(1).max(40).optional(), color: z.enum(TAG_COLORS).optional() });

/** Rename or recolour a tag. System tags (Qualified) keep their name because reports rely on it. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid tag" }, { status: 400 });
  const tag = await prisma.tag.findUnique({ where: { id: params.id } });
  if (!tag) return NextResponse.json({ error: "Tag not found" }, { status: 404 });
  if (tag.isSystem && parsed.data.name && parsed.data.name !== tag.name) {
    return NextResponse.json({ error: "Built-in tags can't be renamed" }, { status: 400 });
  }
  try {
    const updated = await prisma.tag.update({ where: { id: tag.id }, data: parsed.data, select: { id: true, name: true, color: true, isSystem: true } });
    return NextResponse.json({ tag: updated });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: "A tag with that name exists" }, { status: 409 });
    throw e;
  }
}

/** Deletes a tag and removes it from every conversation. Built-in tags can't be deleted. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const tag = await prisma.tag.findUnique({ where: { id: params.id } });
  if (!tag) return NextResponse.json({ error: "Tag not found" }, { status: 404 });
  if (tag.isSystem) return NextResponse.json({ error: "Built-in tags can't be deleted" }, { status: 400 });
  await prisma.tag.delete({ where: { id: tag.id } });
  return NextResponse.json({ ok: true });
}
