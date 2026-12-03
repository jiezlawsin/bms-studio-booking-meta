import { describe, expect, it } from "vitest";
import { summarize, type ClosedRow } from "./summary";

const row = (o: Partial<ClosedRow>): ClosedRow => ({
  kind: "first",
  closeReason: "reply",
  responder: "staff",
  respondingUserId: "u1",
  businessSeconds: 60,
  breached: false,
  ...o,
});

describe("summarize", () => {
  it("splits first and later replies and groups by responder", () => {
    const s = summarize(
      [
        row({ businessSeconds: 60 }),
        row({ businessSeconds: 600, breached: true }),
        row({ kind: "subsequent", businessSeconds: 120, respondingUserId: "u2" }),
        row({ responder: "business_suite", respondingUserId: null, businessSeconds: 30 }),
        row({ closeReason: "resolved", responder: null, respondingUserId: null, businessSeconds: 900, breached: true }),
      ],
      new Map([["u1", "Ana"], ["u2", "Ben"]]),
    );
    expect(s.first).toEqual({ replies: 3, medianSeconds: 60, avgSeconds: 230, onTimePercent: 67 });
    expect(s.subsequent.replies).toBe(1);
    expect(s.all.replies).toBe(4);
    expect(s.breaches).toBe(2);
    expect(s.resolvedWithoutReply).toBe(1);
    expect(s.byResponder.map((r) => [r.label, r.replies])).toEqual([
      ["Ana", 2],
      ["Ben", 1],
      ["Business Suite / Meta app", 1],
    ]);
  });

  it("handles an empty range", () => {
    const s = summarize([], new Map());
    expect(s.all).toEqual({ replies: 0, medianSeconds: null, avgSeconds: null, onTimePercent: null });
    expect(s.byResponder).toEqual([]);
  });
});
