import { shortTime, windowLeft } from "./utils";

describe("shortTime (Manila)", () => {
  const now = new Date("2026-12-02T08:00:00Z"); // 4:00 PM Manila, Wed
  it("shows the time for today", () => expect(shortTime("2026-12-02T01:30:00Z", now)).toBe("9:30 AM"));
  it("shows the weekday within a week", () => expect(shortTime("2026-11-30T05:00:00Z", now)).toBe("Mon"));
  it("shows the date for older messages", () => expect(shortTime("2026-11-20T05:00:00Z", now)).toBe("Nov 20"));
  it("uses the Manila date, not UTC", () => expect(shortTime("2026-12-01T17:00:00Z", now)).toBe("1:00 AM"));
});

describe("windowLeft", () => {
  const now = new Date("2026-12-02T08:00:00Z");
  it("formats hours and minutes", () => expect(windowLeft("2026-12-02T10:14:00Z", now)).toBe("2h 14m left"));
  it("formats minutes only", () => expect(windowLeft("2026-12-02T08:09:30Z", now)).toBe("9m left"));
  it("is closed once passed", () => expect(windowLeft("2026-12-02T07:59:00Z", now)).toBe("closed"));
  it("is null without a customer message", () => expect(windowLeft(null, now)).toBeNull());
});
