import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { setConversationTags } from "@/lib/inbox/actions";

export const dynamic = "force-dynamic";

const Body = z.object({ tagIds: z.array(z.string().min(1).max(40)).max(20) });

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid tags" }, { status: 400 });
  const r = await setConversationTags(guard.session, params.id, parsed.data.tagIds);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
