import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { metaConfig } from "@/lib/meta/config";
import { verifyMetaSignature, verifySubscription } from "@/lib/meta/signature";
import { normalizeWebhookBody } from "@/lib/meta/normalize";
import { processWebhookEvent, type StoredItem } from "@/lib/meta/process-event";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Subscription handshake when the webhook URL is saved in the Meta app dashboard. */
export function GET(req: NextRequest) {
  const challenge = verifySubscription(req.nextUrl.searchParams, metaConfig.verifyToken());
  if (challenge === null) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * Event delivery. Order matters: verify signature → save every item → reply 200 → process.
 * If saving fails we return 500 so Meta redelivers; once saved, nothing is lost even if
 * processing fails (the retry cron picks it up).
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), metaConfig.appSecret())) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  const items = normalizeWebhookBody(body);
  if (items.length === 0) return NextResponse.json({ ok: true });

  const now = new Date();
  try {
    await prisma.webhookEvent.createMany({
      data: items.map(({ object, businessId, item, event }) => ({
        dedupKey: event.dedupKey,
        object,
        field: event.kind,
        payload: { object: object as StoredItem["object"], businessId, item } satisfies StoredItem as unknown as Prisma.InputJsonValue,
        nextAttemptAt: now,
      })),
      skipDuplicates: true, // Meta redelivery of an event we already have
    });
  } catch (e) {
    logError("webhook save failed", e);
    return new NextResponse("Temporary error", { status: 500 });
  }

  const toProcess = await prisma.webhookEvent.findMany({
    where: { dedupKey: { in: items.map((i) => i.event.dedupKey) }, status: "pending", attempts: 0 },
    orderBy: { receivedAt: "asc" },
    select: { id: true },
  });

  // Process after the response so Meta gets its 200 quickly. Sequential, so messages in one
  // delivery land in order.
  waitUntil(
    (async () => {
      for (const { id } of toProcess) await processWebhookEvent(id);
    })()
  );

  return NextResponse.json({ ok: true });
}
