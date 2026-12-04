import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { runMatchFinder } from "@/lib/attribution/matcher-server";
import { runBookedChatMatcher } from "@/lib/attribution/booked-chats";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ scope: z.enum(["recent", "all"]) });

/**
 * One pass of the match finder (20 bookings, then 10 booked chats with no booking). "recent" = last 14 days (what the hourly cron does);
 * "all" = every booking since the first chat in the inbox, for older bookings. The page calls
 * this again while `more` is true.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  if (!guard.session.user.permissions.includes("inbox.view_all")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  let since = new Date(Date.now() - 14 * 86_400_000);
  if (parsed.data.scope === "all") {
    const first = await prisma.message.findFirst({ orderBy: { sentAt: "asc" }, select: { sentAt: true } });
    // Staff-linked emails/phones also match repeat customers, so start a month before the first chat.
    since = first ? new Date(first.sentAt.getTime() - 30 * 86_400_000) : since;
  }
  const bookings = await runMatchFinder(since, 20);
  // Then booked chats with no booking that are due a look.
  const booked = await runBookedChatMatcher(10);
  return NextResponse.json({ ...bookings, bookedChats: booked.scanned, bookedLinked: booked.linked, more: bookings.more || booked.more });
}
