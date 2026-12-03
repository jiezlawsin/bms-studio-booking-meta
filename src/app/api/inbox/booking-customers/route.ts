import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/require-permission";
import { searchBookingCustomers } from "@/lib/booking-read";

export const dynamic = "force-dynamic";

/** Read-only search of booking customers, used to link a chat to the right person. */
export async function GET(req: NextRequest) {
  const guard = await requirePermission("inbox.reply");
  if (!guard.ok) return guard.response;
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  return NextResponse.json({ customers: await searchBookingCustomers(q) });
}
