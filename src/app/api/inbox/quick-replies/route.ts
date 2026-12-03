import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { QuickReplyBody } from "@/lib/inbox/quick-replies";

export const dynamic = "force-dynamic";

const select = { id: true, shortcut: true, title: true, body: true, updatedAt: true } as const;

/** All quick replies. A handful of rows; the reply box loads them once per page view. */
export async function GET() {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const quickReplies = await prisma.quickReply.findMany({ orderBy: { shortcut: "asc" }, select });
  return NextResponse.json({ quickReplies });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = QuickReplyBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid quick reply" }, { status: 400 });
  try {
    const quickReply = await prisma.quickReply.create({ data: { ...parsed.data, createdByUserId: guard.session.user.id }, select });
    return NextResponse.json({ quickReply });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: `/${parsed.data.shortcut} already exists` }, { status: 409 });
    throw e;
  }
}
