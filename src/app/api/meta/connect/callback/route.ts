import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { metaConfig } from "@/lib/meta/config";
import { graphRequest } from "@/lib/meta/graph-client";
import { logError, logWarn } from "@/lib/logger";
import { CONNECT_STATE_COOKIE, connectRedirectUri, pickPage, PAGE_WEBHOOK_FIELDS, type ManagedPage } from "@/lib/meta/connect";

export const dynamic = "force-dynamic";

const sameState = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Facebook sends the owner back here. Exchange the code, find our Page among the ones they manage
 * (pages_show_list), and subscribe it to the webhook fields (pages_manage_metadata). Tokens are
 * used in this request only and never stored or logged.
 */
export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const done = (params: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/health?${new URLSearchParams(params)}`, origin));
    res.cookies.delete({ name: CONNECT_STATE_COOKIE, path: "/api/meta/connect" });
    return res;
  };
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return NextResponse.redirect(new URL("/login", origin));

  const q = req.nextUrl.searchParams;
  if (q.get("error")) return done({ connect: "denied" });
  const state = q.get("state") ?? "";
  const expected = req.cookies.get(CONNECT_STATE_COOKIE)?.value ?? "";
  const code = q.get("code");
  if (!code || !expected || !sameState(state, expected)) return done({ connect: "state" });

  let userToken: string;
  try {
    const url = new URL(`${metaConfig.graphBaseUrl()}/${metaConfig.graphVersion()}/oauth/access_token`);
    url.searchParams.set("client_id", metaConfig.appId());
    url.searchParams.set("client_secret", metaConfig.appSecret());
    url.searchParams.set("redirect_uri", connectRedirectUri(origin));
    url.searchParams.set("code", code);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const json = (await res.json().catch(() => ({}))) as { access_token?: string; error?: { message?: string } };
    if (!res.ok || !json.access_token) throw new Error(json.error?.message ?? `token exchange ${res.status}`);
    userToken = json.access_token;
  } catch (e) {
    logError("meta connect: code exchange failed", e);
    return done({ connect: "exchange" });
  }

  try {
    const { data } = await graphRequest<{ data: ManagedPage[] }>("me/accounts", {
      token: userToken,
      params: { fields: "id,name,access_token,tasks", limit: 100 },
    });
    const picked = pickPage(data.data ?? [], metaConfig.pageId());
    if (!picked.ok) return done({ connect: picked.reason });
    const pageToken = picked.page.access_token;
    if (!pageToken) return done({ connect: "no_messaging_task" });
    await graphRequest(`${picked.page.id}/subscribed_apps`, {
      method: "POST",
      token: pageToken,
      params: { subscribed_fields: PAGE_WEBHOOK_FIELDS.join(",") },
    });
    logWarn("meta connect: page subscribed", { pageId: picked.page.id, by: guard.session.user.id });
    return done({ connect: "ok", page: picked.page.name });
  } catch (e) {
    logError("meta connect: subscribe failed", e);
    return done({ connect: "subscribe" });
  }
}
