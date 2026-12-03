import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_SLA_CONFIG, parseHHMM, type ChatHours, type SlaConfig } from "./engine";

type Db = Prisma.TransactionClient | typeof prisma;

const DayHoursSchema = z
  .object({ open: z.string(), close: z.string() })
  .refine((d) => parseHHMM(d.open) !== null && parseHHMM(d.close) !== null, "Use HH:MM times")
  .refine((d) => (parseHHMM(d.close) ?? 0) > (parseHHMM(d.open) ?? 0), "Closing time must be after opening time")
  .nullable();

export const ChatHoursSchema = z.object({
  "0": DayHoursSchema,
  "1": DayHoursSchema,
  "2": DayHoursSchema,
  "3": DayHoursSchema,
  "4": DayHoursSchema,
  "5": DayHoursSchema,
  "6": DayHoursSchema,
});

export const SlaSettingsBody = z.object({
  firstResponseMinutes: z.number().int().min(1).max(24 * 60),
  nextResponseMinutes: z.number().int().min(1).max(24 * 60),
  warnPercent: z.number().int().min(10).max(100),
  /** null = timers run 24/7 */
  chatHours: ChatHoursSchema.nullable(),
});

/** Current SLA settings; falls back to defaults if the row is missing or malformed. */
export async function loadSlaConfig(db: Db = prisma): Promise<SlaConfig> {
  const row = await db.slaSettings.findUnique({ where: { id: "default" } });
  if (!row) return DEFAULT_SLA_CONFIG;
  const hours = ChatHoursSchema.safeParse(row.chatHours);
  return {
    firstResponseMinutes: row.firstResponseMinutes,
    nextResponseMinutes: row.nextResponseMinutes,
    warnPercent: row.warnPercent,
    chatHours: hours.success ? (hours.data as ChatHours) : null,
  };
}
