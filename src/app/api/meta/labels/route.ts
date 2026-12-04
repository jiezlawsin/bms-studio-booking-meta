import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { fetchPageLabels, labelsErrorMessage, tagsForLabels } from "@/lib/meta/page-labels";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * The Page's labels (Business Suite) as tags, with which ones mean booked and how many chats here
 * carry each. One Graph call plus two small queries; only the import panel calls it.
 */
export async function GET() {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  try {
    const labels = await fetchPageLabels();
    const tags = await tagsForLabels(labels);
    const counts = await prisma.conversationTag.groupBy({ by: ["tagId"], where: { tagId: { in: Array.from(tags.values()).map((t) => t.id) } }, _count: { _all: true } });
    const n = new Map(counts.map((c) => [c.tagId, c._count._all]));
    return NextResponse.json({
      labels: labels
        .map((l) => {
          const t = tags.get(l.id)!;
          return { tagId: t.id, name: l.name, meansBooked: t.meansBooked, chats: n.get(t.id) ?? 0 };
        })
        .sort((a, b) => Number(b.meansBooked) - Number(a.meansBooked) || a.name.localeCompare(b.name)),
    });
  } catch (e) {
    logError("page labels failed", e);
    return NextResponse.json({ error: labelsErrorMessage(e) }, { status: 502 });
  }
}

const Body = z.object({ tagId: z.string().min(1).max(64), meansBooked: z.boolean() });

/** Tick or untick "means booked" on a label's tag. Affects the next import (and re-imports). */
export async function PUT(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = await prisma.tag.updateMany({ where: { id: parsed.data.tagId }, data: { meansBooked: parsed.data.meansBooked } });
  return r.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Label not found" }, { status: 404 });
}
