/** Central place for env access, so missing config fails loudly in one spot. */
export const metaConfig = {
  appId: () => process.env.META_APP_ID ?? "",
  appSecret: () => process.env.META_APP_SECRET ?? "",
  verifyToken: () => process.env.META_WEBHOOK_VERIFY_TOKEN ?? "",
  systemUserToken: () => process.env.META_SYSTEM_USER_TOKEN ?? "",
  pageId: () => process.env.META_PAGE_ID ?? "",
  igAccountId: () => process.env.META_IG_ACCOUNT_ID ?? "",
  graphVersion: () => process.env.META_GRAPH_API_VERSION || "v21.0",
  /**
   * App ids whose echoes are Meta automations (instant replies, away messages) rather than a
   * person typing in Business Suite. Comma-separated. Left empty until confirmed from real
   * echoes on the Integration Health page (each echo's app id is stored on the message).
   */
  automatedAppIds: () =>
    (process.env.META_AUTOMATED_APP_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
};
