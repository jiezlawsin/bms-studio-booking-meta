import { describe, expect, it } from "vitest";
import { asksPriceOrAvailability, hasGoneQuiet, leadPriority, nextStage, reachedSteps, stageRank } from "./stages";

const now = new Date("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("asksPriceOrAvailability", () => {
  it.each(["How much po?", "magkano po yung solo", "hm po", "Available po ba sa Dec 12?", "may slot pa po?", "what are your rates", "pricing for family"])(
    "detects %s",
    (t) => expect(asksPriceOrAvailability(t)).toBe(true),
  );
  it.each(["Thank you!", "We'll celebrate her birthday", "ok po", "", null])("ignores %s", (t) => expect(asksPriceOrAvailability(t)).toBe(false));
});

describe("nextStage", () => {
  const auto = (stage: Parameters<typeof nextStage>[0]["stage"]) => ({ stage, by: "auto" as const });

  it("new chat: plain hello stays new, price question jumps to asked_price", () => {
    expect(nextStage(auto("new"), { kind: "customer_message", text: "hello", staffHasReplied: false })).toBeNull();
    expect(nextStage(auto("new"), { kind: "customer_message", text: "magkano po?", staffHasReplied: false })).toBe("asked_price");
  });
  it("answer after a staff reply is engaged; never moves backwards", () => {
    expect(nextStage(auto("new"), { kind: "customer_message", text: "ok", staffHasReplied: true })).toBe("engaged");
    expect(nextStage(auto("link_sent"), { kind: "customer_message", text: "how much", staffHasReplied: true })).toBeNull();
  });
  it("booking link moves forward, revives quiet, never undoes booked", () => {
    expect(nextStage(auto("engaged"), { kind: "booking_link_sent" })).toBe("link_sent");
    expect(nextStage(auto("quiet"), { kind: "booking_link_sent" })).toBe("link_sent");
    expect(nextStage(auto("booked"), { kind: "booking_link_sent" })).toBeNull();
  });
  it("quiet chat comes back when the customer writes", () => {
    expect(nextStage(auto("quiet"), { kind: "customer_message", text: "hi again", staffHasReplied: true })).toBe("engaged");
    expect(nextStage(auto("quiet"), { kind: "customer_message", text: "available pa po?", staffHasReplied: true })).toBe("asked_price");
  });
  it("staff choice is kept, except a booking tie", () => {
    const staff = { stage: "lost" as const, by: "staff" as const };
    expect(nextStage(staff, { kind: "customer_message", text: "how much", staffHasReplied: true })).toBeNull();
    expect(nextStage(staff, { kind: "booking_link_sent" })).toBeNull();
    expect(nextStage(staff, { kind: "went_quiet" })).toBeNull();
    expect(nextStage(staff, { kind: "booking_tied" })).toBe("booked");
  });
  it("untie goes back to link_sent or engaged", () => {
    expect(nextStage(auto("booked"), { kind: "booking_untied", hasBookingLink: true })).toBe("link_sent");
    expect(nextStage(auto("booked"), { kind: "booking_untied", hasBookingLink: false })).toBe("engaged");
    expect(nextStage(auto("engaged"), { kind: "booking_untied", hasBookingLink: false })).toBeNull();
  });
  it("lost stays lost for automatic customer messages", () => {
    expect(nextStage(auto("lost"), { kind: "customer_message", text: "how much", staffHasReplied: true })).toBeNull();
  });
});

describe("hasGoneQuiet", () => {
  const base = { stage: "link_sent" as const, by: "auto" as const, lastCustomerMessageAt: hoursAgo(100), lastStaffReplyAt: hoursAgo(80) };
  it("after 3 days of no answer to staff", () => expect(hasGoneQuiet(base, now)).toBe(true));
  it("not before 3 days", () => expect(hasGoneQuiet({ ...base, lastStaffReplyAt: hoursAgo(60) }, now)).toBe(false));
  it("not when the customer wrote last", () => expect(hasGoneQuiet({ ...base, lastCustomerMessageAt: hoursAgo(70) }, now)).toBe(false));
  it("not for booked or staff-set", () => {
    expect(hasGoneQuiet({ ...base, stage: "booked" }, now)).toBe(false);
    expect(hasGoneQuiet({ ...base, by: "staff" }, now)).toBe(false);
  });
});

describe("leadPriority", () => {
  const base = { stage: "engaged" as const, stageAt: hoursAgo(100), lastCustomerMessageAt: hoursAgo(30), lastAdReferralAt: null };
  it("hot when asked price or got the link within 48h", () => {
    expect(leadPriority({ ...base, stage: "asked_price", stageAt: hoursAgo(10) }, now)).toBe("hot");
    expect(leadPriority({ ...base, stage: "link_sent", stageAt: hoursAgo(47) }, now)).toBe("hot");
    expect(leadPriority({ ...base, stage: "link_sent", stageAt: hoursAgo(49) }, now)).toBe("warm");
  });
  it("hot when an ad brought them in the last 24h", () => expect(leadPriority({ ...base, lastAdReferralAt: hoursAgo(5) }, now)).toBe("hot"));
  it("warm when active within 7 days, else cold", () => {
    expect(leadPriority(base, now)).toBe("warm");
    expect(leadPriority({ ...base, lastCustomerMessageAt: hoursAgo(24 * 8) }, now)).toBe("cold");
  });
  it("booked has none, lost and quiet are cold", () => {
    expect(leadPriority({ ...base, stage: "booked" }, now)).toBeNull();
    expect(leadPriority({ ...base, stage: "lost" }, now)).toBe("cold");
    expect(leadPriority({ ...base, stage: "quiet", lastAdReferralAt: hoursAgo(1) }, now)).toBe("cold");
  });
});

describe("funnel", () => {
  it("counts every step up to the furthest reached", () => {
    expect(reachedSteps(stageRank("link_sent"))).toEqual(["new", "engaged", "asked_price", "link_sent"]);
    expect(reachedSteps(0)).toEqual(["new"]);
  });
});
