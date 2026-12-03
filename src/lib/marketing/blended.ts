/**
 * Blended "ads vs bookings" math: Meta's monthly ad spend next to the booking app's real bookings and
 * paid revenue. No per-ad attribution is needed, so it works for history before the inbox existed.
 * Pure and unit tested (blended.test.ts). Bookings and payments are the financial source of truth.
 */

export interface SpendMonth {
  month: string; // YYYY-MM
  spend: number;
  messagingStarted: number;
}
export interface BookingMonth {
  month: string;
  bookings: number;
  newCustomers: number;
  bookedValue: number;
  cancelled: number;
}
export interface PaidMonth {
  month: string;
  paid: number;
}

export interface BlendedMonth {
  month: string;
  spend: number;
  chats: number;
  bookings: number;
  newCustomers: number;
  repeatBookings: number;
  bookedValue: number;
  paid: number;
  cancelled: number;
  /** paid revenue per ₱1 of ad spend (blended ROAS / MER) */
  revenuePerPeso: number | null;
  costPerNewCustomer: number | null;
  costPerBooking: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const div = (n: number, d: number) => (d > 0 ? r2(n / d) : null);

/** Every YYYY-MM from `from` to `to` inclusive. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** Joins the three sources by month; months with no data become zeros so gaps show. */
export function blendMonths(months: string[], spend: SpendMonth[], bookings: BookingMonth[], paid: PaidMonth[]): BlendedMonth[] {
  const s = new Map(spend.map((x) => [x.month, x]));
  const b = new Map(bookings.map((x) => [x.month, x]));
  const p = new Map(paid.map((x) => [x.month, x]));
  return months.map((month) => {
    const sp = r2(s.get(month)?.spend ?? 0);
    const bk = b.get(month);
    const bookingsN = bk?.bookings ?? 0;
    const newN = bk?.newCustomers ?? 0;
    const paidN = r2(p.get(month)?.paid ?? 0);
    return {
      month,
      spend: sp,
      chats: s.get(month)?.messagingStarted ?? 0,
      bookings: bookingsN,
      newCustomers: newN,
      repeatBookings: bookingsN - newN,
      bookedValue: r2(bk?.bookedValue ?? 0),
      paid: paidN,
      cancelled: bk?.cancelled ?? 0,
      revenuePerPeso: div(paidN, sp),
      // A month with no spend has no ad cost per customer (not ₱0): those bookings were organic.
      costPerNewCustomer: sp > 0 ? div(sp, newN) : null,
      costPerBooking: sp > 0 ? div(sp, bookingsN) : null,
    };
  });
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100 : null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export interface Insight {
  tone: "good" | "warn" | "info";
  text: string;
}

export interface BlendedSummary {
  totals: Omit<BlendedMonth, "month">;
  months: number;
  monthsWithSpend: number;
  /** booked value ÷ bookings */
  avgBookingValue: number | null;
  /** new customers ÷ all bookings, % */
  newCustomerShare: number | null;
  /** Spend vs new customers across months (−1..1), null under 6 months of spend. */
  correlation: number | null;
  /** High-spend vs low-spend months (split at the median spend of months with spend). */
  spendSplit: {
    highSpend: number;
    lowSpend: number;
    highNew: number;
    lowNew: number;
    /** extra spend ÷ extra new customers between the two halves; null when the split shows no gain */
    costPerExtraCustomer: number | null;
  } | null;
  /** Suggested targets from the account's own best months (median of the best third). */
  targets: { costPerNewCustomer: number | null; revenuePerPeso: number | null };
  insights: Insight[];
}

/**
 * Summary and plain-language insights. `money` formats pesos for the insight text. The current,
 * unfinished month is excluded from targets and comparisons (pass it as `partialMonth`).
 */
export function summarize(rows: BlendedMonth[], money: (n: number) => string, partialMonth?: string): BlendedSummary {
  const sum = (k: keyof Omit<BlendedMonth, "month" | "revenuePerPeso" | "costPerNewCustomer" | "costPerBooking">) =>
    r2(rows.reduce((a, r) => a + (r[k] as number), 0));
  const t = {
    spend: sum("spend"),
    chats: sum("chats"),
    bookings: sum("bookings"),
    newCustomers: sum("newCustomers"),
    repeatBookings: sum("repeatBookings"),
    bookedValue: sum("bookedValue"),
    paid: sum("paid"),
    cancelled: sum("cancelled"),
  };
  const totals = { ...t, revenuePerPeso: div(t.paid, t.spend), costPerNewCustomer: div(t.spend, t.newCustomers), costPerBooking: div(t.spend, t.bookings) };

  const full = rows.filter((r) => r.month !== partialMonth);
  const spent = full.filter((r) => r.spend > 0);
  const correlation = spent.length >= 6 ? pearson(spent.map((r) => r.spend), spent.map((r) => r.newCustomers)) : null;

  let spendSplit: BlendedSummary["spendSplit"] = null;
  if (spent.length >= 4) {
    const med = median(spent.map((r) => r.spend))!;
    const high = spent.filter((r) => r.spend > med);
    const low = spent.filter((r) => r.spend <= med);
    if (high.length && low.length) {
      const avg = (rs: BlendedMonth[], k: "spend" | "newCustomers") => rs.reduce((a, r) => a + r[k], 0) / rs.length;
      const [hs, ls, hn, ln] = [avg(high, "spend"), avg(low, "spend"), avg(high, "newCustomers"), avg(low, "newCustomers")];
      spendSplit = {
        highSpend: r2(hs),
        lowSpend: r2(ls),
        highNew: Math.round(hn * 10) / 10,
        lowNew: Math.round(ln * 10) / 10,
        costPerExtraCustomer: hn > ln ? r2((hs - ls) / (hn - ln)) : null,
      };
    }
  }

  // Targets: the median of the best third of full months (at least 3 months with spend and customers).
  const withCpn = spent.filter((r) => r.costPerNewCustomer !== null).map((r) => r.costPerNewCustomer!);
  const withRpp = spent.filter((r) => r.revenuePerPeso !== null && r.paid > 0).map((r) => r.revenuePerPeso!);
  const bestThird = (xs: number[], lowIsGood: boolean) => {
    if (xs.length < 3) return null;
    const s = [...xs].sort((a, b) => (lowIsGood ? a - b : b - a)).slice(0, Math.max(1, Math.ceil(xs.length / 3)));
    return r2(median(s)!);
  };
  const targets = { costPerNewCustomer: bestThird(withCpn, true), revenuePerPeso: bestThird(withRpp, false) };

  const avgBookingValue = div(t.bookedValue, t.bookings);
  const insights: Insight[] = [];
  if (t.spend > 0 && totals.revenuePerPeso !== null) {
    insights.push({
      tone: totals.revenuePerPeso >= 3 ? "good" : totals.revenuePerPeso >= 1 ? "info" : "warn",
      text: `Every ₱1 spent on ads came with ₱${totals.revenuePerPeso.toFixed(2)} of paid revenue in this period (all bookings, not only ad ones).`,
    });
  }
  if (totals.costPerNewCustomer !== null && totals.spend > 0 && avgBookingValue !== null) {
    const share = Math.round((totals.costPerNewCustomer / avgBookingValue) * 100);
    insights.push({
      tone: share <= 30 ? "good" : share <= 60 ? "info" : "warn",
      text: `Ad spend per new customer is ${money(totals.costPerNewCustomer)}, about ${share}% of an average booking (${money(avgBookingValue)}).`,
    });
  }
  if (correlation !== null) {
    const pattern =
      correlation >= 0.6 ? "strongly rise and fall with" : correlation >= 0.3 ? "somewhat follow" : correlation > -0.1 ? "barely follow" : "do not follow";
    insights.push({
      tone: correlation >= 0.3 ? "good" : "warn",
      text: `New customers ${pattern} ad spend month to month (correlation ${correlation.toFixed(2)} over ${spent.length} months). This shows a pattern, not proof; per-ad tracking in the inbox gives the proof.`,
    });
  }
  if (spendSplit) {
    insights.push(
      spendSplit.costPerExtraCustomer !== null
        ? {
            tone: "info",
            text: `Higher-spend months (avg ${money(spendSplit.highSpend)}) brought ${spendSplit.highNew} new customers vs ${spendSplit.lowNew} in lower-spend months (avg ${money(spendSplit.lowSpend)}): roughly ${money(spendSplit.costPerExtraCustomer)} per extra customer.`,
          }
        : { tone: "warn", text: `Higher-spend months did not bring more new customers than lower-spend months. Extra budget may be going to the wrong ads or audiences.` },
    );
  }
  if (t.bookings > 0) {
    const repeatShare = Math.round((t.repeatBookings / t.bookings) * 100);
    insights.push({ tone: "info", text: `${repeatShare}% of bookings were repeat customers. Ads mainly need to win the other ${100 - repeatShare}%.` });
  }

  return {
    totals,
    months: rows.length,
    monthsWithSpend: rows.filter((r) => r.spend > 0).length,
    avgBookingValue,
    newCustomerShare: t.bookings > 0 ? Math.round((t.newCustomers / t.bookings) * 100) : null,
    correlation,
    spendSplit,
    targets,
    insights,
  };
}
