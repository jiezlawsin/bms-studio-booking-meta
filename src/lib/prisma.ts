import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const base = process.env.DATABASE_URL ?? "";
  // Small pool on purpose: this app shares Supabase's pooler with studio-booking and must never
  // crowd it out. The meta_app DB role also has its own CONNECTION LIMIT (docs/database-setup.sql).
  const sep = base.includes("?") ? "&" : "?";
  const url = process.env.NODE_ENV === "production" ? `${base}${sep}connection_limit=3&pool_timeout=20` : base;
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    datasources: { db: { url } },
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();
globalForPrisma.prisma = prisma;
