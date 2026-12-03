/**
 * Match finder (pure, unit tested in matcher.test.ts): which chat a booking most likely came from.
 * The booking form's social media answer is a clue, never proof. Only a contact detail the
 * customer typed in chat (or staff linked) is strong enough to tie a booking automatically, and
 * only when exactly one chat has it; everything else becomes a suggestion staff confirm or reject.
 */

export interface MatchBooking {
  id: string;
  createdAt: Date;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  socialHandles: string[];
}

export interface MatchCandidate {
  conversationId: string;
  contactName: string | null;
  username: string | null;
  linkedEmail: string | null;
  linkedPhone: string | null;
  /** the customer typed the booking's email / phone in this chat */
  typedEmail: boolean;
  typedPhone: boolean;
  /** the customer typed the booking's reference code in this chat (e.g. after booking) */
  typedReference?: boolean;
  /** last customer message at or before the booking (null = none before it) */
  lastCustomerMessageBefore: Date | null;
}

export type Signal = "linked_email" | "linked_phone" | "typed_email" | "typed_phone" | "typed_reference" | "full_name" | "first_name" | "social_handle" | "chatted_same_day";

export const SIGNAL_LABEL: Record<Signal, string> = {
  linked_email: "Email linked to this chat",
  linked_phone: "Phone linked to this chat",
  typed_email: "Typed the booking's email in chat",
  typed_phone: "Typed the booking's phone in chat",
  typed_reference: "Sent the booking's reference code in chat",
  full_name: "Same full name",
  first_name: "Same first name",
  social_handle: "Booking form's social media answer matches",
  chatted_same_day: "Chatted within a day before booking",
};

const WEIGHT: Record<Signal, number> = {
  linked_email: 100,
  linked_phone: 100,
  typed_email: 100,
  typed_phone: 100,
  typed_reference: 100,
  full_name: 40,
  social_handle: 35,
  first_name: 15,
  chatted_same_day: 15,
};

/** At or above: strong (contact detail). Ties automatically when it's the only strong chat. */
export const AUTO_SCORE = 100;
/** At or above: shown to staff as a suggestion. */
export const SUGGEST_SCORE = 50;
/** A chat only counts if the customer wrote within this many days before booking. */
export const MATCH_WINDOW_DAYS = 30;

const STOP = new Set(["the", "and", "of", "jr", "sr", "ii", "iii", "mr", "mrs", "ms", "miss", "dr"]);

/** "María  dela Cruz-Santos" → ["maria", "dela", "cruz", "santos"] (accents dropped, no stop words). */
export function nameTokens(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^@/, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

const squash = (raw: string | null | undefined) => nameTokens(raw).join("");

/** Full name: the booking's first and last name words both appear in the chat name (any order). */
function nameSignal(bookingName: string, chatName: string | null): Signal | null {
  const b = nameTokens(bookingName);
  const c = new Set(nameTokens(chatName));
  if (!b.length || !c.size) return null;
  const first = b[0];
  const last = b[b.length - 1];
  if (b.length >= 2 && c.has(first) && c.has(last)) return "full_name";
  if (c.has(first) && first.length >= 3) return "first_name";
  return null;
}

/** The social answer ("fb: Ana Reyes", "@ana.reyes", a profile URL) matches the chat's name or handle. */
function socialSignal(handles: string[], c: MatchCandidate): boolean {
  const targets = [squash(c.username), squash(c.contactName)].filter((t) => t.length >= 4);
  if (!targets.length) return false;
  return handles.some((h) => {
    const cleaned = h.replace(/https?:\/\/\S*?(facebook|fb|instagram)\.com\/(profile\.php\?id=)?/gi, "").replace(/\b(fb|ig|facebook|instagram|messenger)\b\s*[:\-]?/gi, " ");
    const s = squash(cleaned);
    return s.length >= 4 && targets.some((t) => s === t || (s.length >= 6 && (t.includes(s) || s.includes(t))));
  });
}

const emailKey = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const phoneKey = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};

export interface ScoredMatch {
  conversationId: string;
  score: number;
  signals: Signal[];
}

export function scoreCandidate(b: MatchBooking, c: MatchCandidate): ScoredMatch | null {
  const before = c.lastCustomerMessageBefore;
  const strongLink = (emailKey(c.linkedEmail) && emailKey(c.linkedEmail) === emailKey(b.clientEmail)) || (phoneKey(c.linkedPhone) && phoneKey(c.linkedPhone) === phoneKey(b.clientPhone));
  // Staff-linked details count without timing (repeat customers); everything else needs a recent chat.
  if (!strongLink && (!before || b.createdAt.getTime() - before.getTime() > MATCH_WINDOW_DAYS * 86_400_000)) return null;
  const signals: Signal[] = [];
  if (emailKey(c.linkedEmail) && emailKey(c.linkedEmail) === emailKey(b.clientEmail)) signals.push("linked_email");
  if (phoneKey(c.linkedPhone) && phoneKey(c.linkedPhone) === phoneKey(b.clientPhone)) signals.push("linked_phone");
  if (c.typedEmail) signals.push("typed_email");
  if (c.typedPhone) signals.push("typed_phone");
  if (c.typedReference) signals.push("typed_reference");
  const n = nameSignal(b.clientName, c.contactName) ?? nameSignal(b.clientName, c.username);
  if (n) signals.push(n);
  if (b.socialHandles.length && socialSignal(b.socialHandles, c)) signals.push("social_handle");
  if (before && b.createdAt.getTime() - before.getTime() <= 86_400_000) signals.push("chatted_same_day");
  // Strong signals don't add up past one: two contact details are no more certain than one.
  const strong = signals.some((s) => WEIGHT[s] >= AUTO_SCORE);
  const weak = signals.filter((s) => WEIGHT[s] < AUTO_SCORE).reduce((a, s) => a + WEIGHT[s], 0);
  const score = (strong ? AUTO_SCORE : 0) + weak;
  return signals.length ? { conversationId: c.conversationId, score, signals } : null;
}

export type MatchDecision =
  | { kind: "auto"; match: ScoredMatch }
  | { kind: "suggest"; matches: ScoredMatch[] }
  | { kind: "none" };

/**
 * Auto-tie only when exactly one chat has a strong signal. Otherwise the top 3 candidates at or
 * above SUGGEST_SCORE are suggestions (several strong chats = the same person on two accounts, or
 * shared contact details: staff decide).
 */
export function decideMatch(b: MatchBooking, candidates: MatchCandidate[], dismissed: Set<string> = new Set()): MatchDecision {
  const scored = candidates
    .filter((c) => !dismissed.has(c.conversationId))
    .map((c) => scoreCandidate(b, c))
    .filter((m): m is ScoredMatch => !!m && m.score >= SUGGEST_SCORE)
    .sort((x, y) => y.score - x.score);
  const strong = scored.filter((m) => m.score >= AUTO_SCORE);
  if (strong.length === 1) return { kind: "auto", match: strong[0] };
  return scored.length ? { kind: "suggest", matches: scored.slice(0, 3) } : { kind: "none" };
}
