/**
 * Chat-side match finder (pure, unit tested in booked-match.test.ts). The booking-side finder
 * (matcher.ts) starts from a booking and looks for its chat; this starts from a chat that is
 * marked booked (a "Booked"/"Paid" Page label, or staff) and looks for its booking. The same
 * scoring is used, so a chat and a booking agree on what a strong match is.
 */
import { extractContactDetails } from "./rules";
import { AUTO_SCORE, nameTokens, scoreCandidate, type MatchBooking, type MatchCandidate, type ScoredMatch, type Signal } from "./matcher";

/** A booked chat is known to have booked, so weaker clues are worth showing (staff decide). */
export const BOOKED_SUGGEST_SCORE = 30;
/** Bookings made up to this long after the chat's last customer message are considered. */
export const BOOKED_WINDOW_AFTER_DAYS = 30;
/** ...and from this long before its first one (a customer who booked, then wrote "booked na po"). */
export const BOOKED_WINDOW_BEFORE_DAYS = 2;

export interface ChatClues {
  emails: string[];
  /** last 10 digits */
  phones: string[];
  /** lower-case words with both letters and digits (booking reference codes), 5-24 chars */
  refWords: string[];
  /** lower-case words of the chat name and handle, 3+ chars */
  nameWords: string[];
}

const REF_WORD = /[a-z0-9][a-z0-9-]{3,22}[a-z0-9]/gi;

/** What a chat's customer messages and name give us to look bookings up with. */
export function chatClues(texts: Array<string | null | undefined>, name: string | null, username: string | null): ChatClues {
  const found = extractContactDetails(texts);
  const refs = new Set<string>();
  for (const t of texts) {
    for (const w of t?.match(REF_WORD) ?? []) {
      if (/[a-z]/i.test(w) && /\d/.test(w)) refs.add(w.toLowerCase());
    }
  }
  return {
    emails: found.emails,
    phones: Array.from(new Set(found.phones.map((p) => p.replace(/\D/g, "").slice(-10)))),
    refWords: Array.from(refs),
    nameWords: Array.from(new Set([...nameTokens(name), ...nameTokens(username)])).filter((t) => t.length >= 3),
  };
}

export interface BookedChat {
  conversationId: string;
  contactName: string | null;
  username: string | null;
  linkedEmail: string | null;
  linkedPhone: string | null;
  /** customer message times, any order */
  customerMessageTimes: Date[];
  clues: ChatClues;
}

export interface CandidateBooking extends MatchBooking {
  referenceCode: string;
}

const emailKey = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const phoneKey = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};

/** This chat as a match-finder candidate for one booking (what it typed, when it last wrote before it). */
export function asCandidate(chat: BookedChat, b: CandidateBooking): MatchCandidate {
  const before = chat.customerMessageTimes.filter((t) => t.getTime() <= b.createdAt.getTime());
  return {
    conversationId: chat.conversationId,
    contactName: chat.contactName,
    username: chat.username,
    linkedEmail: chat.linkedEmail,
    linkedPhone: chat.linkedPhone,
    typedEmail: !!emailKey(b.clientEmail) && chat.clues.emails.includes(emailKey(b.clientEmail)),
    typedPhone: !!phoneKey(b.clientPhone) && chat.clues.phones.includes(phoneKey(b.clientPhone)),
    typedReference: !!b.referenceCode && chat.clues.refWords.includes(b.referenceCode.toLowerCase()),
    lastCustomerMessageBefore: before.length ? new Date(Math.max(...before.map((t) => t.getTime()))) : null,
  };
}

export interface ScoredBooking {
  bookingId: string;
  score: number;
  signals: Signal[];
}

export type BookedDecision = { kind: "auto"; match: ScoredBooking } | { kind: "suggest"; matches: ScoredBooking[] } | { kind: "none" };

/**
 * Links automatically only when exactly one booking has a strong signal (a contact detail or the
 * reference). Otherwise the top 3 at or above BOOKED_SUGGEST_SCORE wait for staff. `dismissed` =
 * booking ids staff already said aren't this chat's.
 */
export function decideBookedChat(chat: BookedChat, bookings: CandidateBooking[], dismissed: Set<string> = new Set()): BookedDecision {
  const scored = bookings
    .filter((b) => !dismissed.has(b.id))
    .map((b) => {
      const m: ScoredMatch | null = scoreCandidate(b, asCandidate(chat, b));
      return m ? { bookingId: b.id, score: m.score, signals: m.signals } : null;
    })
    .filter((m): m is ScoredBooking => !!m && m.score >= BOOKED_SUGGEST_SCORE)
    .sort((x, y) => y.score - x.score);
  const strong = scored.filter((m) => m.score >= AUTO_SCORE);
  if (strong.length === 1) return { kind: "auto", match: strong[0] };
  return scored.length ? { kind: "suggest", matches: scored.slice(0, 3) } : { kind: "none" };
}

/** Page label names that mean booked by default (jiez, 4 Dec 2026). Staff can change the ticks. */
export const DEFAULT_BOOKED_LABELS = ["booked", "paid"];

export function isDefaultBookedLabel(name: string): boolean {
  return DEFAULT_BOOKED_LABELS.includes(name.trim().toLowerCase());
}

/** Reasons a booking didn't come from a chat ("Bookings, no chat" list). */
export const NO_CHAT_REASONS = { walk_in: "Walk-in", website: "Website, no chat", referral: "Referral / repeat, no chat", other: "Other" } as const;
export type NoChatReason = keyof typeof NO_CHAT_REASONS;
