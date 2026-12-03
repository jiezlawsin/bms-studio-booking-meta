import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { TAG_COLORS } from "@/lib/inbox/tag-colors";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const rows = await prisma.tag.findMany({
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    select: { id: true, name: true, color: true, isSystem: true, _count: { select: { conversations: true } } },
  });
  const tags = rows.map(({ _count, ...t }) => ({ ...t, conversationCount: _count.conversations }));
  return NextResponse.json({ tags });
}

const Body = z.object({ name: z.string().trim().min(1).max(40), color: z.enum(TAG_COLORS).default("stone") });

/** Create a tag. Managed by staff with inbox.manage_settings so the list stays tidy. */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid tag" }, { status: 400 });
  try {
    const tag = await prisma.tag.create({ data: parsed.data, select: { id: true, name: true, color: true, isSystem: true } });
    return NextResponse.json({ tag });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: "A tag with that name exists" }, { status: 409 });
    throw e;
  }
}
