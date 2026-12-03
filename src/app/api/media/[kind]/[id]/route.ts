import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { signedImageUrl } from "@/lib/media-store";

export const dynamic = "force-dynamic";

/**
 * Image for a customer (kind "contact") or an ad (kind "ad"): a redirect to a short-lived signed
 * link to our stored copy, or to Meta's own link when we have no copy yet. The browser caches
 * the redirect for 50 minutes, so a list re-render doesn't download photos again.
 */
export async function GET(_req: Request, { params }: { params: { kind: string; id: string } }) {
  const guard = await requirePermission("inbox.view");
  if (!guard.ok) return guard.response;

  let path: string | null = null;
  let fallback: string | null = null;
  if (params.kind === "contact") {
    const c = await prisma.metaContact.findUnique({ where: { id: params.id }, select: { photoPath: true, profilePicUrl: true } });
    path = c?.photoPath ?? null;
    fallback = c?.profilePicUrl ?? null;
  } else if (params.kind === "ad") {
    const a = await prisma.metaAd.findUnique({ where: { id: params.id }, select: { imagePath: true, thumbnailUrl: true } });
    path = a?.imagePath ?? null;
    fallback = a?.thumbnailUrl ?? null;
  } else {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = (path ? await signedImageUrl(path) : null) ?? fallback;
  if (!url) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, max-age=600" } });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, max-age=3000" } });
}
