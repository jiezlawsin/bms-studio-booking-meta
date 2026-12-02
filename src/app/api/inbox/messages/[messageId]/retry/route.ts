import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { retryFailed } from "@/lib/inbox/send";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(_req: Request, { params }: { params: { messageId: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const r = await retryFailed(guard.session, params.messageId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
