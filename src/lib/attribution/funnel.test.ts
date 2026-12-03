import { describe, expect, it } from "vitest";
import { buildFunnel } from "./funnel";

describe("buildFunnel", () => {
  it("joins chats, qualified, bookings, paid revenue and spend per campaign", () => {
    const rows = buildFunnel({
      chats: new Map([["c1", 40], ["c2", 5]]),
      qualified: new Map([["c1", 12]]),
      bookings: new Map([["c1", { count: 4, paid: 14000 }], ["manual", { count: 1, paid: 3500 }]]),
      spend: new Map([["c1", 3994], ["c2", 2100]]),
      names: new Map([["c1", "Messages"], ["c2", "Awareness"]]),
    });
    expect(rows.map((r) => r.name)).toEqual(["Messages", "No ad (manual)", "Awareness"]);
    expect(rows[0]).toMatchObject({ chats: 40, qualified: 12, bookings: 4, paid: 14000, spend: 3994, bookingRate: 10, costPerBooking: 998.5, roas: 3.51 });
    expect(rows[1]).toMatchObject({ bookings: 1, spend: 0, roas: null, costPerBooking: null, bookingRate: null });
    expect(rows[2]).toMatchObject({ chats: 5, bookings: 0, costPerBooking: null, roas: 0 });
  });
});
