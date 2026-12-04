import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/require-permission";
import { listConversations, STATUS_FILTERS } from "@/lib/inbox/queries";
import { LEAD_STAGES } from "@/lib/leads/stages";

export const dynamic = "force-dynamic";

const Query = z.object({
  status: z.enum(STATUS_FILTERS).default("open"),
  platform: z.enum(["messenger", "instagram"]).optional(),
  mine: z.literal("1").optional(),
  unassigned: z.literal("1").optional(),
  q: z.string().trim().max(100).optional(),
  tag: z.string().max(40).optional(),
  sla: z.enum(["waiting", "overdue"]).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  priority: z.enum(["hot", "warm", "cold", "followup"]).optional(),
  cursor: z.string().datetime().optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  const q = parsed.data;
  const data = await listConversations(guard.session, {
    status: q.status,
    platform: q.platform,
    mine: !!q.mine,
    unassigned: !!q.unassigned,
    q: q.q || undefined,
    tagId: q.tag || undefined,
    sla: q.sla,
    stage: q.stage,
    priority: q.priority,
    cursor: q.cursor,
  });
  return NextResponse.json(data);
}
