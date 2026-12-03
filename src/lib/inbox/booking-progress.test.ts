import { describe, expect, it } from "vitest";
import { bookingStep, inquiryStarts, ladderIndex } from "./booking-progress";

describe("bookingStep", () => {
  it("tells made, deposit, paid and confirmed apart", () => {
    expect(bookingStep("pending_verification", 0, 2499)).toBe("made");
    expect(bookingStep("pending_verification", 500, 2499)).toBe("deposit");
    expect(bookingStep("pending_verification", 2499, 2499)).toBe("paid");
    expect(bookingStep("confirmed", 500, 2499)).toBe("confirmed");
    expect(bookingStep("completed", 2499, 2499)).toBe("done");
    expect(bookingStep("cancelled", 2499, 2499)).toBe("dropped");
  });
  it("maps to the link card ladder", () => {
    expect([null, "made", "deposit", "paid", "confirmed", "done"].map((s) => ladderIndex(s as never))).toEqual([0, 1, 2, 2, 3, 3]);
  });
});

describe("inquiryStarts", () => {
  const at = (d: string) => `2026-${d}T02:00:00Z`;
  it("starts a new inquiry when the customer writes after a long gap", () => {
    const t = [
      { at: at("09-12"), fromCustomer: true },
      { at: at("09-12"), fromCustomer: false },
      { at: at("12-02"), fromCustomer: true },
      { at: at("12-02"), fromCustomer: false },
      { at: at("12-03"), fromCustomer: true },
    ];
    expect(inquiryStarts(t)).toEqual([2]);
  });
  it("our own follow-up after a gap does not start one", () => {
    expect(inquiryStarts([{ at: at("09-12"), fromCustomer: true }, { at: at("12-01"), fromCustomer: false }])).toEqual([]);
  });
});
