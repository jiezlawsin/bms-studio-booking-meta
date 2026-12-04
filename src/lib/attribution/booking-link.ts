/**
 * Chat booking links (pure, unit tested in booking-link.test.ts). Staff send
 * https://www.aninagstudio.ph/book?c=K7M2QX (straight to the booking page); studio-booking saves the code on the booking it ends in
 * (bookings."chatRef"), and the cron ties that booking to the chat. Proof by the customer's own
 * click, so it counts as verified, like an ad referral.
 */

// No 0/O, 1/I/L: codes get read aloud and retyped.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const BOOKING_REF_LENGTH = 6;
/** How far back the cron looks for new bookings carrying a code. */
export const AUTO_TIE_LOOKBACK_DAYS = 14;
export const DEFAULT_SITE_URL = "https://www.aninagstudio.ph";

/** A new code from random bytes (crypto in production, fixed in tests). */
export function generateBookingRef(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(BOOKING_REF_LENGTH * 2);
  let out = "";
  // Rejection sampling keeps every letter equally likely (248 = 8 × 31).
  for (const b of Array.from(bytes)) {
    if (b >= 248) continue;
    out += ALPHABET[b % ALPHABET.length];
    if (out.length === BOOKING_REF_LENGTH) return out;
  }
  // Practically unreachable; pad deterministically so a code is always returned.
  return (out + "AAAAAA").slice(0, BOOKING_REF_LENGTH);
}

/** Where the link opens when the base URL is just the site (jiez, 4 Dec 2026: the booking page, not home). */
export const BOOKING_PATH = "/book";

/** The link staff send. A bare site URL gets /book; a base with its own path keeps it. */
export function bookingLinkUrl(base: string | undefined, code: string): string {
  const url = new URL(base?.trim() || DEFAULT_SITE_URL);
  if (url.pathname === "/" || url.pathname === "") url.pathname = BOOKING_PATH;
  url.searchParams.set("c", code);
  return url.toString();
}

/** Same shape as studio-booking's normalizeChatRef, so a typed or pasted code still matches. */
export function normalizeRef(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(v) ? v : null;
}

/** "Hi {first_name}, book here: {booking_link}" → the link filled in (empty string removes it). */
export function fillBookingLink(body: string, link: string): string {
  return body.replace(/\{booking_link\}/gi, link);
}

export const hasBookingLinkPlaceholder = (body: string) => /\{booking_link\}/i.test(body);
