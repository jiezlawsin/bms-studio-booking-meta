/**
 * "Connect Facebook Page": Facebook Login for Business, used by the owner to grant the app's
 * Page permissions and (re)subscribe the Page to the webhook. Pure helpers; the routes do the I/O.
 * The user and Page tokens from this flow are used within the callback request and never stored:
 * the long-lived Page token stays in META_SYSTEM_USER_TOKEN (env var only, per CLAUDE.md).
 */

/** Round-1 App Review permissions. Instagram and ads are added when their review round comes. */
export const CONNECT_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_messaging"] as const;

/** Webhook fields the inbox needs from the Page. */
export const PAGE_WEBHOOK_FIELDS = [
  "messages",
  "message_echoes",
  "message_reads",
  "message_deliveries",
  "messaging_postbacks",
  "messaging_referrals",
] as const;

export const CONNECT_STATE_COOKIE = "meta_connect_state";

export function connectRedirectUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/meta/connect/callback`;
}

/**
 * Login dialog URL. With a Facebook Login for Business configuration id the permissions come from
 * that configuration; without one (classic Facebook Login) they are requested by scope.
 */
export function buildLoginUrl(p: { appId: string; graphVersion: string; redirectUri: string; state: string; configId?: string }): string {
  const url = new URL(`https://www.facebook.com/${p.graphVersion}/dialog/oauth`);
  url.searchParams.set("client_id", p.appId);
  url.searchParams.set("redirect_uri", p.redirectUri);
  url.searchParams.set("state", p.state);
  url.searchParams.set("response_type", "code");
  if (p.configId) url.searchParams.set("config_id", p.configId);
  else url.searchParams.set("scope", CONNECT_SCOPES.join(","));
  return url.toString();
}

export interface ManagedPage {
  id: string;
  name: string;
  access_token?: string;
  tasks?: string[];
}

/** The configured Page among those the person manages, or why it can't be used. */
export function pickPage(pages: ManagedPage[], pageId: string): { ok: true; page: ManagedPage } | { ok: false; reason: "no_pages" | "not_found" | "no_messaging_task" } {
  if (!pages.length) return { ok: false, reason: "no_pages" };
  const page = pages.find((p) => p.id === pageId);
  if (!page) return { ok: false, reason: "not_found" };
  if (page.tasks && !page.tasks.some((t) => t === "MESSAGING" || t === "MANAGE")) return { ok: false, reason: "no_messaging_task" };
  return { ok: true, page };
}

/** Which of the needed webhook fields our app is subscribed to on the Page. */
export function subscriptionStatus(apps: { id: string; subscribed_fields?: string[] }[], appId: string) {
  const ours = apps.find((a) => a.id === appId);
  const fields = ours?.subscribed_fields ?? [];
  const missing = PAGE_WEBHOOK_FIELDS.filter((f) => !fields.includes(f));
  return { subscribed: !!ours, fields, missing };
}

export const CONNECT_ERRORS: Record<string, string> = {
  denied: "Facebook login was cancelled.",
  state: "The login link expired. Press Connect again.",
  exchange: "Facebook didn't accept the login. Press Connect again.",
  no_pages: "That Facebook account doesn't manage any Page, or no Page was selected in the dialog.",
  not_found: "The selected Pages don't include the one this inbox uses (META_PAGE_ID). Choose ANINAG Studio in the dialog.",
  no_messaging_task: "Your role on the Page doesn't allow messaging. Ask a Page admin to connect.",
  subscribe: "Logged in, but subscribing the Page to the webhook failed. Try again.",
  config: "META_APP_ID, META_APP_SECRET or META_PAGE_ID isn't set.",
};
