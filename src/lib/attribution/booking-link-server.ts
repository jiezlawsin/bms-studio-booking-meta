import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { unattributedChatRefBookings } from "@/lib/booking-read";
import { errorText, logWarn } from "@/lib/logger";
import { AUTO_TIE_LOOKBACK_DAYS, bookingLinkUrl, generateBookingRef, normalizeRef } from "./booking-link";
import { planAttribution } from "./rules";
import { applyLeadTrigger } from "@/lib/leads/server";
import { customerTypeDue } from "@/lib/customers/server";

export const SYSTEM_USER_ID = "system";

/** This chat's booking link, making its code the first time. Retries on the (rare) unique clash. */
export async function ensureBookingLink(conversationId: string): Promise<{ code: string; url: string } | null> {
  const site = process.env.NEXT_PUBLIC_BOOKING_APP_URL;
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { bookingRef: true } });
    if (!current) return null;
    if (current.bookingRef) return { code: current.bookingRef, url: bookingLinkUrl(site, current.bookingRef) };
    const code = generateBookingRef((n) => randomBytes(n));
    try {
      // Only set when still empty, so two staff clicking at once end up with the same code.
      await prisma.conversation.updateMany({ where: { id: conversationId, bookingRef: null }, data: { bookingRef: code } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  return null;
}

/**
 * Cron (meta-retry, every 10 min): ties recent bookings that carry a chat's booking-link code to
 * that chat. Verified (the customer used the link). Ad ids come from the chat's referrals before
 * the booking, same as a staff tie. Fills the contact's email/phone from the booking when empty.
 * Pairs staff removed (dismissals) are skipped. One indexed query when there's nothing to do.
 */
export async function autoTieLinkedBookings(now = new Date()): Promise<{ tied: number }> {
  let bookings;
  try {
    bookings = await unattributedChatRefBookings(new Date(now.getTime() - AUTO_TIE_LOOKBACK_DAYS * 86_400_000));
  } catch (e) {
    // The view hasn't got the chatRef column yet (docs/sql/booking-chat-ref-view.sql): skip quietly.
    logWarn("booking-link: chatRef not readable yet", { error: errorText(e) });
    return { tied: 0 };
  }
  if (!bookings.length) return { tied: 0 };
  const codes = Array.from(new Set(bookings.map((b) => normalizeRef(b.chatRef)).filter((c): c is string => !!c)));
  const conversations = await prisma.conversation.findMany({ where: { bookingRef: { in: codes } }, select: { id: true, bookingRef: true, contactId: true, contact: { select: { customerEmail: true, customerPhone: true } } } });
  const byCode = new Map(conversations.map((c) => [c.bookingRef!, c]));
  const dismissed = await prisma.bookingAttributionDismissal.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) } }, select: { bookingId: true, conversationId: true } });
  const skip = new Set(dismissed.map((d) => `${d.bookingId}:${d.conversationId}`));

  let tied = 0;
  for (const b of bookings) {
    const conv = byCode.get(normalizeRef(b.chatRef) ?? "");
    if (!conv || skip.has(`${b.id}:${conv.id}`)) continue;
    const referrals = await prisma.metaReferral.findMany({ where: { contactId: conv.contactId }, select: { adId: true, receivedAt: true } });
    const plan = planAttribution(referrals, b.createdAt);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.bookingAttribution.create({
          data: {
            bookingId: b.id,
            conversationId: conv.id,
            method: "booking_link",
            confidence: "verified",
            firstTouchAdId: plan.firstTouchAdId,
            lastTouchAdId: plan.lastTouchAdId,
            reason: "Booked through this chat's booking link",
            byUserId: SYSTEM_USER_ID,
            byUserName: "Automatic",
          },
        });
        const fill: { customerEmail?: string; customerPhone?: string } = {};
        if (!conv.contact.customerEmail && b.clientEmail) fill.customerEmail = b.clientEmail.trim().toLowerCase();
        const digits = (b.clientPhone ?? "").replace(/\D/g, "");
        if (!conv.contact.customerPhone && digits.length >= 10) fill.customerPhone = "0" + digits.slice(-10);
        if (Object.keys(fill).length) await tx.metaContact.update({ where: { id: conv.contactId }, data: fill });
        await tx.conversationEvent.create({
          data: { conversationId: conv.id, type: "attributed", actorName: "Automatic", after: { bookingRef: b.referenceCode, method: "booking_link", adId: plan.lastTouchAdId } },
        });
      });
      tied++;
      await applyLeadTrigger(conv.id, { kind: "booking_tied" });
      await customerTypeDue([conv.id]);
    } catch (e) {
      // Staff tied it in the meantime (unique bookingId): fine.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  return { tied };
}
