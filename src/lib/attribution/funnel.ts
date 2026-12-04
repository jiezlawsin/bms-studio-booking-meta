/** Pure funnel math for the Ads → bookings report (unit tested in funnel.test.ts). */

export interface FunnelInput {
  /** campaign id → distinct customers who messaged from one of its ads (Meta referral) */
  chats: Map<string, number>;
  qualified: Map<string, number>;
  /** campaign id → attributed bookings and their net paid revenue */
  bookings: Map<string, { count: number; paid: number }>;
  spend: Map<string, number>;
  names: Map<string, string>;
  /** campaign id → ad chats from past customers / with a known new-or-repeat answer */
  repeatChats?: Map<string, number>;
  knownChats?: Map<string, number>;
  /** campaign id → attributed bookings that were the customer's first */
  newBookings?: Map<string, number>;
}

export interface FunnelRow {
  campaignId: string;
  name: string;
  chats: number;
  qualified: number;
  bookings: number;
  paid: number;
  spend: number;
  /** bookings / chats, % */
  bookingRate: number | null;
  costPerBooking: number | null;
  /** paid revenue / spend */
  roas: number | null;
  repeatChats: number;
  knownChats: number;
  /** repeat ÷ known ad chats, % (null with no known chats) */
  repeatShare: number | null;
  newBookings: number;
  costPerNew: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildFunnel(f: FunnelInput): FunnelRow[] {
  const ids = new Set<string>([...Array.from(f.chats.keys()), ...Array.from(f.bookings.keys()), ...Array.from(f.spend.keys())]);
  return Array.from(ids)
    .map((id) => {
      const chats = f.chats.get(id) ?? 0;
      const b = f.bookings.get(id) ?? { count: 0, paid: 0 };
      const spend = r2(f.spend.get(id) ?? 0);
      return {
        campaignId: id,
        name: f.names.get(id) ?? (id === "manual" ? "No ad (manual)" : "Unknown campaign"),
        chats,
        qualified: f.qualified.get(id) ?? 0,
        bookings: b.count,
        paid: r2(b.paid),
        spend,
        bookingRate: chats ? r2((b.count / chats) * 100) : null,
        costPerBooking: b.count && spend ? r2(spend / b.count) : null,
        roas: spend ? r2(b.paid / spend) : null,
        repeatChats: f.repeatChats?.get(id) ?? 0,
        knownChats: f.knownChats?.get(id) ?? 0,
        repeatShare: f.knownChats?.get(id) ? r2(((f.repeatChats?.get(id) ?? 0) / f.knownChats.get(id)!) * 100) : null,
        newBookings: f.newBookings?.get(id) ?? 0,
        costPerNew: f.newBookings?.get(id) && spend ? r2(spend / f.newBookings.get(id)!) : null,
      };
    })
    .filter((r) => r.chats || r.bookings || r.spend)
    .sort((a, b) => b.paid - a.paid || b.spend - a.spend);
}
