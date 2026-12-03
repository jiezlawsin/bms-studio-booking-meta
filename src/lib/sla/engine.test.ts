import { describe, expect, it } from "vitest";
import {
  addBusinessSeconds,
  businessSecondsBetween,
  formatDuration,
  hasChatHours,
  median,
  planClose,
  planCustomerMessage,
  slaState,
  type ChatHours,
  type SlaConfig,
} from "./engine";

// Manila local time helper: m("2026-12-03 09:00") → Date (UTC+8).
const m = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);

const NINE_TO_NINE: ChatHours = Object.fromEntries(
  ["0", "1", "2", "3", "4", "5", "6"].map((d) => [d, { open: "09:00", close: "21:00" }]),
) as ChatHours;
// Closed Sundays (0).
const CLOSED_SUNDAY: ChatHours = { ...NINE_TO_NINE, "0": null };

const cfg = (chatHours: ChatHours | null = null): SlaConfig => ({
  firstResponseMinutes: 5,
  nextResponseMinutes: 10,
  warnPercent: 80,
  chatHours,
});

describe("chat hours", () => {
  it("treats missing or all-closed hours as 24/7", () => {
    expect(hasChatHours(null)).toBe(false);
    expect(hasChatHours({ "1": null })).toBe(false);
    expect(hasChatHours({ "1": { open: "10:00", close: "09:00" } })).toBe(false); // close before open
    expect(hasChatHours({ "1": { open: "9:00", close: "17:00" } })).toBe(false); // bad format
    expect(hasChatHours(NINE_TO_NINE)).toBe(true);
    expect(businessSecondsBetween(m("2026-12-03 23:00"), m("2026-12-03 23:10"), null)).toBe(600);
  });

  it("counts only the open part of a span", () => {
    // 20:55 → next day 09:05: 5 min before close + 5 min after open
    expect(businessSecondsBetween(m("2026-12-03 20:55"), m("2026-12-04 09:05"), NINE_TO_NINE)).toBe(600);
    expect(businessSecondsBetween(m("2026-12-03 22:00"), m("2026-12-04 08:00"), NINE_TO_NINE)).toBe(0);
    // A full open day is 12h
    expect(businessSecondsBetween(m("2026-12-03 00:00"), m("2026-12-04 00:00"), NINE_TO_NINE)).toBe(12 * 3600);
  });

  it("adds time inside hours, carrying overnight", () => {
    expect(addBusinessSeconds(m("2026-12-03 10:00"), 300, NINE_TO_NINE)).toEqual(m("2026-12-03 10:05"));
    // Message at 23:30: clock starts at 09:00 next day
    expect(addBusinessSeconds(m("2026-12-03 23:30"), 300, NINE_TO_NINE)).toEqual(m("2026-12-04 09:05"));
    // Message at 06:00 same day
    expect(addBusinessSeconds(m("2026-12-03 06:00"), 300, NINE_TO_NINE)).toEqual(m("2026-12-03 09:05"));
    // Two minutes before close: 2 today, 3 tomorrow
    expect(addBusinessSeconds(m("2026-12-03 20:58"), 300, NINE_TO_NINE)).toEqual(m("2026-12-04 09:03"));
  });

  it("skips closed days", () => {
    // 2026-12-05 is Saturday; 20:58 Sat + 5 min skips Sunday → Monday 09:03
    expect(addBusinessSeconds(m("2026-12-05 20:58"), 300, CLOSED_SUNDAY)).toEqual(m("2026-12-07 09:03"));
    expect(businessSecondsBetween(m("2026-12-05 20:58"), m("2026-12-07 09:03"), CLOSED_SUNDAY)).toBe(300);
  });

  it("supports a 24:00 close", () => {
    const late: ChatHours = { "4": { open: "09:00", close: "24:00" } };
    expect(addBusinessSeconds(m("2026-12-03 23:58"), 300, late)).toEqual(m("2026-12-10 09:03"));
  });
});

describe("planCustomerMessage", () => {
  const base = { cfg: cfg(), currentCycle: 0, conversationWasResolved: false, hasOpenObligation: false, lastHumanReplyAt: null };

  it("opens the first obligation of a new conversation", () => {
    const p = planCustomerMessage({ ...base, at: m("2026-12-03 10:00") })!;
    expect(p.kind).toBe("first");
    expect(p.cycle).toBe(1);
    expect(p.targetSeconds).toBe(300);
    expect(p.dueAt).toEqual(m("2026-12-03 10:05"));
    expect(p.warnAt).toEqual(new Date(m("2026-12-03 10:00").getTime() + 240_000));
  });

  it("joins an open obligation (grouping)", () => {
    expect(planCustomerMessage({ ...base, currentCycle: 1, hasOpenObligation: true, at: m("2026-12-03 10:01") })).toBeNull();
  });

  it("opens a subsequent obligation after a reply in the same cycle", () => {
    const p = planCustomerMessage({ ...base, currentCycle: 1, lastHumanReplyAt: m("2026-12-03 10:03"), at: m("2026-12-03 10:20") })!;
    expect(p.kind).toBe("subsequent");
    expect(p.cycle).toBe(1);
    expect(p.dueAt).toEqual(m("2026-12-03 10:30"));
  });

  it("starts a new cycle when the conversation was resolved (reopen)", () => {
    const p = planCustomerMessage({ ...base, currentCycle: 2, conversationWasResolved: true, lastHumanReplyAt: m("2026-12-01 10:00"), at: m("2026-12-03 10:00") })!;
    expect(p.kind).toBe("first");
    expect(p.cycle).toBe(3);
  });

  it("ignores a customer message older than the last human reply (late webhook)", () => {
    expect(planCustomerMessage({ ...base, currentCycle: 1, lastHumanReplyAt: m("2026-12-03 10:05"), at: m("2026-12-03 10:04") })).toBeNull();
  });

  it("uses chat hours for due and warn times", () => {
    const p = planCustomerMessage({ ...base, cfg: cfg(NINE_TO_NINE), at: m("2026-12-03 23:00") })!;
    expect(p.dueAt).toEqual(m("2026-12-04 09:05"));
    expect(p.warnAt).toEqual(m("2026-12-04 09:04"));
  });
});

describe("planClose", () => {
  it("reports wall and business seconds and breach", () => {
    const openedAt = m("2026-12-03 20:58");
    const dueAt = addBusinessSeconds(openedAt, 300, NINE_TO_NINE); // 09:03 next day
    const onTime = planClose({ openedAt, dueAt, closedAt: m("2026-12-04 09:01"), hours: NINE_TO_NINE });
    expect(onTime).toEqual({ wallSeconds: 12 * 3600 + 3 * 60, businessSeconds: 180, breached: false });
    const late = planClose({ openedAt, dueAt, closedAt: m("2026-12-04 09:10"), hours: NINE_TO_NINE });
    expect(late.breached).toBe(true);
    expect(late.businessSeconds).toBe(720);
  });

  it("never returns negative durations", () => {
    const openedAt = m("2026-12-03 10:00");
    expect(planClose({ openedAt, dueAt: m("2026-12-03 10:05"), closedAt: m("2026-12-03 09:59"), hours: null })).toEqual({
      wallSeconds: 0,
      businessSeconds: 0,
      breached: false,
    });
  });
});

describe("helpers", () => {
  it("slaState", () => {
    const warn = m("2026-12-03 10:04");
    const due = m("2026-12-03 10:05");
    expect(slaState(m("2026-12-03 10:01"), warn, due)).toBe("ok");
    expect(slaState(m("2026-12-03 10:04"), warn, due)).toBe("warning");
    expect(slaState(m("2026-12-03 10:05"), warn, due)).toBe("overdue");
    expect(slaState(m("2026-12-03 10:05"), null, null)).toBeNull();
  });

  it("median and formatDuration", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(formatDuration(42)).toBe("42s");
    expect(formatDuration(240)).toBe("4m");
    expect(formatDuration(3900)).toBe("1h 05m");
    expect(formatDuration(2 * 86400 + 3 * 3600)).toBe("2d 3h");
  });
});
