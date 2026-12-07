import type { LeadPriority, LeadStage } from "@/lib/leads/stages";
import type { LeadFields } from "@/lib/leads/fields";
import type { AdChain, BookingLinkState } from "@/lib/inbox/lead-panel";
import type { Op } from "@/lib/inbox/queries";

export type { Op };

export type Platform = "messenger" | "instagram";
export type Status = "open" | "pending" | "resolved";

export interface TagRef { id: string; name: string; color: string }
export interface Note { id: string; authorUserId: string; authorName: string | null; body: string; createdAt: string }

export interface ListItem {
  id: string;
  platform: Platform;
  status: Status;
  unreadCount: number;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  lastCustomerMessageAt: string | null;
  lastStaffReplyAt: string | null;
  /** Reply target for the customer who is waiting; null when nobody is waiting. */
  slaDueAt: string | null;
  slaWarnAt: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  contact: { id: string; name: string | null; username: string | null; profilePicUrl: string | null; hasPhoto: boolean };
  /** An email or phone is linked to this contact. */
  linked: boolean;
  /** The linked email/phone matches at least one booking. */
  hasBookings: boolean;
  tags: TagRef[];
  leadStage: LeadStage;
  leadStageBy: "auto" | "staff";
  leadPriority: LeadPriority | null;
  followUpAt: string | null;
  /** New vs repeat customer: new | repeat | maybe | null (not known yet). */
  customerType: "new" | "repeat" | "maybe" | null;
  /** Earlier bookings behind repeat/maybe. */
  pastBookings: number;
  /** "Duo · 2 pax" from the lead details (the date has its own chip). */
  lead: string | null;
  /** Preferred shoot date (yyyy-MM-dd) and its kind (day | week | month | none), visit plan. */
  prefDate: string | null;
  prefDateKind: string | null;
  prefDateLabel: string | null;
  visitPlan: string | null;
  source: { kind: "ad" | "link" | "organic"; label: string };
}

export interface BookingCustomer {
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  bookingCount: number;
  lastSessionDate: string;
  lastReferenceCode: string;
}

export interface Attachment { id: string; type: string; metaUrl: string | null; storagePath: string | null }

export interface Message {
  id: string;
  mid: string | null;
  direction: "inbound" | "outbound";
  sender: "customer" | "staff" | "business_suite" | "automated";
  sentByUserId: string | null;
  text: string | null;
  sentAt: string;
  deliveryStatus: string;
  errorMessage: string | null;
  metadata: { referral?: { source?: string; adId?: string; adTitle?: string; ref?: string }; deleted?: boolean; unsupported?: boolean } | null;
  attachments: Attachment[];
}

export interface Detail {
  conversation: {
    id: string;
    platform: Platform;
    status: Status;
    assignedUserId: string | null;
    lastCustomerMessageAt: string | null;
    slaDueAt: string | null;
    slaWarnAt: string | null;
    createdAt: string;
    isImported: boolean;
    leadStage: LeadStage;
    leadStageBy: "auto" | "staff";
    leadStageAt: string;
    leadPriority: LeadPriority | null;
    leadMaxRank: number;
    lostReason: string | null;
    bookingRef: string | null;
    followUpAt: string | null;
    lastStaffReplyAt: string | null;
    customerType: "new" | "repeat" | "maybe" | null;
    customerTypeBy: "auto" | "staff";
    /** Marked booked by a Page label or staff (with no booking tied = "booked, not linked"). */
    bookedMark: "label" | "staff" | null;
    /** Earlier bookings behind repeat/maybe (no email/phone). */
    customerPast: { id: string; at: string; name: string | null; pkg: string | null; paid: number }[] | null;
    contact: { id: string; platformUserId: string; name: string | null; username: string | null; profilePicUrl: string | null; photoPath: string | null; customerEmail: string | null; customerPhone: string | null };
    messages: Message[];
    notes: Note[];
    tags: TagRef[];
    events: { id: string; type: string; actorName: string | null; createdAt: string; before: unknown; after: unknown }[];
  };
  bookings: { id: string; referenceCode: string; status: string; packageName: string; sessionDate: string; totalAmount: string; amountPaid: string; createdAt: string }[];
  staffNames: Record<string, string>;
  staff: { id: string; name: string }[];
  allTags: (TagRef & { isSystem: boolean })[];
  attribution: {
    referrals: { id: string; source: string | null; ref: string | null; adId: string | null; adName: string | null; campaignName: string | null; receivedAt: string }[];
    attributions: { bookingId: string; method: string; confidence: string; lastTouchAdId: string | null; reason: string | null; byUserName: string | null; createdAt: string }[];
    suggestions: { emails: string[]; phones: string[] };
  };
  lead: LeadFields;
  bookingLink: BookingLinkState | null;
  adChain: AdChain | null;
  replyWindowEndsAt: string | null;
  replyMode: "standard" | "human_agent" | "closed";
  replyModeEndsAt: string | null;
}
