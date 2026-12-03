import { describe, expect, it } from "vitest";
import { groupTotals, MESSAGING_STARTED, parseInsightRow, syncWindow, totals } from "./ads-map";

const row = {
  ad_id: "120200001",
  adset_id: "120200002",
  campaign_id: "120200003",
  date_start: "2026-12-01",
  date_stop: "2026-12-01",
  spend: "512.37",
  impressions: "10450",
  reach: "8211",
  clicks: "312",
  inline_link_clicks: "120",
  actions: [
    { action_type: "link_click", value: "120" },
    { action_type: MESSAGING_STARTED, value: "41" },
    { action_type: "onsite_conversion.messaging_first_reply", value: "30" },
  ],
};

describe("parseInsightRow", () => {
  it("parses Meta's string numbers and the messaging action", () => {
    expect(parseInsightRow(row)).toMatchObject({
      adId: "120200001",
      date: "2026-12-01",
      spend: 512.37,
      impressions: 10450,
      reach: 8211,
      clicks: 312,
      linkClicks: 120,
      messagingStarted: 41,
    });
  });

  it("defaults missing metrics to 0 and rejects rows without an ad id", () => {
    expect(parseInsightRow({ ad_id: "1", date_start: "2026-12-01" })).toMatchObject({ spend: 0, impressions: 0, messagingStarted: 0 });
    expect(parseInsightRow({ date_start: "2026-12-01" })).toBeNull();
    expect(parseInsightRow({ ad_id: "1", date_start: "Dec 1" })).toBeNull();
  });
});

describe("totals", () => {
  it("sums and derives CTR, CPC, CPM and cost per conversation", () => {
    const a = parseInsightRow(row)!;
    const b = parseInsightRow({ ...row, date_start: "2026-12-02", spend: "487.63", impressions: "9550", clicks: "188", inline_link_clicks: "80", actions: [{ action_type: MESSAGING_STARTED, value: "9" }] })!;
    expect(totals([a, b])).toEqual({
      spend: 1000,
      impressions: 20000,
      clicks: 500,
      linkClicks: 200,
      messagingStarted: 50,
      ctr: 2.5,
      cpc: 2,
      cpm: 50,
      costPerConversation: 20,
    });
  });

  it("returns null ratios when there is nothing to divide by", () => {
    expect(totals([])).toMatchObject({ spend: 0, ctr: null, cpc: null, cpm: null, costPerConversation: null });
  });

  it("groups by campaign, biggest spend first", () => {
    const a = parseInsightRow(row)!;
    const c = parseInsightRow({ ...row, campaign_id: "999", spend: "50" })!;
    expect(groupTotals([c, a, a], (r) => r.campaignId).map((g) => [g.key, g.spend])).toEqual([
      ["120200003", 1024.74],
      ["999", 50],
    ]);
  });
});

describe("syncWindow", () => {
  it("covers the last N Manila days including today", () => {
    // 2026-12-03 17:00 UTC is already Dec 4 in Manila
    expect(syncWindow(new Date("2026-12-03T17:00:00Z"), 3)).toEqual({ since: "2026-12-02", until: "2026-12-04" });
  });
});
