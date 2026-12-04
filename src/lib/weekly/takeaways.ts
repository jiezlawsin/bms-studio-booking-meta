/**
 * Plain takeaways for the Weekly page, picked by fixed rules from the week's numbers (no AI).
 * Up to 5, most useful first. Money only when the viewer may see spend. Pure; see takeaways.test.ts.
 */
import { formatDuration } from "@/lib/sla/engine";
import { DAY_NAMES, type WeekStats } from "./week";

export interface Takeaway {
  /** stable id, for tests and React keys */
  id: string;
  tone: "good" | "warn" | "info";
  title: string;
  detail?: string;
  action: string;
  href?: string;
}

export interface TakeawayOptions {
  showSpend: boolean;
  money: (n: number) => string;
  adName: (id: string) => string;
}

/** Ads need this many bookings before they can be called the best. */
const MIN_BEST_BOOKINGS = 2;
const n = (x: number) => Math.round(x).toLocaleString("en-PH");
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const hour = (h: number) => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);

export function takeaways(cur: WeekStats, prev: WeekStats | null, o: TakeawayOptions): Takeaway[] {
  const out: Array<Takeaway & { rank: number }> = [];
  const add = (rank: number, t: Takeaway) => out.push({ ...t, rank });

  // Best ad: most bookings per peso (or most bookings without spend access).
  const booked = cur.adRows.filter((a) => a.bookings >= MIN_BEST_BOOKINGS);
  if (booked.length) {
    const best = o.showSpend
      ? [...booked].filter((a) => a.spend > 0).sort((a, b) => a.spend / a.bookings - b.spend / b.bookings)[0]
      : [...booked].sort((a, b) => b.bookings - a.bookings)[0];
    if (best) {
      add(1, {
        id: "best-ad",
        tone: "good",
        title: o.showSpend
          ? `"${o.adName(best.id)}" booked ${n(best.bookings)} for ${o.money(best.spend)} spend`
          : `"${o.adName(best.id)}" booked ${n(best.bookings)} from ${n(best.leads)} leads`,
        detail: o.showSpend ? `${o.money(best.spend / best.bookings)} per booking, best this week.` : "Most bookings from one ad this week.",
        action: cur.adRows.length > 1 ? "Move budget here from the weakest ad" : "Keep it running",
        href: "/marketing?range=7d",
      });
    }
  }

  // Ad that spent the most (at least 10% of spend, or 15+ leads) with no booking.
  const waste = cur.adRows
    .filter((a) => a.bookings === 0 && (a.spend >= cur.ads.spend * 0.1 || a.leads >= 15) && a.leads > 0)
    .sort((a, b) => b.spend - a.spend || b.leads - a.leads)[0];
  if (waste) {
    add(1, {
      id: "no-booking-ad",
      tone: "warn",
      title: o.showSpend
        ? `"${o.adName(waste.id)}" spent ${o.money(waste.spend)}, ${n(waste.leads)} leads, 0 bookings`
        : `"${o.adName(waste.id)}" brought ${n(waste.leads)} leads, 0 bookings`,
      action: "Pause it or change the offer",
      href: "/marketing?range=7d",
    });
  }

  // Cost per lead jumped 30%+ on last week (same ad, real spend both weeks).
  if (o.showSpend && prev) {
    const jump = cur.adRows
      .map((a) => {
        const p = prev.adRows.find((x) => x.id === a.id);
        if (!p || a.leads < 5 || p.leads < 5 || a.spend <= 0 || p.spend <= 0) return null;
        const now = a.spend / a.leads;
        const before = p.spend / p.leads;
        return now >= before * 1.3 ? { a, now, before } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x && x.a.id !== waste?.id)
      .sort((x, y) => y.a.spend - x.a.spend)[0];
    if (jump) {
      add(3, {
        id: "cpl-jump",
        tone: "warn",
        title: `"${o.adName(jump.a.id)}" leads cost ${o.money(jump.now)} (was ${o.money(jump.before)})`,
        action: "Refresh the creative or audience",
        href: "/marketing?range=7d",
      });
    }
  }

  // Facebook vs Instagram: cost per lead 20%+ apart, or booking rate clearly apart.
  const pf = cur.platform;
  if (pf && pf.facebook.leads >= 10 && pf.instagram.leads >= 10) {
    const fb = { cpl: pf.facebook.spend / pf.facebook.leads, rate: pf.facebook.booked / pf.facebook.leads };
    const ig = { cpl: pf.instagram.spend / pf.instagram.leads, rate: pf.instagram.booked / pf.instagram.leads };
    const cheap = fb.cpl <= ig.cpl ? "facebook" : "instagram";
    const [c, d] = cheap === "facebook" ? [fb, ig] : [ig, fb];
    const name = { facebook: "Facebook", instagram: "Instagram" };
    const other = cheap === "facebook" ? "instagram" : "facebook";
    const sameRate = Math.abs(c.rate - d.rate) <= Math.max(c.rate, d.rate) * 0.25;
    if (o.showSpend && c.cpl > 0 && d.cpl >= c.cpl * 1.2) {
      add(2, {
        id: "platform",
        tone: "info",
        title: `${name[cheap]} leads cost ${o.money(c.cpl)} vs ${o.money(d.cpl)} on ${name[other]}`,
        detail: c.rate >= d.rate || sameRate ? `and booked ≈ ${c.rate >= d.rate * 1.25 ? "better" : "the same rate"}.` : `but booked less (≈${pct(c.rate, 1)}% vs ${pct(d.rate, 1)}%).`,
        action: c.rate >= d.rate || sameRate ? `Try more ${name[cheap]} placement` : "Compare cost per booking before moving budget",
        href: "/marketing?range=7d",
      });
    } else if (!sameRate && Math.max(fb.rate, ig.rate) > 0) {
      const better = fb.rate > ig.rate ? "facebook" : "instagram";
      add(4, {
        id: "platform",
        tone: "info",
        title: `${name[better]} leads booked ≈${pct(Math.max(fb.rate, ig.rate), 1)}% vs ≈${pct(Math.min(fb.rate, ig.rate), 1)}%`,
        action: `Lean on ${name[better]}`,
        href: "/marketing?range=7d",
      });
    }
  }

  // Reply times: first reply slower (+50% and +2 min) or faster than last week.
  const fr = cur.reply.firstMedian;
  const pfr = prev?.reply.firstMedian ?? null;
  const slot = cur.slowSlot ? `${DAY_NAMES[cur.slowSlot.day]} ${hour(cur.slowSlot.startHour)} to ${hour((cur.slowSlot.startHour + 4) % 24)}` : null;
  if (fr !== null && pfr !== null && fr >= pfr * 1.5 && fr - pfr >= 120) {
    add(1, {
      id: "reply-slower",
      tone: "warn",
      title: `First replies slowed to ${formatDuration(fr)} (was ${formatDuration(pfr)}).`,
      detail: slot ? `${slot} had ${n(cur.slowSlot!.chats)} replies and the slowest times.` : undefined,
      action: slot ? `Add cover ${DAY_NAMES[cur.slowSlot!.day]} ${cur.slowSlot!.startHour >= 12 ? "afternoon" : "morning"}` : "Check who covers the inbox",
      href: "/sla",
    });
  } else if (slot) {
    add(4, {
      id: "slow-slot",
      tone: "warn",
      title: `${slot} was the slowest: ${formatDuration(cur.slowSlot!.median)} median reply.`,
      action: "Add cover then",
      href: "/sla",
    });
  } else if (fr !== null && pfr !== null && fr <= pfr * 0.7 && pfr - fr >= 60) {
    add(5, { id: "reply-faster", tone: "good", title: `First replies got faster: ${formatDuration(fr)} (was ${formatDuration(pfr)}).`, action: "Keep the same cover" });
  }
  if (cur.reply.onTimePct !== null && cur.reply.onTimePct < 80 && cur.reply.replies >= 20) {
    add(3, { id: "on-time", tone: "warn", title: `Only ${cur.reply.onTimePct}% of replies were on time.`, detail: `${n(cur.reply.pastTarget)} went past the target.`, action: "Check reply times by staff", href: "/sla" });
  }

  // Booked chats with no booking linked: counted, but no revenue.
  if (cur.booked.notLinked > 0) {
    add(2, {
      id: "not-linked",
      tone: "info",
      title: `${n(cur.booked.notLinked)} booked chat${cur.booked.notLinked === 1 ? " has" : "s have"} no booking linked`,
      detail: o.showSpend ? `so ${o.money(0)} revenue is counted for ${cur.booked.notLinked === 1 ? "it" : "them"}.` : undefined,
      action: "Link on Booking matches",
      href: "/matches",
    });
  }

  // Bookings up or down 20%+ (and 3+) on last week.
  if (prev) {
    const b = cur.booked.linked + cur.booked.notLinked;
    const pb = prev.booked.linked + prev.booked.notLinked;
    if (Math.abs(b - pb) >= 3 && pb > 0 && Math.abs(b - pb) / pb >= 0.2) {
      const up = b > pb;
      add(up ? 4 : 2, {
        id: "booked-change",
        tone: up ? "good" : "warn",
        title: `${n(b)} booked, ${up ? "up" : "down"} from ${n(pb)} last week.`,
        detail: cur.chats && prev.chats ? `Chats ${cur.chats >= prev.chats ? "up" : "down"} ${Math.abs(pct(cur.chats - prev.chats, prev.chats))}%.` : undefined,
        action: up ? "See which ads drove it" : cur.chats < prev.chats ? "Fewer chats: check ad delivery" : "Same chats, fewer bookings: check follow-ups",
        href: up ? "/marketing?range=7d" : "/leads",
      });
    }
  }

  // Repeat customers book far more often than new ones.
  const c = cur.customers;
  if (c.repeatChats >= 5 && c.newChats >= 20) {
    const r = c.repeatBooked / c.repeatChats;
    const nw = c.newBooked / c.newChats;
    if (r >= nw * 2 && r > 0) {
      add(5, {
        id: "repeat",
        tone: "info",
        title: `Repeat customers booked ${pct(c.repeatBooked, c.repeatChats)}% vs ${pct(c.newBooked, c.newChats)}% of new.`,
        action: "Worth a past-customer promo",
      });
    }
  }

  return out
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 5)
    .map(({ rank: _rank, ...t }) => t);
}
