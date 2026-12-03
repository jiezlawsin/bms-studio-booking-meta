import { describe, expect, it } from "vitest";
import { blendMonths, monthRange, pearson, summarize } from "./blended";
import { monthWindow, parseMonthlyRow, MESSAGING_STARTED } from "../meta/ads-map";

const peso = (n: number) => `₱${Math.round(n).toLocaleString("en-PH")}`;

describe("monthRange", () => {
  it("crosses year ends", () => {
    expect(monthRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
  it("single month", () => expect(monthRange("2026-03", "2026-03")).toEqual(["2026-03"]));
});

describe("monthWindow / parseMonthlyRow", () => {
  it("starts on the first of the month, Manila time", () => {
    // 2026-12-31 20:00 UTC is already Jan 1 in Manila
    expect(monthWindow(new Date("2026-12-31T20:00:00Z"), 2)).toEqual({ since: "2026-12-01", until: "2027-01-01" });
    expect(monthWindow(new Date("2026-12-03T00:00:00Z"), 37).since).toBe("2023-12-01");
    expect(monthWindow(new Date("2026-12-03T00:00:00Z"), 99).since).toBe("2023-12-01");
  });
  it("parses a Meta monthly row", () => {
    expect(
      parseMonthlyRow({ date_start: "2026-11-01", spend: "12345.678", impressions: "500000", clicks: "9000", inline_link_clicks: "4000", actions: [{ action_type: MESSAGING_STARTED, value: "640" }] }),
    ).toEqual({ month: "2026-11-01", spend: 12345.68, impressions: 500000, clicks: 9000, linkClicks: 4000, messagingStarted: 640 });
    expect(parseMonthlyRow({ date_start: "bad" })).toBeNull();
  });
});

describe("blendMonths", () => {
  it("fills gaps with zeros and derives ratios", () => {
    const rows = blendMonths(
      ["2026-01", "2026-02"],
      [{ month: "2026-01", spend: 10000, messagingStarted: 300 }],
      [{ month: "2026-01", bookings: 20, newCustomers: 15, bookedValue: 80000, cancelled: 1 }, { month: "2026-02", bookings: 5, newCustomers: 2, bookedValue: 20000, cancelled: 0 }],
      [{ month: "2026-01", paid: 60000 }],
    );
    expect(rows[0]).toMatchObject({ spend: 10000, chats: 300, bookings: 20, newCustomers: 15, repeatBookings: 5, paid: 60000, revenuePerPeso: 6, costPerNewCustomer: 666.67, costPerBooking: 500 });
    expect(rows[1]).toMatchObject({ spend: 0, bookings: 5, revenuePerPeso: null, costPerNewCustomer: null });
  });
});

describe("pearson", () => {
  it("perfect and none", () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBe(1);
    expect(pearson([1, 2, 3, 4], [5, 5, 5, 5])).toBeNull();
    expect(pearson([1, 2], [1, 2])).toBeNull();
  });
});

describe("summarize", () => {
  const months = monthRange("2026-01", "2026-08");
  const spend = [5000, 6000, 15000, 16000, 7000, 18000, 6000, 3000].map((s, i) => ({ month: months[i], spend: s, messagingStarted: s / 25 }));
  const newC = [8, 9, 20, 22, 10, 24, 9, 2];
  const bookings = newC.map((n, i) => ({ month: months[i], bookings: n + 4, newCustomers: n, bookedValue: (n + 4) * 4000, cancelled: 0 }));
  const paid = bookings.map((b) => ({ month: b.month, paid: b.bookedValue * 0.9 }));
  const rows = blendMonths(months, spend, bookings, paid);
  const s = summarize(rows, peso, "2026-08");

  it("totals and averages", () => {
    expect(s.totals.spend).toBe(76000);
    expect(s.totals.newCustomers).toBe(104);
    expect(s.avgBookingValue).toBe(4000);
    expect(s.totals.revenuePerPeso).toBe(r(s.totals.paid / 76000));
  });
  it("finds the spend ↔ customer pattern, excluding the partial month", () => {
    expect(s.correlation).toBeGreaterThan(0.95);
    expect(s.spendSplit).not.toBeNull();
    expect(s.spendSplit!.highNew).toBeGreaterThan(s.spendSplit!.lowNew);
    expect(s.spendSplit!.costPerExtraCustomer).toBeGreaterThan(0);
  });
  it("targets come from the best third of months", () => {
    // best cost per new customer months: 5000/8=625, 6000/9=666.67, 15000/20=750 -> median 666.67
    expect(s.targets.costPerNewCustomer).toBe(666.67);
    expect(s.targets.revenuePerPeso).not.toBeNull();
  });
  it("writes plain insights", () => {
    expect(s.insights.map((i) => i.text).join("\n")).toMatch(/Every ₱1 spent/);
    expect(s.insights.some((i) => /repeat customers/.test(i.text))).toBe(true);
  });
  it("warns when more spend brings no more customers", () => {
    const flat = blendMonths(months, spend, months.map((m) => ({ month: m, bookings: 10, newCustomers: 10, bookedValue: 40000, cancelled: 0 })), []);
    const f = summarize(flat, peso);
    expect(f.spendSplit?.costPerExtraCustomer).toBeNull();
    expect(f.insights.some((i) => i.tone === "warn" && /did not bring more/.test(i.text))).toBe(true);
  });
  it("too little data stays quiet", () => {
    const one = summarize(blendMonths(["2026-01"], [], [], []), peso);
    expect(one.correlation).toBeNull();
    expect(one.spendSplit).toBeNull();
    expect(one.insights).toEqual([]);
  });
});

const r = (n: number) => Math.round(n * 100) / 100;
