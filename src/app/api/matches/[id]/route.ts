import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { confirmSuggestion, rejectSuggestion } from "@/lib/attribution/actions";

export const dynamic = "force-dynamic";

const Body = z.object({ action: z.enum(["confirm", "reject"]) });

/** Confirm ("yes, this chat") or reject ("not this chat") one suggestion. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  if (!guard.session.user.permissions.includes("inbox.view_all")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = parsed.data.action === "confirm" ? await confirmSuggestion(guard.session, params.id) : await rejectSuggestion(guard.session, params.id);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
