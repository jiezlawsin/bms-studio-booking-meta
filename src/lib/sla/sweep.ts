import { prisma } from "@/lib/prisma";
import { broadcastInbox } from "@/lib/realtime";
import { logError } from "@/lib/logger";

/**
 * Sends "reply soon" (warning) and "overdue" (breach) alerts for open obligations, once each.
 * The alert is claimed with a conditional UPDATE first, so two overlapping cron runs never send
 * the same alert twice. Payloads carry ids only (public Realtime channel).
 */
export async function sweepSlaAlerts(now = new Date(), limit = 50): Promise<{ warnings: number; breaches: number }> {
  let warnings = 0;
  let breaches = 0;

  const due = await prisma.slaObligation.findMany({
    where: { closedAt: null, breachAlertedAt: null, dueAt: { lte: now } },
    select: { id: true, conversationId: true, conversation: { select: { platform: true } } },
    orderBy: { dueAt: "asc" },
    take: limit,
  });
  for (const o of due) {
    // warnedAt is set too, so a breach found first never triggers a late warning afterwards.
    const claimed = await prisma.slaObligation.updateMany({
      where: { id: o.id, closedAt: null, breachAlertedAt: null },
      data: { breachAlertedAt: now, warnedAt: now },
    });
    if (!claimed.count) continue;
    breaches++;
    await broadcastInbox({ type: "sla_alert", level: "breach", conversationId: o.conversationId, platform: o.conversation.platform }).catch((e) =>
      logError("sla breach broadcast failed", e, { obligationId: o.id }),
    );
  }

  const warn = await prisma.slaObligation.findMany({
    where: { closedAt: null, warnedAt: null, warnAt: { lte: now } },
    select: { id: true, conversationId: true, conversation: { select: { platform: true } } },
    orderBy: { warnAt: "asc" },
    take: limit,
  });
  for (const o of warn) {
    const claimed = await prisma.slaObligation.updateMany({ where: { id: o.id, closedAt: null, warnedAt: null }, data: { warnedAt: now } });
    if (!claimed.count) continue;
    warnings++;
    await broadcastInbox({ type: "sla_alert", level: "warning", conversationId: o.conversationId, platform: o.conversation.platform }).catch((e) =>
      logError("sla warning broadcast failed", e, { obligationId: o.id }),
    );
  }
  return { warnings, breaches };
}
