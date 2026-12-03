"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { playChime } from "@/lib/alert-sound";

const CHANNEL = "meta-inbox";
const LOCK = "meta-inbox-alert-leader";

/**
 * Subscribes to the inbox broadcast channel. Payloads carry ids only; `onChange` refetches.
 * One tab per browser (Web Lock leader) plays the chime and shows a desktop notification for
 * new customer messages, so several open tabs don't ring at once.
 */
export function useInboxRealtime(onChange: (conversationId: string) => void) {
  const [connected, setConnected] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;
  const isLeader = useRef(false);

  useEffect(() => {
    let release: (() => void) | null = null;
    if (typeof navigator !== "undefined" && navigator.locks) {
      void navigator.locks.request(LOCK, () => {
        isLeader.current = true;
        return new Promise<void>((resolve) => (release = resolve));
      });
    } else {
      isLeader.current = true;
    }
    return () => release?.();
  }, []);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    const channel = sb
      .channel(CHANNEL)
      .on("broadcast", { event: "conversation_updated" }, ({ payload }) => {
        const p = payload as { conversationId: string; platform: string; inbound: boolean };
        cb.current(p.conversationId);
        if (!p.inbound) return;
        toast(`New ${p.platform === "instagram" ? "Instagram" : "Messenger"} message`, { id: `msg-${p.conversationId}` });
        if (isLeader.current) {
          playChime();
          if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
            const n = new Notification("New customer message", { body: p.platform === "instagram" ? "Instagram" : "Messenger", tag: p.conversationId });
            n.onclick = () => window.focus();
          }
        }
      })
      .on("broadcast", { event: "sla_alert" }, ({ payload }) => {
        const p = payload as { level: "warning" | "breach"; conversationId: string; platform: string };
        cb.current(p.conversationId);
        const where = p.platform === "instagram" ? "Instagram" : "Messenger";
        const text = p.level === "breach" ? `A ${where} customer is past the reply target` : `A ${where} customer needs a reply soon`;
        if (p.level === "breach") toast.error(text, { id: `sla-${p.conversationId}` });
        else toast.warning(text, { id: `sla-${p.conversationId}` });
        if (isLeader.current) {
          playChime();
          if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
            const n = new Notification(p.level === "breach" ? "Reply overdue" : "Reply needed soon", { body: where, tag: `sla-${p.conversationId}` });
            n.onclick = () => window.focus();
          }
        }
      })
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));
    return () => {
      void sb.removeChannel(channel);
    };
  }, []);

  return { connected };
}
