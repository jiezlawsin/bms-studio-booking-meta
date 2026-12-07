import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { rereadOpenLeads } from "@/lib/leads/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ days: z.number().int().min(1).max(90), cursor: z.string().max(40).nullable() });

/**
 * One batch (40 chats) of "Re-read lead details": refills preferred date, visit plan and the other
 * automatic lead fields from stored messages. The page calls again with `next` until it's null.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  return NextResponse.json(await rereadOpenLeads(parsed.data.days, parsed.data.cursor));
}
