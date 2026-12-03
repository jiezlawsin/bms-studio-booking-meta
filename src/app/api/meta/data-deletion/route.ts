import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logError, logWarn } from "@/lib/logger";
import { metaConfig } from "@/lib/meta/config";
import { parseSignedRequest } from "@/lib/meta/signature";

export const dynamic = "force-dynamic";

/**
 * Meta's Data Deletion Request callback (App settings → Basic → Data deletion request URL).
 * Meta POSTs a form field `signed_request` signed with the app secret. We delete any contact whose
 * Meta id matches (conversations, messages, notes and tags cascade) and answer with a status URL
 * and confirmation code, as Meta requires. Nothing about the request is stored beyond a log line.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const payload = parseSignedRequest(form?.get("signed_request")?.toString(), metaConfig.appSecret());
  if (!payload?.user_id) return NextResponse.json({ error: "Invalid signed_request" }, { status: 400 });

  const code = randomBytes(8).toString("hex");
  try {
    const { count } = await prisma.metaContact.deleteMany({ where: { platformUserId: String(payload.user_id) } });
    logWarn("meta data deletion request", { code, contactsDeleted: count });
  } catch (e) {
    logError("meta data deletion failed", e, { code });
    return NextResponse.json({ error: "Temporary error" }, { status: 500 });
  }
  const base = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  return NextResponse.json({ url: `${base}/data-deletion?code=${code}`, confirmation_code: code });
}
