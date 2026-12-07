import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { visibilityWhere } from "@/lib/inbox/queries";
import { parseLeadFields } from "./fields";

export const BOARD_COLUMNS = ["new", "engaged", "asked_price", "link_sent", "booked"] as const;
export const SIDE_COLUMNS = ["quiet", "lost"] as const;
const PER_COLUMN = 60;
const BOARD_DAYS = 30;

export interface BoardCard {
  id: string;
  name: string;
  contactId: string;
  hasPhoto: boolean;
  platform: "messenger" | "instagram";
  stage: string;
  stageBy: string;
  priority: string | null;
  customerType: string | null;
  pastBookings: number;
  lastMessageAt: string;
  followUpAt: string | null;
  waiting: boolean;
  overdue: boolean;
  lead: { package: string | null; date: string | null; people: string | null; requests: string | null };
  /** Preferred shoot date (yyyy-MM-dd) + kind, and visit plan, for the chips. */
  prefDate: string | null;
  prefDateKind: string | null;
  visitPlan: string | null;
  source: { kind: "ad" | "organic"; label: string; adId: string | null; hasImage: boolean };
}

/**
 * The Leads board: chats active in the last 30 days, one column per stage (booked = booked in the
 * last 30 days). One query per column (bounded) plus one for ad sources. Read only on page open
 * and after a card is moved.
 */
export async function loadBoard(session: Session, includeSide: boolean, now = new Date()) {
  const since = new Date(now.getTime() - BOARD_DAYS * 86_400_000);
  const cols = includeSide ? [...BOARD_COLUMNS, ...SIDE_COLUMNS] : [...BOARD_COLUMNS];
  const vis = visibilityWhere(session);
  const perCol = await Promise.all(
    cols.map((stage) =>
      Promise.all([
        prisma.conversation.findMany({
          where: { AND: [vis, { leadStage: stage }, stage === "booked" ? { leadStageAt: { gte: since } } : { lastMessageAt: { gte: since } }] },
          orderBy: [{ lastMessageAt: "desc" }],
          take: PER_COLUMN,
          select: {
            id: true, platform: true, leadStage: true, leadStageBy: true, leadPriority: true, customerType: true, customerPast: true, lastMessageAt: true, followUpAt: true, slaDueAt: true, leadFields: true, contactId: true, prefDate: true, prefDateKind: true, visitPlan: true,
            contact: { select: { name: true, username: true, photoPath: true, profilePicUrl: true } },
          },
        }),
        prisma.conversation.count({ where: { AND: [vis, { leadStage: stage }, stage === "booked" ? { leadStageAt: { gte: since } } : { lastMessageAt: { gte: since } }] } }),
      ]),
    ),
  );
  const rows = perCol.flatMap(([r]) => r);
  const refs = rows.length
    ? await prisma.metaReferral.findMany({
        where: { contactId: { in: rows.map((r) => r.contactId) }, adId: { not: null } },
        orderBy: { receivedAt: "desc" },
        distinct: ["contactId"],
        select: { contactId: true, adId: true, adTitle: true },
      })
    : [];
  const adIds = Array.from(new Set(refs.map((r) => r.adId!)));
  const ads = new Map(adIds.length ? (await prisma.metaAd.findMany({ where: { id: { in: adIds } }, select: { id: true, name: true, imagePath: true, thumbnailUrl: true } })).map((a) => [a.id, a]) : []);
  const refBy = new Map(refs.map((r) => [r.contactId, r]));

  const card = (r: (typeof rows)[number]): BoardCard => {
    const f = parseLeadFields(r.leadFields).fields;
    const ref = refBy.get(r.contactId);
    const ad = ref?.adId ? ads.get(ref.adId) : undefined;
    return {
      id: r.id,
      name: r.contact.name ?? (r.contact.username ? `@${r.contact.username}` : "Unknown customer"),
      contactId: r.contactId,
      hasPhoto: !!(r.contact.photoPath || r.contact.profilePicUrl),
      platform: r.platform,
      stage: r.leadStage,
      stageBy: r.leadStageBy,
      priority: r.leadPriority,
      customerType: r.customerType,
      pastBookings: Array.isArray(r.customerPast) ? r.customerPast.length : 0,
      lastMessageAt: r.lastMessageAt.toISOString(),
      followUpAt: r.followUpAt?.toISOString() ?? null,
      waiting: !!r.slaDueAt,
      overdue: !!r.slaDueAt && r.slaDueAt <= now,
      lead: { package: f.package?.value || null, date: f.date?.value || null, people: f.people?.value || null, requests: f.requests?.value || null },
      prefDate: r.prefDate ? r.prefDate.toISOString().slice(0, 10) : null,
      prefDateKind: r.prefDateKind,
      visitPlan: r.visitPlan,
      source: ref ? { kind: "ad", label: ad?.name ?? ref.adTitle ?? "Meta ad", adId: ref.adId, hasImage: !!(ad?.imagePath || ad?.thumbnailUrl) } : { kind: "organic", label: "Direct", adId: null, hasImage: false },
    };
  };
  return {
    columns: cols.map((stage, i) => ({ stage, total: perCol[i][1], cards: perCol[i][0].map(card) })),
    followUpsDue: await prisma.conversation.count({ where: { AND: [vis, { followUpAt: { lte: now } }, { status: { not: "resolved" } }] } }),
  };
}
