import { NextRequest } from "next/server";

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; same check as studio-booking's crons. */
export function isCronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
}
