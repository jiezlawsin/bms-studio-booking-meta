/**
 * Lead details (package, preferred date, people, budget, requests) and customer intent, filled
 * automatically from customer messages and correctable by staff. Pure rules, no database: the
 * server code in ./server.ts stores the result in conversations."leadFields" (JSON).
 *
 * Rule of thumb: an automatic value is replaced by a newer automatic one (the customer changed
 * their mind), but never replaces a value staff typed. Staff can hand a field back to automatic.
 */
import { formatInTimeZone, toZonedTime } from "date-fns-tz";

export const LEAD_FIELD_KEYS = ["package", "date", "people", "budget", "requests"] as const;
export type LeadFieldKey = (typeof LEAD_FIELD_KEYS)[number];

export const LEAD_FIELD_LABEL: Record<LeadFieldKey, string> = {
  package: "Package",
  date: "Preferred date",
  people: "People",
  budget: "Budget",
  requests: "Pet / special requests",
};

export const INTENTS = ["price", "availability", "pets", "ready"] as const;
export type Intent = (typeof INTENTS)[number];
export const INTENT_LABEL: Record<Intent, string> = { price: "Price", availability: "Availability", pets: "Pets", ready: "Ready to book" };

export interface LeadFieldValue {
  value: string;
  by: "auto" | "staff";
  /** The customer's words the value came from (auto), shortened. */
  evidence?: string | null;
  /** ISO time it was set. */
  at: string;
  /** Staff name for staff edits. */
  byName?: string | null;
  /** The message the value came from (auto), so staff can jump to it. */
  messageId?: string | null;
}

export interface FollowUp {
  /** ISO due time. */
  at: string;
  by: "auto" | "staff";
  byName?: string | null;
}

export interface LeadFields {
  fields: Partial<Record<LeadFieldKey, LeadFieldValue>>;
  intents: Intent[];
  followUp: FollowUp | null;
}

export const EMPTY_LEAD_FIELDS: LeadFields = { fields: {}, intents: [], followUp: null };

const TZ = "Asia/Manila";

export function isLeadFieldKey(v: unknown): v is LeadFieldKey {
  return typeof v === "string" && (LEAD_FIELD_KEYS as readonly string[]).includes(v);
}

/** Reads the stored JSON defensively (old rows are null; bad shapes are ignored). */
export function parseLeadFields(raw: unknown): LeadFields {
  if (!raw || typeof raw !== "object") return { fields: {}, intents: [], followUp: null };
  const r = raw as Record<string, unknown>;
  const fields: LeadFields["fields"] = {};
  const f = (r.fields ?? {}) as Record<string, unknown>;
  for (const k of LEAD_FIELD_KEYS) {
    const v = f[k] as Partial<LeadFieldValue> | undefined;
    if (v && typeof v.value === "string" && (v.by === "auto" || v.by === "staff") && typeof v.at === "string") {
      fields[k] = { value: v.value, by: v.by, at: v.at, evidence: typeof v.evidence === "string" ? v.evidence : null, byName: typeof v.byName === "string" ? v.byName : null, messageId: typeof v.messageId === "string" ? v.messageId : null };
    }
  }
  const intents = Array.isArray(r.intents) ? (r.intents.filter((i) => (INTENTS as readonly string[]).includes(i as string)) as Intent[]) : [];
  const fu = r.followUp as Partial<FollowUp> | null | undefined;
  const followUp = fu && typeof fu.at === "string" && (fu.by === "auto" || fu.by === "staff") ? { at: fu.at, by: fu.by, byName: fu.byName ?? null } : null;
  return { fields, intents, followUp };
}

// ---------------------------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------------------------

export interface ExtractContext {
  now: Date;
  /** Package names from the booking app (e.g. "Duo", "Family Plus"). Checked first. */
  packages?: string[];
}

export interface Extracted {
  values: Partial<Record<Exclude<LeadFieldKey, "requests">, { value: string; evidence: string }>>;
  /** Requests found in this message (merged into the field's list). */
  requests: { value: string; evidence: string }[];
  intents: Intent[];
}

/** Shortened quote around a match, for "where did this come from". */
function quote(text: string, index: number, length: number): string {
  const start = Math.max(0, text.lastIndexOf(" ", Math.max(0, index - 24)) + 1);
  let end = text.indexOf(" ", Math.min(text.length, index + length + 24));
  if (end === -1) end = text.length;
  const s = text.slice(start, end).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + s + (end < text.length ? "…" : "");
}

function firstMatch(text: string, res: RegExp[]): RegExpExecArray | null {
  for (const re of res) {
    const m = re.exec(text);
    if (m) return m;
  }
  return null;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

// Generic package words used when the booking app's names don't match. Value is what we show.
const PACKAGE_WORDS: [RegExp, string][] = [
  [/\b(solo|individual|ako lang)\b/i, "Solo"],
  [/\b(duo|couple|couples|mag ?jowa|pair)\b/i, "Duo"],
  [/\b(family|pamilya)\b/i, "Family"],
  [/\b(barkada|group|friends|squad|tropa)\b/i, "Group"],
  [/\b(maternity|preggy|pregnancy)\b/i, "Maternity"],
  [/\b(grad|graduation|toga)\b/i, "Graduation"],
  [/\b(birthday|bday|debut)\b/i, "Birthday"],
  [/\b(newborn|baby|milestone)\b/i, "Baby / milestone"],
];

function findPackage(text: string, packages: string[]): { value: string; evidence: string } | null {
  // Longest names first so "Family Plus" wins over "Family".
  const sorted = [...packages].filter((p) => p.trim().length >= 3).sort((a, b) => b.length - a.length);
  for (const p of sorted) {
    const re = new RegExp(`\\b${p.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const m = re.exec(text);
    if (m) return { value: p.trim(), evidence: quote(text, m.index, m[0].length) };
  }
  for (const [re, label] of PACKAGE_WORDS) {
    const m = re.exec(text);
    if (m) return { value: label, evidence: quote(text, m.index, m[0].length) };
  }
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, enero: 0, feb: 1, february: 1, pebrero: 1, mar: 2, march: 2, marso: 2, apr: 3, april: 3, abril: 3,
  may: 4, mayo: 4, jun: 5, june: 5, hunyo: 5, jul: 6, july: 6, hulyo: 6, aug: 7, august: 7, agosto: 7,
  sep: 8, sept: 8, september: 8, setyembre: 8, oct: 9, october: 9, oktubre: 9, nov: 10, november: 10, nobyembre: 10,
  dec: 11, december: 11, disyembre: 11,
};
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|pebrero|marso|abril|mayo|hunyo|hulyo|agosto|setyembre|oktubre|nobyembre|disyembre)\\.?";
const WEEKDAYS: [RegExp, number][] = [
  [/\b(sunday|sun|linggo)\b/i, 0],
  [/\b(monday|mon|lunes)\b/i, 1],
  [/\b(tuesday|tues?|martes)\b/i, 2],
  [/\b(wednesday|wed|miyerkules|myerkules)\b/i, 3],
  [/\b(thursday|thurs?|huwebes)\b/i, 4],
  [/\b(friday|fri|biyernes|byernes)\b/i, 5],
  [/\b(saturday|sat|sabado)\b/i, 6],
];

/** Calendar day in Manila as y/m/d, so "Dec 20" is read in studio time. */
function manilaParts(d: Date) {
  const z = toZonedTime(d, TZ);
  return { y: z.getFullYear(), m: z.getMonth(), d: z.getDate(), dow: z.getDay() };
}

const fmtDay = (y: number, m: number, d: number) => formatInTimeZone(new Date(Date.UTC(y, m, d, 4)), TZ, "MMM d");

/** Next occurrence of month/day from today (this year, or next year if it has passed). */
function nextYearFor(m: number, d: number, today: { y: number; m: number; d: number }): number {
  return m < today.m || (m === today.m && d < today.d) ? today.y + 1 : today.y;
}

function findDay(text: string, now: Date): { label: string; index: number; length: number } | null {
  const today = manilaParts(now);
  let m = new RegExp(`\\b${MONTH_RE}\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i").exec(text);
  if (m) {
    const month = MONTHS[m[1].toLowerCase().replace(/\.$/, "")] ?? MONTHS[m[1].toLowerCase().slice(0, 3)];
    const day = Number(m[2]);
    if (month !== undefined && day >= 1 && day <= 31) {
      const y = nextYearFor(month, day, today);
      return { label: fmtDay(y, month, day) + (y !== today.y ? `, ${y}` : ""), index: m.index, length: m[0].length };
    }
  }
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\b`, "i").exec(text);
  if (m) {
    const month = MONTHS[m[2].toLowerCase().replace(/\.$/, "")] ?? MONTHS[m[2].toLowerCase().slice(0, 3)];
    const day = Number(m[1]);
    if (month !== undefined && day >= 1 && day <= 31) {
      const y = nextYearFor(month, day, today);
      return { label: fmtDay(y, month, day) + (y !== today.y ? `, ${y}` : ""), index: m.index, length: m[0].length };
    }
  }
  // 12/20 (month/day, the way customers here write it). Skips prices like 2/3 pax by needing a valid month.
  m = /\b(1[0-2]|0?[1-9])\/([12]\d|3[01]|0?[1-9])\b(?!\s*(?:pax|people|tao))/.exec(text);
  if (m) {
    const month = Number(m[1]) - 1;
    const day = Number(m[2]);
    const y = nextYearFor(month, day, today);
    return { label: fmtDay(y, month, day) + (y !== today.y ? `, ${y}` : ""), index: m.index, length: m[0].length };
  }
  m = /\b(tomorrow|bukas)\b/i.exec(text);
  if (m) {
    const t = new Date(now.getTime() + 86_400_000);
    const p = manilaParts(t);
    return { label: `${fmtDay(p.y, p.m, p.d)} (tomorrow)`, index: m.index, length: m[0].length };
  }
  m = /\b(today|ngayon|mamaya|tonight)\b/i.exec(text);
  if (m) return { label: `${fmtDay(today.y, today.m, today.d)} (today)`, index: m.index, length: m[0].length };
  for (const [re, dow] of WEEKDAYS) {
    const w = re.exec(text);
    // "sun"/"sat"/"wed" alone are common words in Taglish chat only as days; still require a hint
    // nearby for the 3-letter forms.
    if (!w) continue;
    if (w[0].length <= 4 && !/\b(this|next|on|sa|ngayong|this coming|coming)\s+$/i.test(text.slice(0, w.index))) continue;
    const add = ((dow - today.dow + 7) % 7) || 7;
    const t = new Date(now.getTime() + add * 86_400_000);
    const p = manilaParts(t);
    return { label: `${fmtDay(p.y, p.m, p.d)} (${titleCase(w[0].toLowerCase())})`, index: w.index, length: w[0].length };
  }
  return null;
}

function findTime(text: string): { label: string; index: number; length: number } | null {
  const m = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)(?![a-z])/i.exec(text);
  if (m) {
    const ap = m[3].toLowerCase().startsWith("a") ? "AM" : "PM";
    return { label: `${Number(m[1])}${m[2] ? `:${m[2]}` : ""} ${ap}`, index: m.index, length: m[0].length };
  }
  const w = /\b(morning|umaga|afternoon|hapon|evening|gabi)\b/i.exec(text);
  if (w) {
    const k = w[1].toLowerCase();
    const label = k === "morning" || k === "umaga" ? "Morning" : k === "afternoon" || k === "hapon" ? "Afternoon" : "Evening";
    return { label, index: w.index, length: w[0].length };
  }
  return null;
}

const WORD_NUM: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  dalawa: 2, tatlo: 3, apat: 4, lima: 5, anim: 6, pito: 7, walo: 8, siyam: 9, sampu: 10,
};
const NUM = "(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|dalawa|tatlo|apat|lima|anim|pito|walo|siyam|sampu)";
const toNum = (s: string) => (/^\d+$/.test(s) ? Number(s) : WORD_NUM[s.toLowerCase()] ?? NaN);

function findPeople(text: string): { value: string; evidence: string } | null {
  const m = firstMatch(text, [
    new RegExp(`\\b${NUM}\\s*(?:na\\s+)?(pax|people|persons?|heads|tao|katao|adults?|kids|of us)\\b`, "i"),
    new RegExp(`\\b(family|group|barkada) of ${NUM}\\b`, "i"),
    new RegExp(`\\b(for|kami(?:ng)?|we are|we're)\\s+${NUM}\\b(?!\\s*(?:am|pm|k\\b|mins?|minutes|hours?|hrs?))`, "i"),
  ]);
  if (m) {
    const raw = m.slice(1).find((g) => g && !Number.isNaN(toNum(g)));
    const n = raw ? toNum(raw) : NaN;
    if (n >= 1 && n <= 60) return { value: String(n), evidence: quote(text, m.index, m[0].length) };
  }
  const pair = /\b(me and my|ako at (?:ang )?(?:aking )?|kasama ko (?:ang )?(?:aking )?)\s*(boyfriend|girlfriend|bf|gf|husband|wife|hubby|partner|fianc[eé]e?|jowa|mom|mother|mama|dad|father|papa|sister|brother|ate|kuya|friend|bestfriend|best friend|bff)\b/i.exec(text)
    ?? /\b(kaming dalawa|kami lang dalawa|the two of us|both of us|couple shoot)\b/i.exec(text);
  if (pair) return { value: "2", evidence: quote(text, pair.index, pair[0].length) };
  return null;
}

function findBudget(text: string): { value: string; evidence: string } | null {
  const m = /\b(budget|max|hanggang|up to|around|mga)\b[^0-9₱]{0,20}(?:php|₱|p)?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*k|\d{3,6})\b/i.exec(text);
  if (!m || !/budget|max|hanggang|up to/i.test(m[1] + text.slice(m.index, m.index + 40))) return null;
  let raw = m[2].replace(/\s+/g, "").toLowerCase();
  const n = raw.endsWith("k") ? Number(raw.slice(0, -1)) * 1000 : Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 300 || n > 500_000) return null;
  raw = `₱${Math.round(n).toLocaleString("en-PH")}`;
  return { value: raw, evidence: quote(text, m.index, m[0].length) };
}

const REQUESTS: [RegExp, string][] = [
  [/\b(dog|dogs|doggo|puppy|aso|asong|cat|cats|pusa|kitten|pet|pets|fur ?baby|furbabies|fur ?babies)\b/i, "Pet"],
  [/\b(props?|christmas|xmas|halloween|valentines?|theme|themed|backdrop|balloons?)\b/i, "Props / theme"],
  [/\b(costume|outfit change|change outfit|palit damit|wardrobe)\b/i, "Outfit change"],
  [/\b(hmua|make ?up|makeup|hair and make ?up)\b/i, "Hair & makeup"],
  [/\b(wheelchair|pwd|senior|elderly|lola|lolo)\b/i, "Accessibility"],
  [/\b(print|prints|frame|framed|photo album)\b/i, "Prints / frame"],
  [/\b(rush|same day|asap|urgent)\b/i, "Rush"],
];

const INTENT_PATTERNS: Record<Exclude<Intent, "pets">, RegExp> = {
  price: /\b(how much|hm|magkano|mag ?kano|price|prices|pricing|presyo|rate|rates|cost|fee|fees|inclusions?|promo|promos)\b/i,
  availability: /\b(available|availability|avail|vacant|bakante|slot|slots|schedule|sched|open (on|ba)|may slot|fully booked)\b/i,
  ready: /\b(book na|i'?ll book|we'?ll book|i want to book|gusto ko mag ?book|pa ?book|how (do|can) i book|paano mag ?book|pano mag ?book|reserve|reservation|down ?payment|downpayment|\bdp\b|gcash|bank transfer|paid na|nag ?bayad|send (the )?link|booking link)\b/i,
};

/** Everything one customer message tells us. */
export function extractLeadFacts(text: string | null | undefined, ctx: ExtractContext): Extracted {
  const out: Extracted = { values: {}, requests: [], intents: [] };
  if (!text || !text.trim()) return out;
  const t = text.slice(0, 2000);

  const pkg = findPackage(t, ctx.packages ?? []);
  if (pkg) out.values.package = pkg;

  const day = findDay(t, ctx.now);
  const time = findTime(t);
  if (day || time) {
    const label = [day?.label, time?.label].filter(Boolean).join(" · ");
    const i = Math.min(day?.index ?? Infinity, time?.index ?? Infinity);
    const end = Math.max(day ? day.index + day.length : 0, time ? time.index + time.length : 0);
    out.values.date = { value: label, evidence: quote(t, i, end - i) };
    // A time alone ("4 PM?") is only a partial date: the merge keeps the known day.
    if (!day) out.values.date.value = `@${time!.label}`;
  }

  const people = findPeople(t);
  if (people) out.values.people = people;

  const budget = findBudget(t);
  if (budget) out.values.budget = budget;

  for (const [re, label] of REQUESTS) {
    const m = re.exec(t);
    if (m) out.requests.push({ value: label, evidence: quote(t, m.index, m[0].length) });
  }

  if (INTENT_PATTERNS.price.test(t)) out.intents.push("price");
  if (INTENT_PATTERNS.availability.test(t) || day) out.intents.push("availability");
  if (out.requests.some((r) => r.value === "Pet")) out.intents.push("pets");
  if (INTENT_PATTERNS.ready.test(t)) out.intents.push("ready");
  return out;
}

// ---------------------------------------------------------------------------------------------
// Merging and staff edits
// ---------------------------------------------------------------------------------------------

/** Adds one message's facts. Staff values are never replaced. Returns the same object when nothing changed. */
export function mergeLeadFacts(current: LeadFields, x: Extracted, at: Date, messageId: string | null = null): LeadFields {
  const iso = at.toISOString();
  let changed = false;
  const fields = { ...current.fields };

  for (const key of ["package", "date", "people", "budget"] as const) {
    const found = x.values[key];
    if (!found) continue;
    const prev = fields[key];
    if (prev?.by === "staff") continue;
    let value = found.value;
    if (key === "date" && value.startsWith("@")) {
      // Time only: attach it to the day we already know ("Dec 20" + "4 PM").
      const time = value.slice(1);
      const knownDay = prev?.value.split(" · ")[0];
      value = knownDay && !/^(\d{1,2}(:\d\d)? (AM|PM)|Morning|Afternoon|Evening)$/.test(knownDay) ? `${knownDay} · ${time}` : time;
    }
    if (prev?.value === value) continue;
    const evidence = key === "date" && prev && found.value.startsWith("@") && prev.evidence ? `${prev.evidence} + ${found.evidence}` : found.evidence;
    fields[key] = { value, by: "auto", evidence: evidence.slice(0, 160), at: iso, messageId };
    changed = true;
  }

  if (x.requests.length && fields.requests?.by !== "staff") {
    const prev = fields.requests?.value ? fields.requests.value.split(", ") : [];
    const add = x.requests.map((r) => r.value).filter((v) => !prev.includes(v));
    if (add.length) {
      const evidence = [fields.requests?.evidence, ...x.requests.filter((r) => add.includes(r.value)).map((r) => r.evidence)].filter(Boolean).join(" + ");
      fields.requests = { value: [...prev, ...add].join(", "), by: "auto", evidence: evidence.slice(0, 160), at: iso, messageId };
      changed = true;
    }
  }

  const intents = Array.from(new Set([...current.intents, ...x.intents])).filter((i): i is Intent => (INTENTS as readonly string[]).includes(i));
  const order = (a: Intent, b: Intent) => INTENTS.indexOf(a) - INTENTS.indexOf(b);
  intents.sort(order);
  if (intents.length !== current.intents.length) changed = true;

  return changed ? { ...current, fields, intents } : current;
}

/** Staff typed a value (an empty value is kept as "none", so auto-fill stays off for the field). */
export function setFieldByStaff(current: LeadFields, key: LeadFieldKey, value: string, byName: string, at: Date): LeadFields {
  return { ...current, fields: { ...current.fields, [key]: { value: value.trim().slice(0, 120), by: "staff", byName, evidence: null, at: at.toISOString() } } };
}

/** Hands a field back to automatic filling (the next matching message fills it again). */
export function releaseField(current: LeadFields, key: LeadFieldKey): LeadFields {
  const fields = { ...current.fields };
  delete fields[key];
  return { ...current, fields };
}

// ---------------------------------------------------------------------------------------------
// Follow-ups
// ---------------------------------------------------------------------------------------------

export const FOLLOW_UP_AFTER_HOURS = 24;

export interface FollowUpInput {
  stage: string;
  lastStaffReplyAt: Date | null;
  lastCustomerMessageAt: Date | null;
  current: FollowUp | null;
}

/**
 * The automatic follow-up for a chat, or null for none. A customer who asked about price or got
 * the booking link but went silent after our reply gets one, 24 hours after that reply. Staff
 * follow-ups are kept as they are (until the chat is booked or lost).
 */
export function autoFollowUp(c: FollowUpInput): FollowUp | null {
  if (c.stage === "booked" || c.stage === "lost") return null;
  if (c.current?.by === "staff") return c.current;
  if (c.stage !== "asked_price" && c.stage !== "link_sent") return null;
  if (!c.lastStaffReplyAt) return null;
  if (c.lastCustomerMessageAt && c.lastCustomerMessageAt > c.lastStaffReplyAt) return null; // customer's turn is ours to answer: SLA covers it
  return { at: new Date(c.lastStaffReplyAt.getTime() + FOLLOW_UP_AFTER_HOURS * 3600_000).toISOString(), by: "auto" };
}

export function sameFollowUp(a: FollowUp | null, b: FollowUp | null): boolean {
  return (a?.at ?? null) === (b?.at ?? null) && (a?.by ?? null) === (b?.by ?? null);
}
