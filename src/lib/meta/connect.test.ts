import { buildLoginUrl, connectRedirectUri, pickPage, subscriptionStatus, PAGE_WEBHOOK_FIELDS } from "./connect";

describe("buildLoginUrl", () => {
  const base = { appId: "123", graphVersion: "v21.0", redirectUri: connectRedirectUri("https://inbox-dev.aninagstudio.ph/"), state: "abc" };
  it("uses the Login for Business configuration when there is one", () => {
    const u = new URL(buildLoginUrl({ ...base, configId: "cfg1" }));
    expect(u.origin + u.pathname).toBe("https://www.facebook.com/v21.0/dialog/oauth");
    expect(u.searchParams.get("config_id")).toBe("cfg1");
    expect(u.searchParams.get("scope")).toBeNull();
    expect(u.searchParams.get("redirect_uri")).toBe("https://inbox-dev.aninagstudio.ph/api/meta/connect/callback");
    expect(u.searchParams.get("state")).toBe("abc");
  });
  it("falls back to scopes", () => {
    const u = new URL(buildLoginUrl(base));
    expect(u.searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_manage_metadata,pages_messaging");
  });
});

describe("pickPage", () => {
  it("finds the configured page", () => {
    const r = pickPage([{ id: "1", name: "Other" }, { id: "2", name: "ANINAG", tasks: ["MESSAGING", "ANALYZE"] }], "2");
    expect(r.ok && r.page.name).toBe("ANINAG");
  });
  it("explains why not", () => {
    expect(pickPage([], "2")).toEqual({ ok: false, reason: "no_pages" });
    expect(pickPage([{ id: "1", name: "Other" }], "2")).toEqual({ ok: false, reason: "not_found" });
    expect(pickPage([{ id: "2", name: "A", tasks: ["ANALYZE"] }], "2")).toEqual({ ok: false, reason: "no_messaging_task" });
  });
});

describe("subscriptionStatus", () => {
  it("lists missing fields for our app only", () => {
    const s = subscriptionStatus([{ id: "other", subscribed_fields: ["messages"] }, { id: "123", subscribed_fields: ["messages", "message_echoes"] }], "123");
    expect(s.subscribed).toBe(true);
    expect(s.missing).toEqual(PAGE_WEBHOOK_FIELDS.filter((f) => f !== "messages" && f !== "message_echoes"));
    expect(subscriptionStatus([], "123")).toMatchObject({ subscribed: false, missing: [...PAGE_WEBHOOK_FIELDS] });
  });
});
