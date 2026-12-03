import { describe, expect, it } from "vitest";
import { importedPreview, mapConversation, type GraphConversation } from "./backfill-map";

const PAGE = "1051964921326474";
const conv: GraphConversation = {
  id: "t_123",
  updated_time: "2026-12-02T10:05:00+0000",
  participants: { data: [{ id: "psid-1", name: "Maria Santos", email: "psid-1@facebook.com" }, { id: PAGE, name: "ANINAG STUDIO" }] },
  messages: {
    data: [
      // Graph returns newest first
      { id: "m_3", created_time: "2026-12-02T10:05:00+0000", from: { id: PAGE, name: "ANINAG STUDIO" }, message: "Yes, it's open!" },
      { id: "m_2", created_time: "2026-12-02T10:01:00+0000", from: { id: "psid-1" }, message: "", attachments: { data: [{ mime_type: "image/jpeg", image_data: { url: "https://cdn/x.jpg" } }] } },
      { id: "m_1", created_time: "2026-12-02T10:00:00+0000", from: { id: "psid-1", name: "Maria Santos" }, message: "Hi! Is Dec 20 available?" },
    ],
  },
};

describe("mapConversation", () => {
  it("finds the customer and orders messages oldest first", () => {
    const c = mapConversation(conv, PAGE)!;
    expect(c.customerId).toBe("psid-1");
    expect(c.customerName).toBe("Maria Santos");
    expect(c.messages.map((m) => m.mid)).toEqual(["m_1", "m_2", "m_3"]);
    expect(c.messages.map((m) => m.fromCustomer)).toEqual([true, true, false]);
    expect(c.messages[1]).toMatchObject({ text: null, attachments: [{ type: "image", url: "https://cdn/x.jpg" }] });
    expect(c.messages[0].sentAt.toISOString()).toBe("2026-12-02T10:00:00.000Z");
  });

  it("skips conversations without a customer or messages", () => {
    expect(mapConversation({ ...conv, participants: { data: [{ id: PAGE }] } }, PAGE)).toBeNull();
    expect(mapConversation({ ...conv, messages: { data: [] } }, PAGE)).toBeNull();
  });

  it("builds previews for text and attachments", () => {
    const c = mapConversation(conv, PAGE)!;
    expect(importedPreview(c.messages[0])).toBe("Hi! Is Dec 20 available?");
    expect(importedPreview(c.messages[1])).toBe("[image]");
  });
});
