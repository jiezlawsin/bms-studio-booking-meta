import { describe, expect, it } from "vitest";
import { buildWeek, type ObligationRow, type WeekInput } from "./compute";
import { weekWindow } from "./week";

const W = "2026-11-23";
const { from } = weekWindow(W);
// Manila time helper: day 0 = Monday
const at = (day: number, hour: number, min = 0) => new Date(from.getTime() + day * 86_400_000 + hour * 3_600_000 + min * 60_000);
const ob = (o: Partial<ObligationRow> & { conversationId: string; openedAt: Date }): ObligationRow => ({
  kind: "first",
  closedAt: o.openedAt,
  closeReason: "reply",
  responder: "staff",
  respondingUserId: "u1",
  businessSeconds: 300,
  breached: false,
  ...o,
});
const base = (over: Partial<WeekInput> = {}): WeekInput => ({
  week: W,
  from,
  obligations: [],
  chatInfo: new Map(),
  adChats: 0,
  linked: [],
  notLinked: [],
  bookingsNoChat: 0,
  adDaily: [],
  platformDaily: [],
  ...over,
});

describe("buildWeek", () => {
  it("counts inquiries once per chat per day and medians first replies", () => {
    const s = buildWeek(
      base({
        obligations: [
          ob({ conversationId: "c1", openedAt: at(0, 9), businessSeconds: 120 }),
          ob({ conversationId: "c1", openedAt: at(0, 15), businessSeconds: 600 }), // reopened same day
          ob({ conversationId: "c1", openedAt: at(0, 16), kind: "subsequent", businessSeconds: 60 }),
          ob({ conversationId: "c2", openedAt: at(5, 14), businessSeconds: 1800, breached: true, responder: "business_suite", respondingUserId: null }),
          ob({ conversationId: "c3", openedAt: at(5, 15), closedAt: null, closeReason: null, businessSeconds: null, breached: null }),
        ],
      }),
    );
    expect(s.chats).toBe(3);
    expect(s.days[0].chats).toBe(1);
    expect(s.days[5].chats).toBe(2);
    expect(s.days[0].firstReplySeconds).toBe(360);
    expect(s.reply).toMatchObject({ replies: 4, firstMedian: 600, pastTarget: 1, onTimePct: 75 });
    expect(s.staff.map((x) => x.key)).toEqual(["u1", "business_suite"]);
  });

  it("finds a clearly slower 4-hour block", () => {
    const fast = Array.from({ length: 20 }, (_, k) => ob({ conversationId: `f${k}`, openedAt: at(k % 5, 10), businessSeconds: 120 }));
    const slow = Array.from({ length: 6 }, (_, k) => ob({ conversationId: `s${k}`, openedAt: at(5, 14, k), businessSeconds: 1500 }));
    const s = buildWeek(base({ obligations: [...fast, ...slow] }));
    expect(s.slowSlot).toEqual({ day: 5, startHour: 12, chats: 6, median: 1500 });
  });

  it("booked = linked + not linked, revenue only from linked, new vs repeat", () => {
    const s = buildWeek(
      base({
        linked: [
          { at: at(1, 10), paid: 5000, kind: "new", adId: "a1" },
          { at: at(2, 10), paid: 3000, kind: "repeat", adId: null },
        ],
        notLinked: [{ at: at(2, 11), customerType: "repeat" }, { at: at(3, 11), customerType: null }],
        bookingsNoChat: 4,
      }),
    );
    expect(s.booked).toEqual({ linked: 2, notLinked: 2, paid: 8000, new: 2, repeat: 2, bookingsNoChat: 4 });
    expect(s.days[2].booked).toBe(2);
    expect(s.ads.bookings).toBe(1);
    expect(s.ads.paid).toBe(5000);
  });

  it("ads, per ad and FB vs IG estimates", () => {
    const s = buildWeek(
      base({
        linked: [{ at: at(1, 10), paid: 4000, kind: "new", adId: "a1" }],
        adDaily: [
          { adId: "a1", spend: 1000, leads: 20 },
          { adId: "a2", spend: 500, leads: 10 },
        ],
        platformDaily: [
          { adId: "a1", platform: "facebook", spend: 750, leads: 15 },
          { adId: "a1", platform: "instagram", spend: 250, leads: 5 },
          { adId: "a2", platform: "instagram", spend: 500, leads: 10 },
        ],
      }),
    );
    expect(s.ads).toEqual({ spend: 1500, leads: 30, bookings: 1, paid: 4000 });
    expect(s.adRows[0]).toMatchObject({ id: "a1", bookings: 1, paid: 4000, fbShare: 0.75 });
    expect(s.platform!.facebook).toEqual({ spend: 750, leads: 15, booked: 0.75, paid: 3000 });
    expect(s.platform!.instagram).toMatchObject({ spend: 750, leads: 15, booked: 0.25, paid: 1000 });
  });

  it("repeat vs new chats that booked", () => {
    const s = buildWeek(
      base({
        obligations: [ob({ conversationId: "r", openedAt: at(0, 9) }), ob({ conversationId: "n", openedAt: at(0, 9) }), ob({ conversationId: "m", openedAt: at(0, 9) })],
        chatInfo: new Map([
          ["r", { customerType: "repeat", booked: true }],
          ["n", { customerType: "new", booked: false }],
          ["m", { customerType: "maybe", booked: true }],
          ["other-week", { customerType: "repeat", booked: true }],
        ]),
      }),
    );
    expect(s.customers).toEqual({ repeatChats: 1, repeatBooked: 1, newChats: 2, newBooked: 1 });
  });
});
