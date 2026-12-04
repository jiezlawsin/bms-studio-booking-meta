import { describe, expect, it } from "vitest";
import { takeaways } from "./takeaways";
import { emptyWeek, type WeekStats } from "./week";

const money = (n: number) => `₱${Math.round(n).toLocaleString("en-PH")}`;
const names: Record<string, string> = { a1: "Couples promo", a2: "Holiday mini", a3: "Pet teaser" };
const opts = { showSpend: true, money, adName: (id: string) => names[id] ?? id };

function week(over: (s: WeekStats) => void): WeekStats {
  const s = emptyWeek("2026-11-23");
  over(s);
  return s;
}

const cur = week((s) => {
  s.chats = 600;
  s.ads = { spend: 10000, leads: 200, bookings: 12, paid: 60000 };
  s.adRows = [
    { id: "a2", spend: 3900, leads: 41, bookings: 0, paid: 0, fbShare: 0.6 },
    { id: "a1", spend: 3000, leads: 80, bookings: 9, paid: 40000, fbShare: 0.4 },
    { id: "a3", spend: 2000, leads: 20, bookings: 3, paid: 20000, fbShare: 0.1 },
  ];
  s.platform = { facebook: { spend: 5200, leads: 100, booked: 6, paid: 30000 }, instagram: { spend: 3800, leads: 100, booked: 6, paid: 30000 } };
  s.reply = { replies: 500, firstMedian: 840, allMedian: 300, onTimePct: 84, pastTarget: 38 };
  s.slowSlot = { day: 5, startHour: 12, chats: 31, median: 1560 };
  s.booked = { linked: 24, notLinked: 7, paid: 168500, new: 22, repeat: 9, bookingsNoChat: 11 };
  s.customers = { newChats: 548, newBooked: 22, repeatChats: 21, repeatBooked: 9 };
});
const prev = week((s) => {
  s.chats = 638;
  s.reply.firstMedian = 360;
  s.booked = { linked: 20, notLinked: 6, paid: 150000, new: 20, repeat: 6, bookingsNoChat: 8 };
  s.adRows = [{ id: "a3", spend: 2000, leads: 40, bookings: 2, paid: 0, fbShare: 0.1 }];
});

describe("takeaways", () => {
  const t = takeaways(cur, prev, opts);
  const ids = t.map((x) => x.id);
  it("at most 5, the most useful first", () => {
    expect(t.length).toBe(5);
    expect(ids.slice(0, 3)).toEqual(["best-ad", "no-booking-ad", "reply-slower"]);
  });
  it("best ad = lowest cost per booking with 2+ bookings", () => {
    expect(t[0].title).toBe('"Couples promo" booked 9 for ₱3,000 spend');
    expect(t[0].detail).toMatch(/₱333 per booking/);
  });
  it("names the ad that spent with no booking", () => {
    expect(t[1].title).toBe('"Holiday mini" spent ₱3,900, 41 leads, 0 bookings');
  });
  it("reply slowdown names the slow block", () => {
    const r = t.find((x) => x.id === "reply-slower")!;
    expect(r.title).toBe("First replies slowed to 14m (was 6m).");
    expect(r.detail).toMatch(/^Sat 12 PM to 4 PM/);
    expect(r.action).toBe("Add cover Sat afternoon");
  });
  it("not-linked and platform make the cut", () => {
    expect(ids).toContain("not-linked");
    expect(ids).toContain("platform");
  });
  it("no money without spend access", () => {
    const n = takeaways(cur, prev, { ...opts, showSpend: false });
    expect(n.map((x) => `${x.title} ${x.detail ?? ""}`).join(" ")).not.toMatch(/₱/);
    expect(n[0].title).toBe('"Couples promo" booked 9 from 80 leads');
  });
  it("cost per lead jump on last week", () => {
    const all = takeaways(
      week((s) => {
        s.adRows = [{ id: "a3", spend: 2000, leads: 20, bookings: 1, paid: 0, fbShare: null }];
        s.ads.spend = 2000;
      }),
      prev,
      opts,
    );
    expect(all.find((x) => x.id === "cpl-jump")?.title).toBe('"Pet teaser" leads cost ₱100 (was ₱50)');
  });
  it("quiet week = nothing to say", () => {
    expect(takeaways(emptyWeek("2026-11-23"), null, opts)).toEqual([]);
  });
});
