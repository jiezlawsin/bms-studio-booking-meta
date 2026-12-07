import { describe, expect, it } from "vitest";
import { addDays, buildStrip, followedUpToday, sectionsFor, sortFollowUps, type FollowUpRow } from "./follow-ups";

// Sat 5 Dec 2026, 10 AM Manila.
const today = "2026-12-05";
let n = 0;
const row = (p: Partial<FollowUpRow>): FollowUpRow => ({
  id: `c${++n}`, name: "X", contactId: "k", hasPhoto: false, platform: "messenger", priority: "warm", stage: "engaged", assignedUserId: null,
  day: null, dateKind: null, dateLabel: null, dateEvidence: null, visit: null, lead: "",
  lastMessageAt: "2026-12-03T04:00:00Z", lastCustomerMessageAt: "2026-12-03T04:00:00Z", lastStaffReplyAt: "2026-12-03T05:00:00Z",
  followUpAt: null, slaDueAt: null, preview: null, ...p,
});

describe("follow-ups", () => {
  it("adds days across months", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays(today, -2)).toBe("2026-12-03");
  });

  it("followed up = a staff message today, Manila time", () => {
    expect(followedUpToday({ lastStaffReplyAt: "2026-12-05T01:00:00Z" }, today)).toBe(true); // 9 AM
    expect(followedUpToday({ lastStaffReplyAt: "2026-12-04T15:30:00Z" }, today)).toBe(false); // 11:30 PM Fri
  });

  it("sorts: not done first, then hot, then walk-ins", () => {
    const done = row({ priority: "hot", lastStaffReplyAt: "2026-12-05T01:00:00Z" });
    const warmWalk = row({ priority: "warm", visit: "walkin" });
    const warmRes = row({ priority: "warm", visit: "reserve" });
    const hot = row({ priority: "hot" });
    expect(sortFollowUps([done, warmRes, warmWalk, hot], today).map((r) => r.id)).toEqual([hot.id, warmWalk.id, warmRes.id, done.id]);
  });

  it("splits today into shoot date, due, passed and coming, each chat once", () => {
    const shoot = row({ day: today, dateKind: "day" });
    const shootDue = row({ day: today, dateKind: "day", followUpAt: "2026-12-05T01:00:00Z" });
    const due = row({ followUpAt: "2026-12-05T08:00:00Z" });
    const notYet = row({ followUpAt: "2026-12-05T17:00:00Z" }); // Sun 1 AM Manila
    const passed = row({ day: "2026-12-04", dateKind: "day" });
    const old = row({ day: "2026-12-01", dateKind: "day" });
    const tomorrow = row({ day: "2026-12-06", dateKind: "day" });
    const month = row({ day: "2026-12-05", dateKind: "month" });
    const s = sectionsFor([shoot, shootDue, due, notYet, passed, old, tomorrow, month], today, today);
    expect(s.shoot.map((r) => r.id).sort()).toEqual([shoot.id, shootDue.id].sort());
    expect(s.due.map((r) => r.id)).toEqual([due.id]);
    expect(s.passed.map((r) => r.id)).toEqual([passed.id]);
    expect(s.coming.map((r) => r.id)).toEqual([tomorrow.id]);
  });

  it("another day shows only that day's shoot dates", () => {
    const tomorrow = row({ day: "2026-12-06", dateKind: "day" });
    const s = sectionsFor([tomorrow, row({ followUpAt: "2026-12-05T01:00:00Z" })], "2026-12-06", today);
    expect(s).toEqual({ shoot: [tomorrow], due: [], passed: [], coming: [] });
  });

  it("strip counts days and possible walk-ins", () => {
    const strip = buildStrip([row({ day: today, dateKind: "day", visit: "walkin" }), row({ day: today, dateKind: "day", visit: "either" }), row({ day: today, dateKind: "day" }), row({ day: "2026-12-11", dateKind: "day" })], today);
    expect(strip).toHaveLength(7);
    expect(strip[0]).toEqual({ day: today, count: 3, walkins: 2 });
    expect(strip[6]).toEqual({ day: "2026-12-11", count: 1, walkins: 0 });
  });
});
