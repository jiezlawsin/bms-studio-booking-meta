import { describe, expect, it } from "vitest";
import { addWeeks, averageTiles, dayIndex, emptyWeek, isWeek, lastCompleteWeek, weekLabel, weekOf, weekWindow } from "./week";

describe("week math (Manila)", () => {
  it("finds the Monday, crossing the UTC date line", () => {
    // Sunday 2026-11-29 17:00 UTC is Monday Nov 30, 1 AM in Manila
    expect(weekOf(new Date("2026-11-29T17:00:00Z"))).toBe("2026-11-30");
    expect(weekOf(new Date("2026-11-29T15:59:00Z"))).toBe("2026-11-23");
    expect(lastCompleteWeek(new Date("2026-12-04T05:00:00Z"))).toBe("2026-11-23");
  });
  it("window is Monday 00:00 Manila for 7 days", () => {
    const w = weekWindow("2026-11-23");
    expect(w.from.toISOString()).toBe("2026-11-22T16:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-11-29T16:00:00.000Z");
    expect(w.lastDay.toISOString().slice(0, 10)).toBe("2026-11-29");
    expect(dayIndex(new Date("2026-11-29T15:00:00Z"), w.from)).toBe(6);
    expect(weekLabel("2026-11-23")).toBe("Nov 23 – Nov 29");
  });
  it("validates week params and steps across years", () => {
    expect(isWeek("2026-11-23")).toBe(true);
    expect(isWeek("2026-11-24")).toBe(false);
    expect(isWeek("x")).toBe(false);
    expect(addWeeks("2026-12-28", 1)).toBe("2027-01-04");
  });
  it("averages tiles, skipping weeks without a value", () => {
    const a = emptyWeek("2026-11-16");
    const b = emptyWeek("2026-11-09");
    a.chats = 100;
    b.chats = 50;
    a.reply.firstMedian = 300;
    const avg = averageTiles([a, b]);
    expect(avg.chats).toBe(75);
    expect(avg.firstReply).toBe(300);
    expect(avg.roas).toBeNull();
  });
});
