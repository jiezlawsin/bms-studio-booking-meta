import { z } from "zod";

/** Pure helpers for quick replies (shared by the API and the reply box). */

export const MAX_SHORTCUT_LENGTH = 30;
export const MAX_QUICK_REPLY_LENGTH = 2000; // same as a Messenger reply

export interface QuickReplyLike {
  id: string;
  shortcut: string;
  title: string;
  body: string;
}

/** "/Rates PH" -> "rates-ph". Letters, digits, - and _ only. Empty string when nothing is left. */
export function normalizeShortcut(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, MAX_SHORTCUT_LENGTH);
}

/**
 * The search text when the reply box holds only a slash command ("/", "/rat"), otherwise null.
 * Typing a space or a second line ends the command so a normal message starting with "/" still works.
 */
export function slashQuery(draft: string): string | null {
  const m = /^\/([\w-]*)$/.exec(draft);
  return m ? m[1].toLowerCase() : null;
}

/** Shortcut prefix matches first, then shortcut/title contains, then body contains. */
export function matchQuickReplies<T extends QuickReplyLike>(query: string, list: T[], limit = 8): T[] {
  const q = query.toLowerCase();
  if (!q) return [...list].sort((a, b) => a.shortcut.localeCompare(b.shortcut)).slice(0, limit);
  const rank = (r: T) => {
    if (r.shortcut.startsWith(q)) return 0;
    if (r.shortcut.includes(q) || r.title.toLowerCase().includes(q)) return 1;
    if (r.body.toLowerCase().includes(q)) return 2;
    return -1;
  };
  return list
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k >= 0)
    .sort((a, b) => a.k - b.k || a.r.shortcut.localeCompare(b.r.shortcut))
    .slice(0, limit)
    .map((x) => x.r);
}

/**
 * Fills `{first_name}` and `{name}` from the contact. With no name the placeholder is dropped and
 * the punctuation around it tidied, so "Hi {first_name}, thanks" becomes "Hi, thanks".
 */
export function fillQuickReply(body: string, contactName: string | null | undefined): string {
  const full = (contactName ?? "").replace(/^@/, "").trim();
  const first = full.split(/\s+/)[0] ?? "";
  const out = body.replace(/\{first_name\}/gi, first).replace(/\{name\}/gi, full);
  if (full) return out;
  return out.replace(/[ \t]+([,.!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
}

/** Request body for creating or editing a quick reply. */
export const QuickReplyBody = z.object({
  shortcut: z.string().transform(normalizeShortcut).pipe(z.string().min(1, "Shortcut is required")),
  title: z.string().trim().min(1, "Title is required").max(80),
  body: z.string().trim().min(1, "Text is required").max(MAX_QUICK_REPLY_LENGTH),
});
