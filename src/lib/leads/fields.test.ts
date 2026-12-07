import { describe, expect, it } from "vitest";
import { autoFollowUp, EMPTY_LEAD_FIELDS, extractLeadFacts, leadColumns, mergeLeadFacts, parseLeadFields, releaseField, setFieldByStaff, visitPlanOf } from "./fields";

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

// Sat 5 Dec 2026, 12 noon Manila (jiez's follow-up examples, 5 Dec 2026).
const sat = new Date("2026-12-05T04:00:00Z");
const y = (t: string, askedDate = false) => extractLeadFacts(t, { now: sat, askedDate });

describe("preferred date: day, week, month, none", () => {
  it.each([
    ["Available po ba Dec. 5?", "Dec 5", "2026-12-05"],
    ["Dec 8 po", "Dec 8", "2026-12-08"],
    ["December 18", "Dec 18", "2026-12-18"],
    ["12/18 po sana", "Dec 18", "2026-12-18"],
    ["Sabado po", "Dec 12 (Sabado)", "2026-12-12"],
    ["bukas po", "Dec 6 (tomorrow)", "2026-12-06"],
    ["Jan 3 po", "Jan 3, 2027", "2027-01-03"],
  ])("%s → %s", (t, value, day) => expect(y(t).values.date).toMatchObject({ value, day, kind: "day" }));

  it.each([
    ["next week po", "Week of Dec 7", "2026-12-07", "week"],
    ["sa December siguro", "December", "2026-12-05", "month"],
    ["this month po", "December", "2026-12-05", "month"],
    ["next month na lang", "January 2027", "2027-01-01", "month"],
    ["sa Jan na lang po", "January 2027", "2027-01-01", "month"],
  ])("%s → %s", (t, value, day, kind) => expect(y(t).values.date).toMatchObject({ value, day, kind }));

  it("a month alone needs a lead-in or our date question", () => {
    expect(y("Is the December promo still on?").values.date).toBeUndefined();
    expect(y("December po siguro", true).values.date).toMatchObject({ value: "December", kind: "month" });
    expect(y("may slot pa po ba?", true).values.date).toBeUndefined();
  });

  it("no date yet, only after we asked or when they talk about the date", () => {
    expect(y("No specific date pa po").values.date).toMatchObject({ value: "No date yet", kind: "none", day: null });
    expect(y("wala pa po", true).values.date).toMatchObject({ value: "No date yet", kind: "none" });
    expect(y("wala pa po").values.date).toBeUndefined();
    expect(y("not sure pa po sa date").values.date).toMatchObject({ kind: "none" });
  });

  it("jiez's sample chat: Dec. 5, then 4:00 pm", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, y("Good noon po. Available po ba Dec. 5?"), sat, "m1");
    const b = mergeLeadFacts(a, y("4:00 pm po"), sat, "m2");
    const c = mergeLeadFacts(b, y("Family portrait po"), sat, "m3");
    expect(c.fields.date).toMatchObject({ value: "Dec 5 · 4:00 PM", day: "2026-12-05", kind: "day" });
    expect(c.fields.package?.value).toBe("Family");
    expect(c.fields.visit).toBeUndefined();
    expect(leadColumns(c)).toEqual({ prefDate: new Date("2026-12-05T00:00:00Z"), prefDateKind: "day", visitPlan: null });
  });

  it("a vaguer answer keeps a day still to come; a passed day can be replaced", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, y("Dec 8 po"), sat, "m1");
    expect(mergeLeadFacts(a, y("sa December po"), sat, "m2")).toBe(a);
    const later = new Date("2026-12-10T04:00:00Z");
    const b = mergeLeadFacts(a, extractLeadFacts("wala pa po", { now: later, askedDate: true }), later, "m3");
    expect(b.fields.date).toMatchObject({ value: "No date yet", kind: "none" });
  });

  it("staff typing a date sets the day too", () => {
    const s = setFieldByStaff(EMPTY_LEAD_FIELDS, "date", "Dec 9 3pm", "Jiez", sat);
    expect(s.fields.date).toMatchObject({ value: "Dec 9 3pm", day: "2026-12-09", kind: "day", by: "staff" });
    expect(setFieldByStaff(EMPTY_LEAD_FIELDS, "date", "No date yet", "Jiez", sat).fields.date?.kind).toBe("none");
    expect(setFieldByStaff(EMPTY_LEAD_FIELDS, "date", "January", "Jiez", sat).fields.date).toMatchObject({ kind: "month", day: "2027-01-01" });
  });
});

describe("visit: walk-in, reserve, either", () => {
  it.each([
    ["Walk in na lang po kami", "Walk-in"],
    ["punta na lang po kami mamayang hapon", "Walk-in"],
    ["pwede po ba walk-in?", "Walk-in"],
    ["Kailangan pa po ba mag reserve?", "Walk-in"],
    ["Pa reserve po for Dec 12", "Reserve"],
    ["advance booking po sana", "Reserve"],
    ["nag fill up na po ako sa booking form", "Reserve"],
    ["Pwede po walk in or pa reserve na lang?", "Either"],
    ["either po, walk in or reserve", "Either"],
  ])("%s → %s", (t, want) => expect(y(t).values.visit?.value).toBe(want));

  it("nothing said = no value", () => {
    expect(y("Family portrait po").values.visit).toBeUndefined();
  });
  it("a newer answer replaces an older one; staff picks are kept", () => {
    const a = mergeLeadFacts(EMPTY_LEAD_FIELDS, y("walk in po"), sat, "m1");
    const b = mergeLeadFacts(a, y("pa reserve na lang po pala"), sat, "m2");
    expect(b.fields.visit?.value).toBe("Reserve");
    const staff = setFieldByStaff(EMPTY_LEAD_FIELDS, "visit", "walkin", "Jiez", sat);
    expect(staff.fields.visit?.value).toBe("Walk-in");
    expect(mergeLeadFacts(staff, y("pa reserve po"), sat).fields.visit?.value).toBe("Walk-in");
    expect(visitPlanOf("Either")).toBe("either");
  });
});
