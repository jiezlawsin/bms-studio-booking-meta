/** Follow-ups page loader (see ./follow-ups.ts): 6 small indexed queries per page open. */
import type { Session } from "next-auth";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { visibilityWhere } from "@/lib/inbox/queries";
import { parseLeadFields } from "./fields";
import { addDays, buildStrip, dayStart, manilaDay, PASSED_DAYS, STRIP_DAYS, type FollowUpData, type FollowUpRow } from "./follow-ups";

const NO_DAY_DAYS = 30;
const LIST_CAP = 80;

const SELECT = {
  id: true, platform: true, leadPriority: true, leadStage: true, assignedUserId: true, prefDate: true, prefDateKind: true, visitPlan: true, leadFields: true,
  lastMessageAt: true, lastCustomerMessageAt: true, lastStaffReplyAt: true, followUpAt: true, slaDueAt: true, lastMessagePreview: true, contactId: true,
  contact: { select: { name: true, username: true, photoPath: true } },
} as const satisfies Prisma.ConversationSelect;

type Row = Prisma.ConversationGetPayload<{ select: typeof SELECT }>;

function toRow(c: Row): FollowUpRow {
  const f = parseLeadFields(c.leadFields).fields;
  return {
    id: c.id,
    name: c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Customer"),
    contactId: c.contactId,
    hasPhoto: !!c.contact.photoPath,
    platform: c.platform,
    priority: c.leadPriority,
    stage: c.leadStage,
    assignedUserId: c.assignedUserId,
    day: c.prefDate ? c.prefDate.toISOString().slice(0, 10) : null,
    dateKind: c.prefDateKind,
    dateLabel: f.date?.value?.trim() || null,
    dateEvidence: f.date?.evidence ?? null,
    visit: c.visitPlan,
    lead: [f.package?.value, f.people?.value ? `${f.people.value} pax` : null].filter((x) => x && x.trim()).join(" · "),
    lastMessageAt: c.lastMessageAt.toISOString(),
    lastCustomerMessageAt: c.lastCustomerMessageAt?.toISOString() ?? null,
    lastStaffReplyAt: c.lastStaffReplyAt?.toISOString() ?? null,
    followUpAt: c.followUpAt?.toISOString() ?? null,
    slaDueAt: c.slaDueAt?.toISOString() ?? null,
    preview: c.lastMessagePreview,
  };
}

const OPEN: Prisma.ConversationWhereInput = { leadStage: { notIn: ["booked", "lost"] } };
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

export async function loadFollowUps(session: Session, now = new Date()): Promise<FollowUpData> {
  const today = manilaDay(now);
  const vis = visibilityWhere(session);
  const lastStrip = addDays(today, STRIP_DAYS - 1);
  const noDayWhere: Prisma.ConversationWhereInput = {
    AND: [vis, OPEN, { OR: [{ prefDateKind: null }, { prefDateKind: { not: "day" } }] }, { leadPriority: { in: ["hot", "warm"] } }, { lastMessageAt: { gte: new Date(now.getTime() - NO_DAY_DAYS * 86_400_000) } }],
  };
  const laterWhere: Prisma.ConversationWhereInput = { AND: [vis, OPEN, { prefDateKind: "day" }, { prefDate: { gt: asDate(lastStrip) } }] };
  const [windowRows, dueRows, laterRows, laterCount, noDayRows, noDayCount] = await Promise.all([
    // Exact days from 2 days ago to the end of the strip.
    prisma.conversation.findMany({
      where: { AND: [vis, OPEN, { prefDateKind: "day" }, { prefDate: { gte: asDate(addDays(today, -PASSED_DAYS)), lte: asDate(lastStrip) } }] },
      orderBy: { prefDate: "asc" },
      take: 300,
      select: SELECT,
    }),
    // Follow-ups due by the end of today.
    prisma.conversation.findMany({ where: { AND: [vis, OPEN, { followUpAt: { lt: dayStart(addDays(today, 1)) } }] }, orderBy: { followUpAt: "asc" }, take: LIST_CAP, select: SELECT }),
    prisma.conversation.findMany({ where: laterWhere, orderBy: { prefDate: "asc" }, take: LIST_CAP, select: SELECT }),
    prisma.conversation.count({ where: laterWhere }),
    prisma.conversation.findMany({ where: noDayWhere, orderBy: { lastMessageAt: "desc" }, take: LIST_CAP, select: SELECT }),
    prisma.conversation.count({ where: noDayWhere }),
  ]);
  const byId = new Map<string, FollowUpRow>();
  for (const r of [...windowRows, ...dueRows]) byId.set(r.id, toRow(r));
  const rows = Array.from(byId.values());
  return {
    today,
    strip: buildStrip(rows, today),
    later: laterCount,
    noDay: noDayCount,
    rows,
    noDayRows: noDayRows.map(toRow),
    laterRows: laterRows.map(toRow),
  };
}

/** Nav badge: shoot date today, follow-up due or date just passed, not followed up today. One count. */
export async function countFollowUpsToday(session: Session, now = new Date()): Promise<number> {
  const today = manilaDay(now);
  const vis = visibilityWhere(session);
  const notDone: Prisma.ConversationWhereInput = { OR: [{ lastStaffReplyAt: null }, { lastStaffReplyAt: { lt: dayStart(today) } }] };
  return prisma.conversation.count({
    where: {
      AND: [
        vis,
        OPEN,
        notDone,
        { OR: [{ prefDateKind: "day", prefDate: { gte: asDate(addDays(today, -PASSED_DAYS)), lte: asDate(today) } }, { followUpAt: { lt: dayStart(addDays(today, 1)) } }] },
      ],
    },
  });
}
