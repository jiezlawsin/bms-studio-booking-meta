import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/require-permission";
import { prisma } from "@/lib/prisma";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { LEAD_FIELD_KEYS, LEAD_FIELD_LABEL, parseLeadFields, releaseField, setFieldByStaff } from "@/lib/leads/fields";
import { saveLeadFields } from "@/lib/leads/server";

export const dynamic = "force-dynamic";

const Body = z.union([
  // Staff correct a field (an empty value means "none" and stops auto-fill for it).
  z.object({ field: z.enum(LEAD_FIELD_KEYS), value: z.string().max(120) }),
  // Hand a field back to auto-fill.
  z.object({ field: z.enum(LEAD_FIELD_KEYS), auto: z.literal(true) }),
  // Set or clear the follow-up time.
  z.object({ followUpAt: z.string().datetime().nullable() }),
]);

/** Lead details edited by staff. Each change is an audit event naming the field (not its value). */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const row = await prisma.conversation.findFirst({ where: { AND: [{ id: params.id }, visibilityWhere(guard.session)] }, select: { id: true, leadFields: true, leadStage: true } });
  if (!row) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const name = actorName(guard.session);
  const now = new Date();
  let lf = parseLeadFields(row.leadFields);
  let what: string;
  const b = parsed.data;
  if ("followUpAt" in b) {
    if (b.followUpAt && (row.leadStage === "booked" || row.leadStage === "lost")) return NextResponse.json({ error: "This chat is already booked or lost" }, { status: 400 });
    lf = { ...lf, followUp: b.followUpAt ? { at: new Date(b.followUpAt).toISOString(), by: "staff", byName: name } : null };
    what = b.followUpAt ? "Follow-up set" : "Follow-up cleared";
  } else if ("auto" in b) {
    lf = releaseField(lf, b.field);
    what = `${LEAD_FIELD_LABEL[b.field]} back to automatic`;
  } else {
    lf = setFieldByStaff(lf, b.field, b.value, name, now);
    what = `${LEAD_FIELD_LABEL[b.field]} edited`;
  }
  await saveLeadFields(row.id, lf);
  await prisma.conversationEvent.create({
    data: { conversationId: row.id, type: "lead_edited", actorUserId: guard.session.user.id, actorName: name, after: { what } as Prisma.InputJsonValue },
  });
  return NextResponse.json({ ok: true, lead: lf });
}
