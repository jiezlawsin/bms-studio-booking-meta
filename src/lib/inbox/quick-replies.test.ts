import { fillQuickReply, matchQuickReplies, normalizeShortcut, slashQuery } from "./quick-replies";

const list = [
  { id: "1", shortcut: "rates", title: "Package rates", body: "Our packages start at ₱1,500" },
  { id: "2", shortcut: "address", title: "Studio location", body: "We're at 123 Rizal St" },
  { id: "3", shortcut: "payment", title: "How to pay", body: "GCash or bank transfer. Rates include tax" },
];

describe("normalizeShortcut", () => {
  it("lowercases, strips the slash and odd characters", () => {
    expect(normalizeShortcut(" /Rates PH! ")).toBe("rates-ph");
    expect(normalizeShortcut("///")).toBe("");
    expect(normalizeShortcut("a".repeat(50))).toHaveLength(30);
  });
});

describe("slashQuery", () => {
  it("is active only while the draft is a single slash word", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/Rat")).toBe("rat");
    expect(slashQuery("/rates ")).toBeNull();
    expect(slashQuery("hello /rates")).toBeNull();
    expect(slashQuery("/a\nb")).toBeNull();
  });
});

describe("matchQuickReplies", () => {
  it("lists everything alphabetically for a bare slash", () => {
    expect(matchQuickReplies("", list).map((r) => r.shortcut)).toEqual(["address", "payment", "rates"]);
  });
  it("ranks shortcut prefix, then title, then body", () => {
    expect(matchQuickReplies("rat", list).map((r) => r.id)).toEqual(["1", "3"]);
    expect(matchQuickReplies("location", list).map((r) => r.id)).toEqual(["2"]);
    expect(matchQuickReplies("zzz", list)).toEqual([]);
  });
});

describe("fillQuickReply", () => {
  it("fills first name and full name", () => {
    expect(fillQuickReply("Hi {first_name}! ({name})", "Maria Santos")).toBe("Hi Maria! (Maria Santos)");
    expect(fillQuickReply("Hi {first_name}", "@maria.ig")).toBe("Hi maria.ig");
  });
  it("tidies up when the name is unknown", () => {
    expect(fillQuickReply("Hi {first_name}, thanks for messaging!", null)).toBe("Hi, thanks for messaging!");
    expect(fillQuickReply("Hello {FIRST_NAME} !", "")).toBe("Hello!");
  });
});
