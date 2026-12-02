import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { metaConfig } from "@/lib/meta/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const since = new Date(Date.now() - 24 * 3600_000);
  const [byStatus, last24h, lastEvent, failed, pending, echoAppIds] = await Promise.all([
    prisma.webhookEvent.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.webhookEvent.count({ where: { receivedAt: { gte: since } } }),
    prisma.webhookEvent.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    prisma.webhookEvent.findMany({
      where: { status: "failed" },
      orderBy: { receivedAt: "desc" },
      take: 50,
      select: { id: true, dedupKey: true, field: true, attempts: true, lastError: true, receivedAt: true },
    }),
    prisma.webhookEvent.count({ where: { status: "pending" } }),
    // Echo app ids seen, so automated-reply app ids can be confirmed from real data.
    prisma.message.groupBy({ by: ["appId", "sender"], where: { direction: "outbound", appId: { not: null } }, _count: { _all: true } }),
  ]);
  return NextResponse.json({
    config: {
      appSecret: !!metaConfig.appSecret(),
      verifyToken: !!metaConfig.verifyToken(),
      systemUserToken: !!metaConfig.systemUserToken(),
      pageId: metaConfig.pageId() || null,
      igAccountId: metaConfig.igAccountId() || null,
      graphVersion: metaConfig.graphVersion(),
      realtime: !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    },
    counts: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
    last24h,
    pending,
    lastEventAt: lastEvent?.receivedAt ?? null,
    failed,
    echoAppIds: echoAppIds.map((r) => ({ appId: r.appId, sender: r.sender, count: r._count._all })),
  });
}
