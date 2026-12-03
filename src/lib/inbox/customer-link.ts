import { z } from "zod";

/**
 * Matching keys for linking a chat contact to booking customers. Phones are compared on their
 * last 10 digits so "+63 917 123 4567", "0917-123-4567" and "9171234567" are the same number.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : null;
}

export function normalizeEmail(email: string | null | undefined): string | null {
  const e = (email ?? "").trim().toLowerCase();
  return e || null;
}

/** What a staff member typed into the customer search: a phone, an email/reference/name fragment. */
export function searchTerms(raw: string): { text: string; phone: string | null } | null {
  const text = raw.trim();
  if (text.length < 2) return null;
  const looksLikePhone = /^[+\d][\d\s()-]*$/.test(text);
  return { text, phone: looksLikePhone ? phoneKey(text) : null };
}

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

/** Body for linking: either field may be cleared with null or "". At least one key must be sent. */
export const LinkCustomerBody = z
  .object({
    customerEmail: z.preprocess(emptyToNull, z.string().trim().toLowerCase().email("That email doesn't look right").max(254).nullable()).optional(),
    customerPhone: z
      .preprocess(emptyToNull, z.string().trim().max(40).refine((p) => phoneKey(p) !== null, "That phone number looks too short").nullable())
      .optional(),
  })
  .refine((b) => b.customerEmail !== undefined || b.customerPhone !== undefined, "Nothing to update");
