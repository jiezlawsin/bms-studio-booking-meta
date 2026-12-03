/**
 * Pure attribution rules (unit tested in rules.test.ts). Nothing here links anything by itself:
 * suggestions are shown to staff, and a booking is attributed only when staff press the button.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// PH mobile numbers as people type them: 09171234567, 0917 123 4567, +63 917-123-4567, 639171234567
const PH_MOBILE = /(?:\+?63|0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g;

/** Emails and PH mobile numbers a customer typed in chat, normalised and de-duplicated. */
export function extractContactDetails(texts: Array<string | null | undefined>): { emails: string[]; phones: string[] } {
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.match(EMAIL) ?? []) emails.add(m.toLowerCase().replace(/[.]+$/, ""));
    for (const m of t.match(PH_MOBILE) ?? []) {
      const digits = m.replace(/\D/g, "");
      phones.add("0" + digits.slice(-10));
    }
  }
  return { emails: Array.from(emails), phones: Array.from(phones) };
}

export interface TouchReferral {
  adId: string | null;
  receivedAt: Date;
}

export interface AttributionPlan {
  method: "meta_referral" | "manual";
  confidence: "verified" | "staff_asserted";
  firstTouchAdId: string | null;
  lastTouchAdId: string | null;
}

/**
 * How a staff-confirmed booking is recorded. Only ad referrals received before the booking was
 * created count as touches. With at least one, the booking is "from an ad" (verified: Meta told
 * us the chat came from that ad, and staff confirmed the booking belongs to this customer).
 * Without one, it is a manual attribution and needs a reason.
 */
export function planAttribution(referrals: TouchReferral[], bookingCreatedAt: Date): AttributionPlan {
  const touches = referrals
    .filter((r) => r.adId && r.receivedAt <= bookingCreatedAt)
    .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  if (!touches.length) return { method: "manual", confidence: "staff_asserted", firstTouchAdId: null, lastTouchAdId: null };
  return {
    method: "meta_referral",
    confidence: "verified",
    firstTouchAdId: touches[0].adId,
    lastTouchAdId: touches[touches.length - 1].adId,
  };
}

/** Paid revenue for ROAS: received payments minus received refunds. */
export function netPaid(payments: Array<{ amount: number; isReceived: boolean; isRefund: boolean }>): number {
  const total = payments.filter((p) => p.isReceived).reduce((sum, p) => sum + (p.isRefund ? -Math.abs(p.amount) : p.amount), 0);
  return Math.round(total * 100) / 100;
}
