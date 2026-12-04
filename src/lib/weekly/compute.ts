/**
 * Builds one week's numbers from rows the server reads (src/lib/weekly/server.ts). Pure; unit
 * tested in compute.test.ts.
 */
import { median } from "@/lib/sla/engine";
import { platformGroup } from "@/lib/meta/ads-map";
import { adShares, splitByAd } from "@/lib/meta/platform-split";
import { dayIndex, emptyWeek, manilaHour, type AdWeek, type WeekStats } from "./week";

export interface ObligationRow {
  conversationId: string;
  kind: "first" | "subsequent";
  openedAt: Date;
  closedAt: Date | null;
  closeReason: string | null;
  responder: string | null;
  respondingUserId: string | null;
  businessSeconds: number | null;
  breached: boolean | null;
}

export interface WeekInput {
  week: string;
  from: Date;
  obligations: ObligationRow[];
  /** customer type and whether the chat is booked now, for chats with a new inquiry this week */
  chatInfo: Map<string, { customerType: string | null; booked: boolean }>;
  adChats: number;
  /** counted bookings made this week that are tied to a chat */
  linked: Array<{ at: Date; paid: number; kind: "new" | "repeat"; adId: string | null }>;
  /** chats marked booked this week with no booking tied */
  notLinked: Array<{ at: Date; customerType: string | null }>;
  bookingsNoChat: number;
  adDaily: Array<{ adId: string; spend: number; leads: number }>;
  platformDaily: Array<{ adId: string; platform: string; spend: number; leads: number }>;
}

const pctOnTime = (rows: ObligationRow[]) => (rows.length ? Math.round((rows.filter((r) => !r.breached).length / rows.length) * 100) : null);
const secs = (rows: ObligationRow[]) => rows.map((r) => r.businessSeconds ?? 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Blocks with at least this many replies (and 1.5% of the week's; an average block has 2.4%) can be the slow slot. */
const SLOT_MIN = 5;

export function buildWeek(i: WeekInput): WeekStats {
  const s = emptyWeek(i.week);
  const replies = i.obligations.filter((o) => o.closedAt && o.closeReason === "reply");
  const firsts = i.obligations.filter((o) => o.kind === "first");
  const firstReplies = replies.filter((o) => o.kind === "first");

  // Inquiries: one per chat per day (a chat resolved and reopened the same day counts once).
  const chatDays = new Set<string>();
  const chatIds = new Set<string>();
  for (const o of firsts) {
    const d = dayIndex(o.openedAt, i.from);
    chatIds.add(o.conversationId);
    if (!chatDays.has(`${o.conversationId}:${d}`)) {
      chatDays.add(`${o.conversationId}:${d}`);
      s.days[d].chats++;
    }
  }
  s.chats = chatIds.size;
  s.adChats = i.adChats;
  for (let d = 0; d < 7; d++) s.days[d].firstReplySeconds = median(secs(firstReplies.filter((o) => dayIndex(o.openedAt, i.from) === d)));

  const closed = i.obligations.filter((o) => o.closedAt);
  s.reply = {
    replies: replies.length,
    firstMedian: median(secs(firstReplies)),
    allMedian: median(secs(replies)),
    onTimePct: pctOnTime(replies),
    pastTarget: closed.filter((o) => o.breached).length,
  };

  const byStaff = new Map<string, ObligationRow[]>();
  for (const r of replies) {
    const key = r.responder === "business_suite" ? "business_suite" : r.respondingUserId ?? "unknown";
    byStaff.set(key, [...(byStaff.get(key) ?? []), r]);
  }
  s.staff = Array.from(byStaff.entries())
    .map(([key, rs]) => ({ key, replies: rs.length, median: median(secs(rs)), onTimePct: pctOnTime(rs) }))
    .sort((a, b) => b.replies - a.replies);

  // Slowest 4-hour block (Manila) with enough replies, when its median is at least 2x the week's.
  if (s.reply.allMedian !== null && replies.length) {
    const blocks = new Map<string, ObligationRow[]>();
    for (const r of replies) {
      const k = `${dayIndex(r.openedAt, i.from)}:${Math.floor(manilaHour(r.openedAt) / 4) * 4}`;
      blocks.set(k, [...(blocks.get(k) ?? []), r]);
    }
    const min = Math.max(SLOT_MIN, Math.ceil(replies.length * 0.015));
    let best: WeekStats["slowSlot"] = null;
    blocks.forEach((rs, k) => {
      if (rs.length < min) return;
      const m = median(secs(rs))!;
      if (!best || m > best.median) {
        const [day, startHour] = k.split(":").map(Number);
        best = { day, startHour, chats: rs.length, median: m };
      }
    });
    const b = best as WeekStats["slowSlot"];
    s.slowSlot = b && b.median >= 2 * s.reply.allMedian && b.median >= 120 ? b : null;
  }

  // Bookings: linked (real bookings, with money) + booked, not linked (no money).
  for (const b of i.linked) s.days[dayIndex(b.at, i.from)].booked++;
  for (const b of i.notLinked) s.days[dayIndex(b.at, i.from)].booked++;
  const linkedRepeat = i.linked.filter((b) => b.kind === "repeat").length;
  const notLinkedRepeat = i.notLinked.filter((b) => b.customerType === "repeat").length;
  s.booked = {
    linked: i.linked.length,
    notLinked: i.notLinked.length,
    paid: round2(i.linked.reduce((n, b) => n + b.paid, 0)),
    repeat: linkedRepeat + notLinkedRepeat,
    new: i.linked.length + i.notLinked.length - linkedRepeat - notLinkedRepeat,
    bookingsNoChat: i.bookingsNoChat,
  };

  i.chatInfo.forEach((c, id) => {
    if (!chatIds.has(id)) return;
    if (c.customerType === "repeat") {
      s.customers.repeatChats++;
      if (c.booked) s.customers.repeatBooked++;
    } else {
      s.customers.newChats++;
      if (c.booked) s.customers.newBooked++;
    }
  });

  // Ads: Meta's spend and leads, our linked bookings by last-touch ad.
  const adBookings = i.linked.filter((b) => b.adId);
  s.ads = {
    spend: round2(i.adDaily.reduce((n, r) => n + r.spend, 0)),
    leads: i.adDaily.reduce((n, r) => n + r.leads, 0),
    bookings: adBookings.length,
    paid: round2(adBookings.reduce((n, b) => n + b.paid, 0)),
  };

  const shares = adShares(i.platformDaily.map((r) => ({ adId: r.adId, platform: r.platform, spend: r.spend, messagingStarted: r.leads })));
  if (i.platformDaily.length) {
    const g = (p: "facebook" | "instagram") => {
      const rows = i.platformDaily.filter((r) => platformGroup(r.platform) === p);
      return {
        spend: round2(rows.reduce((n, r) => n + r.spend, 0)),
        leads: rows.reduce((n, r) => n + r.leads, 0),
        booked: round2(splitByAd(adBookings, shares, () => 1)[p]),
        paid: round2(splitByAd(adBookings, shares, (b) => b.paid)[p]),
      };
    };
    s.platform = { facebook: g("facebook"), instagram: g("instagram") };
  }

  const ads = new Map<string, AdWeek>();
  const ad = (id: string) => {
    if (!ads.has(id)) {
      const sh = shares.get(id);
      const fbIg = sh ? sh.facebook + sh.instagram : 0;
      ads.set(id, { id, spend: 0, leads: 0, bookings: 0, paid: 0, fbShare: sh && fbIg > 0 ? round2(sh.facebook / fbIg) : null });
    }
    return ads.get(id)!;
  };
  for (const r of i.adDaily) {
    const a = ad(r.adId);
    a.spend += r.spend;
    a.leads += r.leads;
  }
  for (const b of adBookings) {
    const a = ad(b.adId!);
    a.bookings++;
    a.paid += b.paid;
  }
  s.adRows = Array.from(ads.values())
    .map((a) => ({ ...a, spend: round2(a.spend), paid: round2(a.paid) }))
    .filter((a) => a.spend > 0 || a.bookings > 0)
    .sort((a, b) => b.spend - a.spend);
  return s;
}
