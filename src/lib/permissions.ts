/**
 * Inbox permission keys. They live in studio-booking's role_permissions table, so roles are
 * still managed in one place (booking app → Team → Roles). Until the booking app lists these
 * keys in its Roles editor, roles that already have `settings.manage_integrations` (the owner)
 * get every inbox permission so the inbox is usable from day one.
 */
export const INBOX_PERMISSIONS = [
  "inbox.view", // see the inbox (own + unassigned conversations)
  "inbox.view_all", // see every conversation, including other staff's
  "inbox.reply", // send replies
  "inbox.assign", // assign / reassign conversations
  "inbox.manage_settings", // integration health, replay, quick replies, SLA targets
  "marketing.view", // ads reports (results only: impressions, clicks, conversations)
  "marketing.view_spend", // peso figures in ads reports (spend, cost per result)
] as const;

export type InboxPermission = (typeof INBOX_PERMISSIONS)[number];

const BOOTSTRAP_KEY = "settings.manage_integrations";

/** Maps a studio-booking role's permission list to this app's permissions. */
export function resolveInboxPermissions(rolePermissions: string[]): InboxPermission[] {
  if (rolePermissions.includes(BOOTSTRAP_KEY)) return [...INBOX_PERMISSIONS];
  return INBOX_PERMISSIONS.filter((k) => rolePermissions.includes(k));
}
