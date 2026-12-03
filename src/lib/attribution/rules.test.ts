import { describe, expect, it } from "vitest";
import { extractContactDetails, netPaid, planAttribution } from "./rules";

describe("extractContactDetails", () => {
  it("finds emails and PH mobile numbers in common formats", () => {
    const r = extractContactDetails([
      "Hi! my email is Maria.Santos@Gmail.com.",
      "call me 0917 123 4567 or +63 918-765-4321",
      "639191112222 po",
      null,
      "ref ANG-2026-001, Dec 20 at 2pm", // no false positives from refs or dates
    ]);
    expect(r.emails).toEqual(["maria.santos@gmail.com"]);
    expect(r.phones).toEqual(["09171234567", "09187654321", "09191112222"]);
  });

  it("de-duplicates the same number typed twice", () => {
    expect(extractContactDetails(["09171234567", "+639171234567"]).phones).toEqual(["09171234567"]);
  });
});

describe("planAttribution", () => {
  const at = (s: string) => new Date(s);
  it("uses only ad referrals before the booking, first and last touch", () => {
    const p = planAttribution(
      [
        { adId: "ad2", receivedAt: at("2026-11-20T00:00:00Z") },
        { adId: "ad1", receivedAt: at("2026-11-10T00:00:00Z") },
        { adId: null, receivedAt: at("2026-11-25T00:00:00Z") }, // shortlink, not an ad
        { adId: "ad3", receivedAt: at("2026-12-05T00:00:00Z") }, // after the booking
      ],
      at("2026-12-01T00:00:00Z"),
    );
    expect(p).toEqual({ method: "meta_referral", confidence: "verified", firstTouchAdId: "ad1", lastTouchAdId: "ad2" });
  });

  it("falls back to a manual, staff-asserted attribution", () => {
    expect(planAttribution([{ adId: "ad3", receivedAt: at("2026-12-05T00:00:00Z") }], at("2026-12-01T00:00:00Z"))).toEqual({
      method: "manual",
      confidence: "staff_asserted",
      firstTouchAdId: null,
      lastTouchAdId: null,
    });
  });
});

describe("netPaid", () => {
  it("counts received payments minus refunds", () => {
    expect(
      netPaid([
        { amount: 1500, isReceived: true, isRefund: false },
        { amount: 3500, isReceived: true, isRefund: false },
        { amount: 1000, isReceived: false, isRefund: false }, // pending
        { amount: 500, isReceived: true, isRefund: true },
      ]),
    ).toBe(4500);
  });
});
