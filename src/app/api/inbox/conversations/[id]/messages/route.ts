import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { MAX_REPLY_LENGTH, sendReply } from "@/lib/inbox/send";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const Body = z.object({ text: z.string().min(1).max(MAX_REPLY_LENGTH), clientId: z.string().min(8).max(64) });

/** Send a text reply. Returns the stored message's status: sent, queued (retrying) or failed. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid message" }, { status: 400 });
  const r = await sendReply(guard.session, params.id, parsed.data.text, parsed.data.clientId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
