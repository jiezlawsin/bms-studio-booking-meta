import { prisma } from "@/lib/prisma";

export interface CustomerMonth {
  month: string; // YYYY-MM, Manila time
  new: number;
  repeat: number;
  unknown: number;
}

/**
 * Distinct customers who messaged from an ad per month (Manila), by each chat's current customer
 * type. One grouped query over referrals (indexed on receivedAt); Analytics page only.
 */
export async function monthlyAdChatsByCustomer(months = 12, now = new Date()): Promise<CustomerMonth[]> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1) - 8 * 3600_000);
  const rows = await prisma.$queryRaw<CustomerMonth[]>`
    WITH r AS (
      SELECT DISTINCT to_char((r."receivedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS month, r."contactId"
      FROM meta.referrals r WHERE r."adId" IS NOT NULL AND r."receivedAt" >= ${from}
    )
    SELECT r.month,
           count(*) FILTER (WHERE c."customerType" = 'new')::int AS "new",
           count(*) FILTER (WHERE c."customerType" = 'repeat')::int AS "repeat",
           count(*) FILTER (WHERE c."customerType" IS NULL OR c."customerType" NOT IN ('new', 'repeat'))::int AS "unknown"
    FROM r LEFT JOIN meta.conversations c ON c."contactId" = r."contactId"
    GROUP BY r.month ORDER BY r.month`;
  return rows;
}
