import { getServerSession, type Session } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "./auth";
import type { InboxPermission } from "./permissions";

type Guard = { ok: true; session: Session } | { ok: false; response: NextResponse };

/** Same contract as studio-booking's requirePermission(): 401 signed out, 403 missing permission. */
export async function requirePermission(key: InboxPermission): Promise<Guard> {
  const session = await getServerSession(authOptions);
  if (!session || session.user.status !== "active") {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!session.user.permissions.includes(key)) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, session };
}

export function hasPermission(session: Session | null, key: InboxPermission): boolean {
  return !!session?.user.permissions.includes(key);
}
