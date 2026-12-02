export type Platform = "messenger" | "instagram";
export type Status = "open" | "pending" | "resolved";

export interface ListItem {
  id: string;
  platform: Platform;
  status: Status;
  unreadCount: number;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  lastCustomerMessageAt: string | null;
  lastStaffReplyAt: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  contact: { id: string; name: string | null; username: string | null; profilePicUrl: string | null };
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
    createdAt: string;
    isImported: boolean;
    contact: { id: string; platformUserId: string; name: string | null; username: string | null; profilePicUrl: string | null; customerEmail: string | null; customerPhone: string | null };
    messages: Message[];
    events: { id: string; type: string; actorName: string | null; createdAt: string; before: unknown; after: unknown }[];
  };
  bookings: { id: string; referenceCode: string; status: string; packageName: string; sessionDate: string; totalAmount: string; amountPaid: string }[];
  staffNames: Record<string, string>;
  replyWindowEndsAt: string | null;
}
