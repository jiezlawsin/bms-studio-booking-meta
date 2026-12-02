import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { addNote, MAX_NOTE_LENGTH } from "@/lib/inbox/actions";

export const dynamic = "force-dynamic";

const Body = z.object({ body: z.string().min(1).max(MAX_NOTE_LENGTH) });

/** Internal note: visible to staff only, never sent to Meta. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid note" }, { status: 400 });
  const r = await addNote(guard.session, params.id, parsed.data.body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
