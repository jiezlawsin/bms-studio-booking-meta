import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/require-permission";
import { searchBookings } from "@/lib/booking-read";

export const dynamic = "force-dynamic";

/**
 * Search for the other side of a link: ?kind=bookings (name, email, reference or phone) or
 * ?kind=chats (customer name or handle). Debounced in the UI; one small query per search.
 */
export async function GET(req: NextRequest) {
  const guard = await requirePermission("inbox.view_all");
  if (!guard.ok) return guard.response;
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ results: [] });
  if (req.nextUrl.searchParams.get("kind") === "chats") {
    const rows = await prisma.conversation.findMany({
      where: { contact: { OR: [{ name: { contains: q, mode: "insensitive" } }, { username: { contains: q.replace(/^@/, ""), mode: "insensitive" } }] } },
      orderBy: { lastMessageAt: "desc" },
      take: 10,
      select: { id: true, platform: true, contactId: true, lastMessageAt: true, contact: { select: { name: true, username: true, photoPath: true } } },
    });
    return NextResponse.json({
      results: rows.map((c) => ({ id: c.id, platform: c.platform, contactId: c.contactId, hasPhoto: !!c.contact.photoPath, name: c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer"), lastMessageAt: c.lastMessageAt })),
    });
  }
  return NextResponse.json({ results: await searchBookings(q) });
}
