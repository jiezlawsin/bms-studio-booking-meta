import { describe, expect, it } from "vitest";
import { MESSAGING_STARTED, parseMonthlyPlatformRow, parsePlatformRow, platformGroup } from "./ads-map";
import { adShares, fbFraction, groupSums, pick, splitByAd } from "./platform-split";

// Meta-shaped rows from /act_X/insights?level=ad&time_increment=1&breakdowns=publisher_platform
const graphRow = (platform: string, spend: string, leads: string) => ({
  ad_id: "120200001",
  adset_id: "120200002",
  campaign_id: "120200003",
  date_start: "2026-12-01",
  date_stop: "2026-12-01",
  publisher_platform: platform,
  spend,
  impressions: "1000",
  clicks: "30",
  inline_link_clicks: "12",
  actions: [{ action_type: MESSAGING_STARTED, value: leads }],
});

describe("platform rows", () => {
  it("parses a publisher_platform row and keeps Meta's raw value", () => {
    expect(parsePlatformRow(graphRow("instagram", "120.50", "4"))).toMatchObject({ adId: "120200001", platform: "instagram", spend: 120.5, messagingStarted: 4, date: "2026-12-01" });
    expect(parsePlatformRow({ ...graphRow("facebook", "1", "0"), publisher_platform: undefined })).toBeNull();
    expect(parseMonthlyPlatformRow({ date_start: "2026-11-01", publisher_platform: "facebook", spend: "10" })).toMatchObject({ month: "2026-11-01", platform: "facebook", spend: 10 });
  });

  it("groups Messenger, Audience Network, Threads and unknown as other", () => {
    expect(["facebook", "instagram", "messenger", "audience_network", "threads", "unknown", undefined].map(platformGroup)).toEqual(["facebook", "instagram", "other", "other", "other", "other", "other"]);
  });
});

describe("adShares", () => {
  it("uses lead share, falling back to spend share when the ad had no leads", () => {
    const s = adShares([
      { adId: "a", platform: "facebook", spend: 100, messagingStarted: 3 },
      { adId: "a", platform: "instagram", spend: 100, messagingStarted: 1 },
      { adId: "b", platform: "facebook", spend: 30, messagingStarted: 0 },
      { adId: "b", platform: "instagram", spend: 10, messagingStarted: 0 },
      { adId: "c", platform: "facebook", spend: 0, messagingStarted: 0 },
    ]);
    expect(s.get("a")).toEqual({ facebook: 0.75, instagram: 0.25, other: 0 });
    expect(s.get("b")).toEqual({ facebook: 0.75, instagram: 0.25, other: 0 });
    expect(s.has("c")).toBe(false);
  });
});

describe("splitByAd", () => {
  it("splits outcomes by their ad's shares and keeps the rest unsplit so totals add up", () => {
    const shares = new Map([["a", { facebook: 0.75, instagram: 0.25, other: 0 }]]);
    const out = splitByAd([{ adId: "a", paid: 4000 }, { adId: null, paid: 1000 }, { adId: "zz", paid: 500 }], shares, (x) => x.paid);
    expect(out).toEqual({ facebook: 3000, instagram: 1000, other: 0, unsplit: 1500 });
    expect(out.facebook + out.instagram + out.other + out.unsplit).toBe(5500);
  });

  it("pick returns the whole value for all and the placement part otherwise", () => {
    const s = { facebook: 0.6, instagram: 0.4, other: 0 };
    expect(pick(10, s, "all")).toBe(10);
    expect(pick(10, s, "instagram")).toBe(4);
    expect(pick(10, undefined, "facebook")).toBe(0);
  });
});

describe("groupSums / fbFraction", () => {
  it("sums per group and gives Facebook's part of FB+IG", () => {
    const s = groupSums([{ platform: "facebook", v: 3 }, { platform: "instagram", v: 1 }, { platform: "messenger", v: 5 }], (r) => r.v);
    expect(s).toEqual({ facebook: 3, instagram: 1, other: 5 });
    expect(fbFraction(s)).toBe(0.75);
    expect(fbFraction({ facebook: 0, instagram: 0, other: 2 })).toBeNull();
  });
});
