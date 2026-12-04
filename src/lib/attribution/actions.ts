import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { bookingBriefs, bookingForContact } from "@/lib/booking-read";
import { visibilityWhere } from "@/lib/inbox/queries";
import { actorName } from "@/lib/inbox/send";
import { extractContactDetails, planAttribution } from "./rules";
import { SIGNAL_LABEL, type Signal } from "./matcher";
import { applyLeadTrigger, leadAfterUntie } from "@/lib/leads/server";
import { refreshCustomerTypes } from "@/lib/customers/server";

type Result = { ok: true } | { ok: false; status: number; error: string };

/**
 * Staff tie a booking to this chat. Guards: the chat is visible to them, and the booking matches
 * the email/phone staff linked to this customer (so nothing links by guesswork). With an ad
 * referral before the booking it is recorded as "from an ad"; otherwise a reason is required.
 * Re-attributing a booking replaces its row; every change is audited on the conversation.
 */
export async function attributeBooking(session: Session, conversationId: string, bookingId: string, reason: string | null): Promise<Result> {
  const conversation = await prisma.conversation.findFirst({ where: { AND: [{ id: conversationId }, visibilityWhere(session)] }, include: { contact: true } });
  if (!conversation) return { ok: false, status: 404, error: "Conversation not found" };
  const booking = await bookingForContact(bookingId, conversation.contact.customerEmail, conversation.contact.customerPhone);
  if (!booking) return { ok: false, status: 400, error: "That booking doesn't match this customer's linked email or phone" };
  const referrals = await prisma.metaReferral.findMany({ where: { contactId: conversation.contactId }, select: { adId: true, receivedAt: true } });
  const plan = planAttribution(referrals, booking.createdAt);
  if (plan.method === "manual" && !reason?.trim()) return { ok: false, status: 400, error: "This chat has no ad before the booking. Add a reason to attribute it manually." };

  const data = { conversationId, ...plan, reason: reason?.trim() || null, byUserId: session.user.id, byUserName: actorName(session) };
  const movedFrom = await prisma.$transaction(async (tx) => {
    const before = await tx.bookingAttribution.findUnique({ where: { bookingId } });
    await tx.bookingAttribution.upsert({ where: { bookingId }, create: { bookingId, ...data }, update: data });
    await tx.bookingAttributionDismissal.deleteMany({ where: { bookingId, conversationId } });
    await tx.conversationEvent.create({
      data: {
        conversationId,
        type: "attributed",
        actorUserId: session.user.id,
        actorName: actorName(session),
        before: before ? { conversationId: before.conversationId, method: before.method } : undefined,
        after: { bookingRef: booking.referenceCode, method: plan.method, adId: plan.lastTouchAdId },
      },
    });
    return before && before.conversationId !== conversationId ? before.conversationId : null;
  });
  await applyLeadTrigger(conversationId, { kind: "booking_tied" });
  if (movedFrom) await leadAfterUntie(movedFrom);
  await refreshCustomerTypes(movedFrom ? [conversationId, movedFrom] : [conversationId]);
  return { ok: true };
}

export async function removeAttribution(session: Session, conversationId: string, bookingId: string): Promise<Result> {
  const conversation = await prisma.conversation.findFirst({ where: { AND: [{ id: conversationId }, visibilityWhere(session)] } });
  if (!conversation) return { ok: false, status: 404, error: "Conversation not found" };
  const row = await prisma.bookingAttribution.findFirst({ where: { bookingId, conversationId } });
  if (!row) return { ok: false, status: 404, error: "Not attributed to this chat" };
  await prisma.$transaction([
    prisma.bookingAttribution.delete({ where: { id: row.id } }),
    // Automatic linking (booking link, match finder) must not put it back.
    prisma.bookingAttributionDismissal.upsert({
      where: { bookingId_conversationId: { bookingId, conversationId } },
      create: { bookingId, conversationId, byUserId: session.user.id },
      update: {},
    }),
    prisma.conversationEvent.create({
      data: { conversationId, type: "unattributed", actorUserId: session.user.id, actorName: actorName(session), before: { method: row.method, adId: row.lastTouchAdId } },
    }),
  ]);
  await leadAfterUntie(conversationId);
  await refreshCustomerTypes([conversationId]);
  return { ok: true };
}

/** Ads this customer came from (newest first) with names from the ads sync, plus chat-typed contact suggestions. */
export async function attributionContext(contactId: string, conversationId: string, linked: { email: string | null; phone: string | null }) {
  const [referrals, attributions, texts] = await Promise.all([
    prisma.metaReferral.findMany({ where: { contactId }, orderBy: { receivedAt: "desc" }, take: 10, select: { id: true, source: true, ref: true, adId: true, adTitle: true, receivedAt: true } }),
    prisma.bookingAttribution.findMany({ where: { conversationId }, select: { bookingId: true, method: true, confidence: true, lastTouchAdId: true, reason: true, byUserName: true, createdAt: true } }),
    prisma.message.findMany({ where: { conversationId, sender: "customer" }, orderBy: { sentAt: "desc" }, take: 200, select: { text: true } }),
  ]);
  const adIds = Array.from(new Set(referrals.map((r) => r.adId).filter((x): x is string => !!x)));
  const ads = adIds.length ? await prisma.metaAd.findMany({ where: { id: { in: adIds } }, select: { id: true, name: true, campaignId: true } }) : [];
  const campaigns = ads.length ? await prisma.metaCampaign.findMany({ where: { id: { in: ads.map((a) => a.campaignId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }) : [];
  const adName = new Map(ads.map((a) => [a.id, a]));
  const campName = new Map(campaigns.map((c) => [c.id, c.name]));
  const found = extractContactDetails(texts.map((t) => t.text));
  const linkedDigits = (linked.phone ?? "").replace(/\D/g, "").slice(-10);
  return {
    referrals: referrals.map((r) => {
      const ad = r.adId ? adName.get(r.adId) : undefined;
      return { ...r, adName: ad?.name ?? r.adTitle ?? null, campaignName: ad?.campaignId ? campName.get(ad.campaignId) ?? null : null };
    }),
    attributions,
    suggestions: {
      emails: found.emails.filter((e) => e !== (linked.email ?? "").toLowerCase()),
      phones: found.phones.filter((p) => p.slice(-10) !== linkedDigits),
    },
  };
}

/** Staff confirm a match-finder suggestion: becomes an attribution (ads from the chat's referrals). */
export async function confirmSuggestion(session: Session, suggestionId: string): Promise<Result> {
  const s = await prisma.bookingMatchSuggestion.findUnique({ where: { id: suggestionId } });
  if (!s) return { ok: false, status: 404, error: "Suggestion not found (already handled?)" };
  const conversation = await prisma.conversation.findFirst({ where: { AND: [{ id: s.conversationId }, visibilityWhere(session)] } });
  if (!conversation) return { ok: false, status: 404, error: "Conversation not found" };
  const [booking] = await bookingBriefs([s.bookingId]);
  if (!booking) return { ok: false, status: 404, error: "Booking not found" };
  const referrals = await prisma.metaReferral.findMany({ where: { contactId: conversation.contactId }, select: { adId: true, receivedAt: true } });
  const plan = planAttribution(referrals, booking.createdAt);
  const reason = `Match finder (confirmed): ${s.signals.map((k) => SIGNAL_LABEL[k as Signal] ?? k).join("; ")}`;
  const data = { conversationId: s.conversationId, ...plan, reason, byUserId: session.user.id, byUserName: actorName(session) };
  await prisma.$transaction(async (tx) => {
    await tx.bookingAttribution.upsert({ where: { bookingId: s.bookingId }, create: { bookingId: s.bookingId, ...data }, update: data });
    await tx.bookingMatchSuggestion.deleteMany({ where: { bookingId: s.bookingId } });
    await tx.bookingAttributionDismissal.deleteMany({ where: { bookingId: s.bookingId, conversationId: s.conversationId } });
    await tx.conversationEvent.create({
      data: { conversationId: s.conversationId, type: "attributed", actorUserId: session.user.id, actorName: actorName(session), after: { bookingRef: booking.referenceCode, method: plan.method, adId: plan.lastTouchAdId, via: "match_finder" } },
    });
  });
  await applyLeadTrigger(s.conversationId, { kind: "booking_tied" });
  return { ok: true };
}

/** "Not this chat": the pair is never suggested or auto-tied again. */
export async function rejectSuggestion(session: Session, suggestionId: string): Promise<Result> {
  const s = await prisma.bookingMatchSuggestion.findUnique({ where: { id: suggestionId } });
  if (!s) return { ok: false, status: 404, error: "Suggestion not found (already handled?)" };
  await prisma.$transaction([
    prisma.bookingMatchSuggestion.delete({ where: { id: s.id } }),
    prisma.bookingAttributionDismissal.upsert({
      where: { bookingId_conversationId: { bookingId: s.bookingId, conversationId: s.conversationId } },
      create: { bookingId: s.bookingId, conversationId: s.conversationId, byUserId: session.user.id },
      update: {},
    }),
  ]);
  return { ok: true };
}
