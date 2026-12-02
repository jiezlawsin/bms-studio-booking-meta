import { normalizeWebhookBody, normalizeMessagingItem, previewText, type MessageEvent } from "./normalize";

const PAGE = "111";
const IG = "17841400000000000";
const CUSTOMER = "999";

const page = (messaging: object[]) => ({ object: "page", entry: [{ id: PAGE, time: 1, messaging }] });
const ig = (messaging: object[]) => ({ object: "instagram", entry: [{ id: IG, time: 1, messaging }] });

describe("normalizeWebhookBody", () => {
  it("parses a Messenger text message from a customer", () => {
    const [{ event }] = normalizeWebhookBody(
      page([{ sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 1764662400000, message: { mid: "m_1", text: "Hi, how much is Duo?" } }])
    );
    expect(event).toMatchObject({
      kind: "message", platform: "messenger", businessId: PAGE, customerId: CUSTOMER,
      mid: "m_1", text: "Hi, how much is Duo?", isEcho: false, dedupKey: "messenger:msg:m_1",
    });
    expect(event.timestamp.toISOString()).toBe("2025-12-02T08:00:00.000Z");
  });

  it("treats an echo's recipient as the customer and keeps app_id", () => {
    const [{ event }] = normalizeWebhookBody(
      page([{ sender: { id: PAGE }, recipient: { id: CUSTOMER }, timestamp: 1, message: { mid: "m_2", text: "Hello!", is_echo: true, app_id: 263902037430900 } }])
    );
    expect(event).toMatchObject({ kind: "message", customerId: CUSTOMER, isEcho: true, appId: "263902037430900" });
  });

  it("captures click-to-message ad referral on the first message", () => {
    const [{ event }] = normalizeWebhookBody(
      page([{
        sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 1,
        message: {
          mid: "m_3", text: "Is Dec 20 available?",
          referral: { source: "ADS", type: "OPEN_THREAD", ad_id: "120200000001", ads_context_data: { ad_title: "Christmas Duo", photo_url: "https://x/p.jpg" } },
        },
      }])
    );
    const m = event as MessageEvent;
    expect(m.referral).toMatchObject({ source: "ADS", adId: "120200000001", adTitle: "Christmas Duo" });
  });

  it("parses Instagram images, stickers and story mentions", () => {
    const [{ event }] = normalizeWebhookBody(
      ig([{
        sender: { id: CUSTOMER }, recipient: { id: IG }, timestamp: 1,
        message: { mid: "ig_1", attachments: [{ type: "image", payload: { url: "https://cdn/img.jpg" } }, { type: "story_mention", payload: { url: "https://cdn/s" } }] },
      }])
    );
    const m = event as MessageEvent;
    expect(m.platform).toBe("instagram");
    expect(m.attachments).toEqual([
      { type: "image", url: "https://cdn/img.jpg", title: undefined, stickerId: undefined },
      { type: "story_mention", url: "https://cdn/s", title: undefined, stickerId: undefined },
    ]);
    expect(previewText(m)).toBe("Photo");
  });

  it("flags deleted and unsupported Instagram messages", () => {
    const [{ event }] = normalizeWebhookBody(ig([{ sender: { id: CUSTOMER }, recipient: { id: IG }, timestamp: 1, message: { mid: "ig_2", is_deleted: true } }]));
    expect(event).toMatchObject({ isDeleted: true });
    expect(previewText(event as MessageEvent)).toBe("Message deleted");
  });

  it("parses reads, deliveries, postbacks and standalone referrals", () => {
    const events = normalizeWebhookBody(
      page([
        { sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 5, read: { watermark: 1000 } },
        { sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 6, delivery: { mids: ["a", "b"], watermark: 2000 } },
        { sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 7, postback: { mid: "pb_1", title: "Get Started", payload: "GET_STARTED", referral: { source: "ADS", ad_id: "42" } } },
        { sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 8, referral: { source: "SHORTLINK", ref: "xmas" } },
      ])
    ).map((e) => e.event);
    expect(events.map((e) => e.kind)).toEqual(["read", "delivery", "postback", "referral"]);
    expect(events[0]).toMatchObject({ dedupKey: "messenger:read:999:1000" });
    expect(events[1]).toMatchObject({ mids: ["a", "b"] });
    expect(events[2]).toMatchObject({ payload: "GET_STARTED", referral: { adId: "42" } });
    expect(events[3]).toMatchObject({ referral: { source: "SHORTLINK", ref: "xmas" } });
  });

  it("splits batched entries and keeps one event per item", () => {
    const body = {
      object: "page",
      entry: [
        { id: PAGE, messaging: [{ sender: { id: "1" }, recipient: { id: PAGE }, timestamp: 1, message: { mid: "a", text: "x" } }] },
        { id: PAGE, messaging: [{ sender: { id: "2" }, recipient: { id: PAGE }, timestamp: 1, message: { mid: "b", text: "y" } }] },
      ],
    };
    expect(normalizeWebhookBody(body).map((e) => e.event.dedupKey)).toEqual(["messenger:msg:a", "messenger:msg:b"]);
  });

  it("gives the same dedup key to a redelivered event", () => {
    const item = { sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 9, message: { mid: "same", text: "x" } };
    const a = normalizeWebhookBody(page([item]))[0].event.dedupKey;
    const b = normalizeWebhookBody(page([item]))[0].event.dedupKey;
    expect(a).toBe(b);
  });

  it("keeps unknown items so nothing is silently dropped", () => {
    const [{ event }] = normalizeWebhookBody(page([{ sender: { id: CUSTOMER }, recipient: { id: PAGE }, timestamp: 1, reaction: { mid: "m", action: "react", emoji: "❤" } }]));
    expect(event.kind).toBe("unknown");
    expect(event.dedupKey).toMatch(/^messenger:unknown:[0-9a-f]{32}$/);
  });

  it("ignores other objects, missing entries and messages without a mid", () => {
    expect(normalizeWebhookBody({ object: "user", entry: [] })).toEqual([]);
    expect(normalizeWebhookBody({ object: "page" })).toEqual([]);
    expect(normalizeMessagingItem("messenger", PAGE, { sender: { id: CUSTOMER }, message: { text: "no mid" } })).toBeNull();
  });
});
