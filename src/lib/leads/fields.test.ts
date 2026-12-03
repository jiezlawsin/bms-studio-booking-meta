import { describe, expect, it } from "vitest";
import { autoFollowUp, EMPTY_LEAD_FIELDS, extractLeadFacts, mergeLeadFacts, parseLeadFields, releaseField, setFieldByStaff } from "./fields";

// Thu 3 Dec 2026, 9 PM Manila.
const now = new Date("2026-12-03T13:00:00Z");
const ctx = { now, packages: ["Solo", "Duo", "Family", "Family Plus", "Barkada"] };
const x = (t: string) => extractLeadFacts(t, ctx);

describe("extractLeadFacts: package", () => {
  it("prefers the booking app's own package names, longest first", () => {
    expect(x("Magkano po yung Duo package?").values.package?.value).toBe("Duo");
    expect(x("hm po family plus").values.package?.value).toBe("Family Plus");
  });
  it("falls back to common words", () => {
    expect(extractLeadFacts("do you do maternity shoots?", { now }).values.package?.value).toBe("Maternity");
    expect(extractLeadFacts("couple shoot po sana", { now }).values.package?.value).toBe("Duo");
  });
  it("keeps the customer's words as evidence", () => {
    expect(x("Magkano po yung Duo package? For Dec 20 sana").values.package?.evidence).toContain("Duo");
  });
});

describe("extractLeadFacts: date and time", () => {
  it.each([
    ["For Dec 20 sana", "Dec 20"],
    ["available pa po December 24?", "Dec 24"],
    ["20th of December po", "Dec 20"],
    ["pwede po 12/28?", "Dec 28"],
    ["Jan 5 po", "Jan 5, 2027"],
    ["bukas po pwede?", "Dec 4 (tomorrow)"],
    ["this saturday po", "Dec 5 (Saturday)"],
    ["sa sabado po", "Dec 5 (Sabado)"],
  ])("%s → %s", (t, want) => expect(x(t).values.date?.value).toBe(want));

  it("reads day + time together", () => {
    expect(x("Dec 20 4pm po").values.date?.value).toBe("Dec 20 · 4 PM");
    expect(x("Dec 20, 4:30 p.m.").values.date?.value).toBe("Dec 20 · 4:30 PM");
  });
  it("a time alone attaches to the day we already know", () => {
    const first = mergeLeadFacts(EMPTY_LEAD_FIELDS, x("For Dec 20 sana"), now, "m1");
    const second = mergeLeadFacts(first, x("Pwede po 4 PM?"), now, "m2");
    expect(second.fields.date?.value).toBe("Dec 20 · 4 PM");
    expect(second.fields.date?.messageId).toBe("m2");
  });
  it("does not read prices or pax as dates", () => {
    expect(x("2/3 pax lang po").values.date).toBeUndefined();
    expect(x("₱2,499 po ba?").values.date).toBeUndefined();
  });
  it("needs a hint before short weekday words", () => {
    expect(x("sat na kami").values.date).toBeUndefined();
  });
});

describe("extractLeadFacts: people", () => {
  it.each([
    ["for 6 pax po", "6"],
    ["family of 5", "5"],
    ["6 of us po", "6"],
    ["kami ay apat na tao", "4"],
    ["me and my boyfriend", "2"],
    ["kaming dalawa lang", "2"],
  ])("%s → %s", (t, want) => expect(x(t).values.people?.value).toBe(want));
  it("ignores times and prices", () => {
    expect(x("for 4pm po").values.people).toBeUndefined();
    expect(x("for 30 mins?").values.people).toBeUndefined();
  });
});

describe("extractLeadFacts: budget, requests, intents", () => {
  it("reads a stated budget only", () => {
    expect(x("budget ko po 3k").values.budget?.value).toBe("₱3,000");
    expect(x("up to 2,500 lang po budget").values.budget?.value).toBe("₱2,500");
    expect(x("Duo is 2,499 right?").values.budget).toBeUndefined();
  });
  it("finds pets and special requests", () => {
    const r = x("can we bring our dog? and pwede may Christmas props?");
    expect(r.requests.map((q) => q.value)).toEqual(["Pet", "Props / theme"]);
    expect(r.intents).toContain("pets");
  });
  it("detects intent", () => {
    expect(x("magkano po?").intents).toEqual(["price"]);
    expect(x("may slot pa po sa Dec 20?").intents).toContain("availability");
    expect(x("sige po book na kami, send the link").intents).toContain("ready");
    expect(x("thank you po").intents).toEqual([]);
  });
});

describe("mergeLeadFacts", () => {
  it("returns the same object when nothing new was said", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, x("Duo po"), now, "m1");
    expect(mergeLeadFacts(a, x("ok po salamat"), now, "m2")).toBe(a);
  });
  it("a newer auto value replaces an older one", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, x("Duo po"), now, "m1");
    const b = mergeLeadFacts(a, x("actually family na lang po"), now, "m2");
    expect(b.fields.package).toMatchObject({ value: "Family", by: "auto", messageId: "m2" });
  });
  it("never replaces a staff value", () => {
    const staff = setFieldByStaff(EMPTY_LEAD_FIELDS, "package", "Family Plus", "Jiez", now);
    const after = mergeLeadFacts(staff, x("Duo po"), now, "m1");
    expect(after.fields.package).toMatchObject({ value: "Family Plus", by: "staff", byName: "Jiez" });
  });
  it("requests accumulate without repeats", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, x("can we bring our dog?"), now, "m1");
    const b = mergeLeadFacts(a, x("our dog is small, also Christmas props"), now, "m2");
    expect(b.fields.requests?.value).toBe("Pet, Props / theme");
  });
  it("a released field fills again", () => {
    const staff = setFieldByStaff(EMPTY_LEAD_FIELDS, "people", "", "Jiez", now);
    expect(mergeLeadFacts(staff, x("for 6 pax"), now).fields.people?.value).toBe("");
    expect(mergeLeadFacts(releaseField(staff, "people"), x("for 6 pax"), now).fields.people?.value).toBe("6");
  });
});

describe("parseLeadFields", () => {
  it("survives null and junk", () => {
    expect(parseLeadFields(null)).toEqual(EMPTY_LEAD_FIELDS);
    expect(parseLeadFields({ fields: { package: { value: 3 } }, intents: ["price", "nope"], followUp: { at: 1 } })).toEqual({ fields: {}, intents: ["price"], followUp: null });
  });
});

describe("autoFollowUp", () => {
  const replied = new Date("2026-12-03T10:00:00Z");
  it("24h after our reply when the customer asked price or got the link and went silent", () => {
    expect(autoFollowUp({ stage: "link_sent", lastStaffReplyAt: replied, lastCustomerMessageAt: new Date("2026-12-03T09:50:00Z"), current: null })).toEqual({ at: "2026-12-04T10:00:00.000Z", by: "auto" });
  });
  it("none while the customer is waiting on us, or once booked or lost", () => {
    expect(autoFollowUp({ stage: "asked_price", lastStaffReplyAt: replied, lastCustomerMessageAt: new Date("2026-12-03T11:00:00Z"), current: null })).toBeNull();
    const staff = { at: "2026-12-05T02:00:00.000Z", by: "staff" as const };
    expect(autoFollowUp({ stage: "booked", lastStaffReplyAt: replied, lastCustomerMessageAt: null, current: staff })).toBeNull();
    expect(autoFollowUp({ stage: "lost", lastStaffReplyAt: replied, lastCustomerMessageAt: null, current: null })).toBeNull();
  });
  it("keeps a staff follow-up", () => {
    const staff = { at: "2026-12-05T02:00:00.000Z", by: "staff" as const };
    expect(autoFollowUp({ stage: "engaged", lastStaffReplyAt: replied, lastCustomerMessageAt: null, current: staff })).toBe(staff);
  });
});
