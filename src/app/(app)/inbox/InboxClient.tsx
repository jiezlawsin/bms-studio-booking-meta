"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { cn, shortTime } from "@/lib/utils";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { useInboxRealtime } from "./useInboxRealtime";
import type { Detail, ListItem, Platform, TagRef } from "./types";
import { ConversationView } from "./ConversationView";
import { ContactSidebar } from "./ContactSidebar";
import { Avatar, PlatformBadge, SlaChip, TagChip, useNow, PriorityBadge, StageChip } from "./bits";
import { LEAD_STAGES, STAGE_LABEL, type LeadStage } from "@/lib/leads/stages";

const STATUS_TABS = [
  { key: "open", label: "Open" },
  { key: "pending", label: "Pending" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
] as const;

type StatusTab = (typeof STATUS_TABS)[number]["key"];

export function InboxClient() {
  const [status, setStatus] = useState<StatusTab>("open");
  const [platform, setPlatform] = useState<Platform | "">("");
  const [scope, setScope] = useState<"all" | "mine" | "unassigned">("all");
  const [tag, setTag] = useState("");
  const [sla, setSla] = useState<"" | "waiting" | "overdue">("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [priority, setPriority] = useState<"" | "followup" | "hot" | "warm" | "cold">("");
  const now = useNow();
  const [tags, setTags] = useState<TagRef[]>([]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

  // Deep link from Booking matches: /inbox?chat=<conversationId>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("chat");
    if (id) {
      setStatus("all");
      setSelectedId(id);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const listUrl = useMemo(() => {
    const p = new URLSearchParams({ status });
    if (platform) p.set("platform", platform);
    if (scope === "mine") p.set("mine", "1");
    if (scope === "unassigned") p.set("unassigned", "1");
    if (query) p.set("q", query);
    if (tag) p.set("tag", tag);
    if (sla) p.set("sla", sla);
    if (stage) p.set("stage", stage);
    if (priority) p.set("priority", priority);
    return `/api/inbox/conversations?${p}`;
  }, [status, platform, scope, query, tag, sla, stage, priority]);

  useEffect(() => {
    void fetch("/api/inbox/tags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { tags: [] }))
      .then((d: { tags: TagRef[] }) => setTags(d.tags));
  }, []);

  const loadList = useCallback(async () => {
    const res = await fetch(listUrl, { cache: "no-store" });
    if (!res.ok) return toast.error("Couldn't load conversations");
    const data = (await res.json()) as { conversations: ListItem[] };
    setItems(data.conversations);
    setLoading(false);
  }, [listUrl]);

  const loadDetail = useCallback(async (id: string, markRead: boolean) => {
    const res = await fetch(`/api/inbox/conversations/${id}`, { cache: "no-store" });
    if (!res.ok) return toast.error("Couldn't load this conversation");
    const data = (await res.json()) as Detail;
    if (selectedRef.current === id) setDetail(data);
    if (markRead) {
      await fetch(`/api/inbox/conversations/${id}/read`, { method: "POST" });
      setItems((prev) => prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)));
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) return setDetail(null);
    setDetail(null);
    void loadDetail(selectedId, true);
  }, [selectedId, loadDetail]);

  // Live: a broadcast names the conversation that changed; refetch the list and, if it is open,
  // that conversation. Fallback refresh every 2 minutes covers a dropped socket.
  const { connected } = useInboxRealtime((conversationId) => {
    void loadList();
    if (conversationId === selectedRef.current) void loadDetail(conversationId, document.visibilityState === "visible");
  });
  useVisibleInterval(() => {
    void loadList();
    if (selectedRef.current) void loadDetail(selectedRef.current, false);
  }, 120_000, !connected);

  return (
    <div className="flex h-full">
      {/* Conversation list */}
      <section className={cn("flex w-full flex-col border-r border-stone-200 dark:border-stone-800 md:w-80 lg:w-96", selectedId && "hidden md:flex")}>
        <div className="space-y-2 border-b border-stone-200 p-3 dark:border-stone-800">
          <div className="flex items-center justify-between">
            <h1 className="text-base font-semibold">Inbox</h1>
            <span className={cn("text-xs", connected ? "text-emerald-600" : "text-stone-400")} title={connected ? "Live updates on" : "Refreshing every 2 minutes"}>
              {connected ? "● Live" : "○ Every 2 min"}
            </span>
          </div>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-stone-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or message"
              className="w-full rounded-md border border-stone-300 bg-white py-2 pl-8 pr-2 text-sm outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900"
            />
          </div>
          <div className="flex gap-1">
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setStatus(t.key)}
                className={cn("rounded-md px-2.5 py-1 text-xs font-medium", status === t.key ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800")}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900">
              <option value="all">Everyone&apos;s</option>
              <option value="mine">Assigned to me</option>
              <option value="unassigned">Unassigned</option>
            </select>
            <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900">
              <option value="">FB + IG</option>
              <option value="messenger">Messenger</option>
              <option value="instagram">Instagram</option>
            </select>
            <select value={sla} onChange={(e) => setSla(e.target.value as typeof sla)} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900" aria-label="Reply state">
              <option value="">Any reply state</option>
              <option value="waiting">Waiting for reply</option>
              <option value="overdue">Overdue</option>
            </select>
            <select value={stage} onChange={(e) => setStage(e.target.value as LeadStage | "")} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900" aria-label="Lead stage">
              <option value="">Any stage</option>
              {LEAD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900" aria-label="Priority">
              <option value="">Any priority</option>
              <option value="followup">To follow up (Hot + Warm)</option>
              <option value="hot">Hot</option>
              <option value="warm">Warm</option>
              <option value="cold">Cold</option>
            </select>
            {tags.length > 0 && (
              <select value={tag} onChange={(e) => setTag(e.target.value)} className="min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900" aria-label="Tag">
                <option value="">Any tag</option>
                {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {loading && <li className="p-4 text-sm text-stone-500">Loading…</li>}
          {!loading && items.length === 0 && <li className="p-4 text-sm text-stone-500">No conversations here.</li>}
          {items.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => setSelectedId(c.id)}
                className={cn(
                  "flex w-full gap-3 border-b border-stone-100 px-3 py-3 text-left hover:bg-stone-100 dark:border-stone-900 dark:hover:bg-stone-900",
                  selectedId === c.id && "bg-stone-100 dark:bg-stone-900"
                )}
              >
                <Avatar name={c.contact.name ?? c.contact.username} src={c.contact.profilePicUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cn("truncate text-sm", c.unreadCount > 0 ? "font-semibold" : "font-medium")}>
                      {c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer")}
                    </span>
                    <PlatformBadge platform={c.platform} />
                    <PriorityBadge priority={c.leadPriority} />
                    <span className="ml-auto shrink-0 text-xs text-stone-500">{shortTime(c.lastMessageAt)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className={cn("truncate text-xs", c.unreadCount > 0 ? "text-stone-800 dark:text-stone-200" : "text-stone-500")}>{c.lastMessagePreview ?? ""}</span>
                    <SlaChip dueAt={c.slaDueAt} warnAt={c.slaWarnAt} now={now} className="ml-auto" />
                    {c.unreadCount > 0 && <span className="rounded-full bg-orange-600 px-1.5 text-[11px] font-semibold text-white">{c.unreadCount}</span>}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-stone-400">
                    <span className="truncate">{c.assignedUserName ? `Assigned to ${c.assignedUserName}` : "Unassigned"}</span>
                    <StageChip stage={c.leadStage} byStaff={c.leadStageBy === "staff"} />
                    {c.hasBookings && c.leadStage !== "booked" && <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" title="Has bookings with us">Booked</span>}
                    {c.tags.slice(0, 3).map((t) => <TagChip key={t.id} name={t.name} color={t.color} />)}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Message panel */}
      <section className={cn("min-w-0 flex-1 flex-col", selectedId ? "flex" : "hidden md:flex")}>
        {selectedId ? (
          <ConversationView
            detail={detail}
            onBack={() => setSelectedId(null)}
            onChanged={() => {
              void loadList();
              if (selectedRef.current) void loadDetail(selectedRef.current, false);
            }}
          />
        ) : (
          <div className="m-auto text-sm text-stone-500">Select a conversation</div>
        )}
      </section>

      {/* Customer sidebar */}
      {selectedId && detail && (
        <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-stone-200 dark:border-stone-800 xl:block">
          <ContactSidebar
            detail={detail}
            onChanged={() => {
              void loadList();
              if (selectedRef.current) void loadDetail(selectedRef.current, false);
            }}
            onDeleted={() => {
              setSelectedId(null);
              void loadList();
            }}
          />
        </aside>
      )}
    </div>
  );
}
