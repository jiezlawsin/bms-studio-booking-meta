/** Central place for env access, so missing config fails loudly in one spot. */
export const metaConfig = {
  appId: () => process.env.META_APP_ID ?? "",
  appSecret: () => process.env.META_APP_SECRET ?? "",
  verifyToken: () => process.env.META_WEBHOOK_VERIFY_TOKEN ?? "",
  systemUserToken: () => process.env.META_SYSTEM_USER_TOKEN ?? "",
  pageId: () => process.env.META_PAGE_ID ?? "",
  igAccountId: () => process.env.META_IG_ACCOUNT_ID ?? "",
  /** Ad account id, digits only (the number after act= in Ads Manager). */
  adAccountId: () => (process.env.META_AD_ACCOUNT_ID ?? "").replace(/^act_/, ""),
  /** Token with ads_read for the ad account (a System User token). Never the Page token. */
  adsToken: () => process.env.META_ADS_TOKEN ?? "",
  graphVersion: () => process.env.META_GRAPH_API_VERSION || "v21.0",
  /** Local testing only: point Graph calls at a mock server. Never set in Vercel. */
  graphBaseUrl: () => process.env.META_GRAPH_BASE_URL || "https://graph.facebook.com",
  /**
   * App ids whose echoes are Meta automations (instant replies, away messages) rather than a
   * person typing in Business Suite. Comma-separated. Left empty until confirmed from real
   * echoes on the Integration Health page (each echo's app id is stored on the message).
   */
  automatedAppIds: () =>
    (process.env.META_AUTOMATED_APP_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
};
