import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { metaConfig } from "@/lib/meta/config";
import { buildLoginUrl, CONNECT_STATE_COOKIE, connectRedirectUri } from "@/lib/meta/connect";

export const dynamic = "force-dynamic";

/** Owner presses "Connect Facebook Page": send them to Facebook's login dialog. */
export async function GET(req: NextRequest) {
  const guard = await requirePermission("inbox.manage_settings");
  if (!guard.ok) return NextResponse.redirect(new URL("/login", req.url));
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!metaConfig.appId() || !metaConfig.appSecret() || !metaConfig.pageId()) {
    return NextResponse.redirect(new URL("/health?connect=config", origin));
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(
    buildLoginUrl({
      appId: metaConfig.appId(),
      graphVersion: metaConfig.graphVersion(),
      redirectUri: connectRedirectUri(origin),
      state,
      configId: process.env.META_LOGIN_CONFIG_ID || undefined,
    })
  );
  // CSRF: the callback only proceeds when Facebook hands back this same value.
  res.cookies.set(CONNECT_STATE_COOKIE, state, { httpOnly: true, secure: origin.startsWith("https"), sameSite: "lax", path: "/api/meta/connect", maxAge: 600 });
  return res;
}
