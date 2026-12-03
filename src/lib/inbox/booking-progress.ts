/**
 * Where a booking stands, told apart clearly (jiez, 3 Dec 2026): a booking link being sent is not
 * a booking, and a booking made is not yet paid or confirmed. Pure, unit tested.
 *
 * studio-booking statuses: pending_verification | confirmed | completed | rejected | cancelled |
 * no_show | expired. Money comes from received payments minus refunds.
 */
export type BookingStep = "made" | "deposit" | "paid" | "confirmed" | "done" | "dropped";

export function bookingStep(status: string, paid: number, total: number): BookingStep {
  if (["rejected", "cancelled", "expired", "no_show"].includes(status)) return "dropped";
  if (status === "completed") return "done";
  if (status === "confirmed") return "confirmed";
  if (total > 0 && paid >= total) return "paid";
  if (paid > 0) return "deposit";
  return "made";
}

export const BOOKING_STEP_LABEL: Record<BookingStep, string> = {
  made: "Booking made · awaiting payment",
  deposit: "Deposit paid · awaiting confirmation",
  paid: "Paid in full · awaiting confirmation",
  confirmed: "Confirmed",
  done: "Session done",
  dropped: "Cancelled / not completed",
};

/** Index on the link card's ladder: 0 link sent, 1 booking made, 2 paid, 3 confirmed. */
export function ladderIndex(step: BookingStep | null): number {
  if (!step) return 0;
  if (step === "made") return 1;
  if (step === "deposit" || step === "paid") return 2;
  if (step === "confirmed" || step === "done") return 3;
  return 1;
}

/**
 * Splits a long thread into separate inquiries so an old one (often already booked) isn't read as
 * part of today's. A new inquiry starts when the customer writes after a quiet gap.
 */
export const INQUIRY_GAP_DAYS = 14;

export function inquiryStarts(times: { at: string; fromCustomer: boolean }[], gapDays = INQUIRY_GAP_DAYS): number[] {
  const starts: number[] = [];
  let last = -Infinity;
  times.forEach((t, i) => {
    const ms = new Date(t.at).getTime();
    if (i > 0 && t.fromCustomer && ms - last >= gapDays * 86_400_000) starts.push(i);
    last = ms;
  });
  return starts;
}
