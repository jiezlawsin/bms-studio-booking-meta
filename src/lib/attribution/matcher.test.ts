import { describe, expect, it } from "vitest";
import { decideMatch, nameTokens, scoreCandidate, type MatchBooking, type MatchCandidate } from "./matcher";

const day = 86_400_000;
const at = new Date("2026-11-20T10:00:00+08:00");
const booking: MatchBooking = { id: "b1", createdAt: at, clientName: "Ana Marie Reyes", clientEmail: "ana@x.ph", clientPhone: "0917 123 4567", socialHandles: [] };
const cand = (p: Partial<MatchCandidate>): MatchCandidate => ({
  conversationId: "c1",
  contactName: null,
  username: null,
  linkedEmail: null,
  linkedPhone: null,
  typedEmail: false,
  typedPhone: false,
  lastCustomerMessageBefore: new Date(at.getTime() - 3 * day),
  ...p,
});

describe("nameTokens", () => {
  it("drops accents, punctuation and stop words", () => {
    expect(nameTokens("María  dela Cruz-Santos Jr.")).toEqual(["maria", "dela", "cruz", "santos"]);
    expect(nameTokens("@ana.reyes")).toEqual(["ana", "reyes"]);
  });
});

describe("scoreCandidate", () => {
  it("typed phone is strong", () => {
    expect(scoreCandidate(booking, cand({ typedPhone: true }))?.score).toBeGreaterThanOrEqual(100);
  });
  it("matches linked phones in any format", () => {
    expect(scoreCandidate(booking, cand({ linkedPhone: "+63 917-123-4567" }))?.signals).toContain("linked_phone");
  });
  it("full name in any order, first name alone is weak", () => {
    expect(scoreCandidate(booking, cand({ contactName: "Reyes Ana" }))?.signals).toEqual(["full_name"]);
    expect(scoreCandidate(booking, cand({ contactName: "Ana Santos" }))?.signals).toEqual(["first_name"]);
  });
  it("social answer matches the IG handle or FB name", () => {
    const b = { ...booking, socialHandles: ["IG: @ana.reyes_"] };
    expect(scoreCandidate(b, cand({ username: "ana.reyes_" }))?.signals).toContain("social_handle");
    const fb = { ...booking, socialHandles: ["https://www.facebook.com/AnaMarieReyes"] };
    expect(scoreCandidate(fb, cand({ contactName: "Ana Marie Reyes" }))?.signals).toContain("social_handle");
    const other = { ...booking, socialHandles: ["fb: Ben Cruz"] };
    expect(scoreCandidate(other, cand({ contactName: "Ana Reyes" }))?.signals).not.toContain("social_handle");
  });
  it("needs a chat within 30 days unless staff linked the detail", () => {
    const old = new Date(at.getTime() - 40 * day);
    expect(scoreCandidate(booking, cand({ typedEmail: true, lastCustomerMessageBefore: old }))).toBeNull();
    expect(scoreCandidate(booking, cand({ typedEmail: true, lastCustomerMessageBefore: null }))).toBeNull();
    expect(scoreCandidate(booking, cand({ linkedEmail: "ANA@x.ph", lastCustomerMessageBefore: old }))?.score).toBe(100);
  });
  it("adds same-day chatting as a small boost", () => {
    const m = scoreCandidate(booking, cand({ contactName: "Ana Reyes", lastCustomerMessageBefore: new Date(at.getTime() - 3_600_000) }));
    expect(m?.signals).toEqual(["full_name", "chatted_same_day"]);
    expect(m?.score).toBe(55);
  });
});

describe("decideMatch", () => {
  it("auto-ties one strong chat", () => {
    const d = decideMatch(booking, [cand({ conversationId: "a", typedEmail: true }), cand({ conversationId: "b", contactName: "Ana Reyes" })]);
    expect(d).toMatchObject({ kind: "auto", match: { conversationId: "a" } });
  });
  it("suggests when two chats are strong", () => {
    const d = decideMatch(booking, [cand({ conversationId: "a", typedEmail: true }), cand({ conversationId: "b", typedPhone: true })]);
    expect(d.kind).toBe("suggest");
  });
  it("never auto-ties on name or social answer alone", () => {
    const b = { ...booking, socialHandles: ["Ana Marie Reyes"] };
    const d = decideMatch(b, [cand({ contactName: "Ana Marie Reyes", lastCustomerMessageBefore: new Date(at.getTime() - 60_000) })]);
    expect(d.kind).toBe("suggest");
  });
  it("first name alone is not even a suggestion", () => {
    expect(decideMatch(booking, [cand({ contactName: "Ana Santos" })]).kind).toBe("none");
  });
  it("skips chats staff said no to", () => {
    expect(decideMatch(booking, [cand({ conversationId: "a", typedEmail: true })], new Set(["a"])).kind).toBe("none");
  });
});
