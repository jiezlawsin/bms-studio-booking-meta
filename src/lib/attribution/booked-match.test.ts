import { describe, expect, it } from "vitest";
import { chatClues, decideBookedChat, isDefaultBookedLabel, type BookedChat, type CandidateBooking } from "./booked-match";

const at = (s: string) => new Date(s);

function chat(over: Partial<BookedChat> = {}): BookedChat {
  return {
    conversationId: "c1",
    contactName: "Joy Ramos",
    username: null,
    linkedEmail: null,
    linkedPhone: null,
    customerMessageTimes: [at("2026-10-10T02:00:00Z"), at("2026-10-12T03:00:00Z")],
    clues: chatClues(["hi po magkano family portrait"], "Joy Ramos", null),
    ...over,
  };
}

function booking(id: string, over: Partial<CandidateBooking> = {}): CandidateBooking {
  return {
    id,
    referenceCode: `BK-${id}`,
    createdAt: at("2026-10-12T05:00:00Z"),
    clientName: "Someone Else",
    clientEmail: `${id}@mail.com`,
    clientPhone: "09170000000",
    socialHandles: [],
    ...over,
  };
}

describe("chatClues", () => {
  it("reads emails, phones, reference-like words and name words", () => {
    const c = chatClues(["email ko joy.r@Gmail.com", "0917 123 4567 po", "booked na! ref BK24817"], "Joy Ramos", "joy.ramos");
    expect(c.emails).toEqual(["joy.r@gmail.com"]);
    expect(c.phones).toEqual(["9171234567"]);
    expect(c.refWords).toContain("bk24817");
    expect(c.refWords).not.toContain("booked");
    expect(c.nameWords).toEqual(expect.arrayContaining(["joy", "ramos"]));
  });
});

describe("decideBookedChat", () => {
  it("links automatically when one booking has the email typed in chat", () => {
    const c = chat({ clues: chatClues(["joy@mail.com po"], "Joy Ramos", null) });
    const d = decideBookedChat(c, [booking("a", { clientEmail: "joy@mail.com" }), booking("b")]);
    expect(d).toMatchObject({ kind: "auto", match: { bookingId: "a" } });
  });

  it("links automatically on a typed booking reference", () => {
    const c = chat({ clues: chatClues(["done po, BK-x9"], "Joy Ramos", null) });
    const d = decideBookedChat(c, [booking("x9")]);
    expect(d).toMatchObject({ kind: "auto", match: { bookingId: "x9", signals: expect.arrayContaining(["typed_reference"]) } });
  });

  it("suggests name matches instead of linking", () => {
    const d = decideBookedChat(chat(), [booking("a", { clientName: "Joy Ramos" }), booking("b", { clientName: "Joy Santos" })]);
    expect(d.kind).toBe("suggest");
    if (d.kind === "suggest") expect(d.matches.map((m) => m.bookingId)).toEqual(["a", "b"]);
  });

  it("asks staff when two bookings have a strong signal", () => {
    const c = chat({ linkedPhone: "09171234567" });
    const d = decideBookedChat(c, [booking("a", { clientPhone: "+63 917 123 4567" }), booking("b", { clientPhone: "09171234567" })]);
    expect(d.kind).toBe("suggest");
  });

  it("skips dismissed bookings and ones before the chat with no strong signal", () => {
    const early = booking("old", { clientName: "Joy Ramos", createdAt: at("2026-10-01T00:00:00Z") });
    const d = decideBookedChat(chat(), [early, booking("a", { clientName: "Joy Ramos" })], new Set(["a"]));
    expect(d.kind).toBe("none");
  });
});

describe("isDefaultBookedLabel", () => {
  it("matches Booked and Paid, any case", () => {
    expect(isDefaultBookedLabel(" booked ")).toBe(true);
    expect(isDefaultBookedLabel("PAID")).toBe(true);
    expect(isDefaultBookedLabel("Follow up")).toBe(false);
  });
});
