import { describe, expect, it } from "vitest";
import { classifyCustomer, inquiryStart, nameKey, typedContacts, type CustomerTypeInput, type PastBooking } from "./customer-type";

const d = (s: string) => new Date(`${s}T10:00:00Z`);
const bk = (id: string, at: string, o: Partial<PastBooking> = {}): PastBooking => ({
  id, createdAt: d(at), clientName: "Bea Santos", clientEmail: "bea@mail.com", clientPhone: "0917 123 4567", packageName: "Family", paid: 5000, ...o,
});
const base: CustomerTypeInput = {
  inquiryStart: d("2026-12-01"), knownEmails: [], knownPhones: [], typedEmails: [], typedPhones: [], contactName: "Bea Santos", bookings: [], maybeDismissed: false,
};

describe("classifyCustomer", () => {
  it("is not known without any email, phone or name match", () => {
    expect(classifyCustomer({ ...base, contactName: "Kat" }).type).toBeNull();
  });
  it("repeat when a linked email has an earlier booking", () => {
    const r = classifyCustomer({ ...base, knownEmails: ["BEA@mail.com "], bookings: [bk("b2", "2025-07-01"), bk("b1", "2025-03-14")] });
    expect(r.type).toBe("repeat");
    expect(r.past.map((b) => b.id)).toEqual(["b1", "b2"]);
  });
  it("matches phones on the last 10 digits", () => {
    expect(classifyCustomer({ ...base, knownPhones: ["+63 917-123-4567"], bookings: [bk("b1", "2025-03-14", { clientEmail: "" })] }).type).toBe("repeat");
  });
  it("a first booking made in this inquiry is new", () => {
    expect(classifyCustomer({ ...base, knownEmails: ["bea@mail.com"], bookings: [bk("b1", "2026-12-03")] }).type).toBe("new");
  });
  it("new when known and no booking at all", () => {
    expect(classifyCustomer({ ...base, knownPhones: ["09171234567"] }).type).toBe("new");
  });
  it("typed email matching a past booking counts as repeat", () => {
    expect(classifyCustomer({ ...base, typedEmails: ["bea@mail.com"], bookings: [bk("b1", "2025-03-14")] }).type).toBe("repeat");
  });
  it("typed details without a past booking stay not known", () => {
    expect(classifyCustomer({ ...base, contactName: "x", typedEmails: ["bea@mail.com"] }).type).toBeNull();
  });
  it("exact two-word name gives maybe, unless dismissed", () => {
    const b = [bk("b1", "2025-03-14", { clientEmail: "other@mail.com", clientPhone: "" , clientName: "bea  SANTOS" })];
    expect(classifyCustomer({ ...base, bookings: b }).type).toBe("maybe");
    expect(classifyCustomer({ ...base, bookings: b, maybeDismissed: true }).type).toBeNull();
    expect(classifyCustomer({ ...base, contactName: "Bea", bookings: b }).type).toBeNull();
  });
  it("a known customer with no earlier booking is new even if the name matches someone", () => {
    const b = [bk("b1", "2025-03-14", { clientEmail: "other@mail.com", clientPhone: "" })];
    expect(classifyCustomer({ ...base, knownEmails: ["bea@mail.com"], bookings: b }).type).toBe("new");
  });
});

describe("helpers", () => {
  it("nameKey needs two words and ignores case, accents kept", () => {
    expect(nameKey("  Bea   Santos ")).toBe("bea santos");
    expect(nameKey("Bea")).toBeNull();
    expect(nameKey("José Rizal 🌸")).toBe("josé rizal");
  });
  it("typedContacts finds emails and PH mobiles", () => {
    const r = typedContacts(["email ko po Bea.S@Gmail.com", "cp 0917-123-4567 or +63 918 765 4321", "ref 12345"]);
    expect(r.emails).toEqual(["bea.s@gmail.com"]);
    expect(r.phones).toEqual(["9171234567", "9187654321"]);
  });
  it("inquiryStart is the first customer message after the last 14-day gap", () => {
    expect(inquiryStart([d("2026-01-01"), d("2026-01-02"), d("2026-11-30"), d("2026-12-02")], d("2026-01-01")).toISOString()).toBe(d("2026-11-30").toISOString());
    expect(inquiryStart([], d("2026-05-05")).toISOString()).toBe(d("2026-05-05").toISOString());
  });
});
