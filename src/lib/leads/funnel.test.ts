import { describe, expect, it } from "vitest";
import { buildStageFunnel, stepRate } from "./funnel";

describe("buildStageFunnel", () => {
  it("counts each chat for every step it reached, split by ad", () => {
    const f = buildStageFunnel([
      { leadMaxRank: 4, leadStage: "booked", lostReason: null, fromAd: true },
      { leadMaxRank: 3, leadStage: "quiet", lostReason: null, fromAd: true },
      { leadMaxRank: 2, leadStage: "lost", lostReason: "price", fromAd: false },
      { leadMaxRank: 0, leadStage: "new", lostReason: null, fromAd: false },
    ]);
    expect(f.all).toEqual({ new: 4, engaged: 3, asked_price: 3, link_sent: 2, booked: 1 });
    expect(f.ads).toEqual({ new: 2, engaged: 2, asked_price: 2, link_sent: 2, booked: 1 });
    expect(f.other.booked).toBe(0);
    expect(f.quiet).toBe(1);
    expect(f.lost.price).toBe(1);
    expect(stepRate(f.all, "booked")).toBe(25);
  });
  it("empty input gives zeros and no rate", () => {
    const f = buildStageFunnel([]);
    expect(f.all.new).toBe(0);
    expect(stepRate(f.all, "booked")).toBeNull();
  });
});
