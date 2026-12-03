import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { metaConfig } from "@/lib/meta/config";
import { graphRequest, GraphApiError } from "@/lib/meta/graph-client";
import { subscriptionStatus } from "@/lib/meta/connect";

export const dynamic = "force-dynamic";

/**
 * Live check of the Page connection with the stored Page token: the Page's name
 * (pages_read_engagement) and our webhook subscription (pages_manage_metadata). Two small Graph
 * calls, only when someone opens Integration health.
 */
export async function GET() {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return guard.response;
  const pageId = metaConfig.pageId();
  if (!pageId || !metaConfig.systemUserToken()) return NextResponse.json({ ok: false, error: "Page ID or token isn't configured" });
  try {
    const [page, apps] = await Promise.all([
      graphRequest<{ id: string; name: string }>(pageId, { params: { fields: "id,name" }, maxRetries: 0, timeoutMs: 6000 }),
      graphRequest<{ data: { id: string; subscribed_fields?: string[] }[] }>(`${pageId}/subscribed_apps`, { maxRetries: 0, timeoutMs: 6000 }),
    ]);
    return NextResponse.json({ ok: true, page: { id: page.data.id, name: page.data.name }, webhook: subscriptionStatus(apps.data.data ?? [], metaConfig.appId()) });
  } catch (e) {
    const msg = e instanceof GraphApiError ? `${e.message}${e.code ? ` (code ${e.code})` : ""}` : "Couldn't reach Meta";
    return NextResponse.json({ ok: false, error: msg });
  }
}
