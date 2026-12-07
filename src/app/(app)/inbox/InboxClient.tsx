"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellRing, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { cn, shortTime } from "@/lib/utils";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { useInboxRealtime } from "./useInboxRealtime";
import type { Detail, ListItem, Op, Platform, TagRef } from "./types";
import { ConversationView } from "./ConversationView";
import { LeadPanel } from "./LeadPanel";
import { KpiBar, type DeskStats } from "./KpiBar";
import { Avatar, CustomerBadge, PlatformBadge, PriorityBadge, SlaChip, StageChip, TagChip, useNow, ShootDateChip, VisitChip } from "./bits";
import { manilaDay } from "@/lib/leads/follow-ups";
import { LEAD_STAGES, STAGE_LABEL, type LeadStage } from "@/lib/leads/stages";

const STATUS_TABS = [
  { key: "open", label: "Open" },
  { key: "pending", label: "Pending" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
] as const;
type StatusTab = (typeof STATUS_TABS)[number]["key"];

const OP_CHIPS: { op: Op; label: string; tone?: "danger" | "accent" }[] = [
  { op: "reply", label: "Needs reply" },
  { op: "overdue", label: "Overdue", tone: "danger" },
  { op: "soon", label: "Due soon", tone: "accent" },
  { op: "mine", label: "Mine" },
  { op: "unassigned", label: "Unassigned" },
  { op: "hot", label: "Hot leads" },
  { op: "link", label: "Link sent" },
  { op: "customer", label: "Waiting on customer" },
  { op: "followup", label: "Follow-ups due" },
  { op: "today", label: "Date today", tone: "accent" },
  { op: "repeat", label: "Repeat" },
];

/** How far through its reply target a waiting chat is (0-100), for the thin age bar. */
function agePercent(c: ListItem, now: Date): number | null {
  if (!c.slaDueAt || !c.lastCustomerMessageAt) return null;
  const start = new Date(c.lastCustomerMessageAt).getTime();
  const due = new Date(c.slaDueAt).getTime();
  if (due <= start) return 100;
  return Math.max(2, Math.min(100, ((now.getTime() - start) / (due - start)) * 100));
}

export function InboxClient() {
  const [status, setStatus] = useState<StatusTab>("open");
  const [op, setOp] = useState<Op | null>(null);
  const [platform, setPlatform] = useState<Platform | "">("");
  const [tag, setTag] = useState("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [priority, setPriority] = useState<"" | "followup" | "hot" | "warm" | "cold">("");
  const [showFilters, setShowFilters] = useState(false);
  const now = useNow(1000);
  const [tags, setTags] = useState<TagRef[]>([]);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ListItem[]>([]);
  const [counts, setCounts] = useState<Record<Op, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [stats, setStats] = useState<DeskStats | null>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;
  const seen = useRef<Set<string>>(new Set());

  // Deep link from Booking matches / Leads: /inbox?chat=<conversationId>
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
    const p = new URLSearchParams({ status: op ? "all" : status, counts: "1" });
    if (op) p.set("op", op);
    if (platform) p.set("platform", platform);
    if (query) p.set("q", query);
    if (tag) p.set("tag", tag);
    if (stage) p.set("stage", stage);
    if (priority) p.set("priority", priority);
    return `/api/inbox/conversations?${p}`;
  }, [status, op, platform, query, tag, stage, priority]);

  useEffect(() => {
    void fetch("/api/inbox/tags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { tags: [] }))
      .then((d: { tags: TagRef[] }) => setTags(d.tags));
  }, []);

  const loadStats = useCallback(async () => {
    const res = await fetch("/api/inbox/desk-stats", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setStats((await res.json()) as DeskStats);
  }, []);
  useEffect(() => void loadStats(), [loadStats]);
  useVisibleInterval(() => void loadStats(), 120_000);

  const loadList = useCallback(async () => {
    const res = await fetch(listUrl, { cache: "no-store" });
    if (!res.ok) return toast.error("Couldn't load conversations");
    const data = (await res.json()) as { conversations: ListItem[]; counts: Record<Op, number> | null };
    setItems(data.conversations);
    if (data.counts) setCounts(data.counts);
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

  const refresh = useCallback(() => {
    void loadList();
    if (selectedRef.current) void loadDetail(selectedRef.current, false);
  }, [loadList, loadDetail]);

  // Live: a broadcast names the conversation that changed; refetch the list and, if it is open,
  // that conversation. Fallback refresh every 2 minutes covers a dropped socket.
  const { connected } = useInboxRealtime((conversationId) => {
    void loadList();
    if (conversationId === selectedRef.current) void loadDetail(conversationId, document.visibilityState === "visible");
  });
  useVisibleInterval(refresh, 120_000, !connected);

  // Cards that weren't on screen before slide in from the top (new chats arriving live).
  const fresh = new Set(items.filter((c) => seen.current.size > 0 && !seen.current.has(c.id)).map((c) => c.id));
  useEffect(() => {
    items.forEach((c) => seen.current.add(c.id));
  }, [items]);

  const advancedCount = [platform, tag, stage, priority].filter(Boolean).length;

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)_auto]">
      <div className="flex min-h-0">
        {/* Queue */}
        <section className={cn("flex w-full flex-col border-r border-line bg-panel md:w-[340px] lg:w-[360px]", selectedId && "hidden md:flex")}>
          <div className="space-y-2.5 border-b border-line px-3.5 pb-3 pt-4">
            <div className="flex items-center gap-2">
              <h1 className="text-[18px] font-extrabold tracking-tight">Inbox</h1>
              <span className="lbl ml-auto inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1" title={connected ? "Live updates on" : "Refreshing every 2 minutes"}>
                <span className={cn("h-[7px] w-[7px] rounded-full", connected ? "animate-live-pulse bg-ok" : "bg-muted")} />
                {connected ? "Live" : "Every 2 min"}
              </span>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, message, email or phone" className="field w-full pl-9" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {OP_CHIPS.map(({ op: o, label, tone }) => {
                const n = counts?.[o];
                const on = op === o;
                return (
                  <button
                    key={o}
                    onClick={() => setOp(on ? null : o)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                      on ? "border-ink bg-ink text-bg" : "border-line text-ink hover:border-muted"
                    )}
                  >
                    {label}
                    {n !== undefined && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 font-mono text-[10px]",
                          on ? "bg-accent text-accent-ink" : n && tone === "danger" ? "bg-danger/15 text-danger" : n && tone === "accent" ? "bg-accent/15 text-accent" : "bg-panel2 text-muted"
                        )}
                      >
                        {n}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <div className={cn("flex flex-1 overflow-hidden rounded-[9px] border border-line", op && "opacity-50")} title={op ? "Quick filters show everything not resolved" : undefined}>
                {STATUS_TABS.map((t, i) => (
                  <button
                    key={t.key}
                    onClick={() => {
                      setOp(null);
                      setStatus(t.key);
                    }}
                    className={cn("flex-1 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted transition", i > 0 && "border-l border-line", !op && status === t.key && "bg-panel2 text-ink")}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button onClick={() => setShowFilters((v) => !v)} className={cn("btn px-2.5", advancedCount && "border-accent text-accent")} title="More filters">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {advancedCount || ""}
              </button>
            </div>
            {showFilters && (
              <div className="grid animate-rise-in grid-cols-2 gap-2">
                <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")} className="field min-w-0 py-1.5 text-xs" aria-label="Platform">
                  <option value="">FB + IG</option>
                  <option value="messenger">Messenger</option>
                  <option value="instagram">Instagram</option>
                </select>
                <select value={stage} onChange={(e) => setStage(e.target.value as LeadStage | "")} className="field min-w-0 py-1.5 text-xs" aria-label="Lead stage">
                  <option value="">Any stage</option>
                  {LEAD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                </select>
                <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className="field min-w-0 py-1.5 text-xs" aria-label="Priority">
                  <option value="">Any priority</option>
                  <option value="followup">Hot + Warm</option>
                  <option value="hot">Hot</option>
                  <option value="warm">Warm</option>
                  <option value="cold">Cold</option>
                </select>
                <select value={tag} onChange={(e) => setTag(e.target.value)} className="field min-w-0 py-1.5 text-xs" aria-label="Tag">
                  <option value="">Any tag</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                {advancedCount > 0 && (
                  <button onClick={() => { setPlatform(""); setStage(""); setPriority(""); setTag(""); }} className="lbl col-span-2 inline-flex items-center gap-1 justify-self-start hover:text-ink">
                    <X className="h-3 w-3" /> Clear filters
                  </button>
                )}
              </div>
            )}
          </div>

          <ul className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {loading && Array.from({ length: 4 }).map((_, i) => <li key={i} className="ticket h-[104px] animate-pulse opacity-40" />)}
            {!loading && items.length === 0 && <li className="lbl py-10 text-center">Nothing here</li>}
            {items.map((c, i) => {
              const name = c.contact.name ?? (c.contact.username ? `@${c.contact.username}` : "Unknown customer");
              const age = agePercent(c, now);
              const overdue = c.slaDueAt ? new Date(c.slaDueAt) <= now : false;
              const followDue = c.followUpAt && new Date(c.followUpAt) <= now;
              return (
                <li key={c.id} className={cn(fresh.has(c.id) ? "animate-drop-in" : "animate-rise-in")} style={{ animationDelay: fresh.has(c.id) ? "0ms" : `${Math.min(i, 8) * 45}ms` }}>
                  <button
                    onClick={() => setSelectedId(c.id)}
                    className={cn(
                      "ticket relative block w-full px-3 py-2.5 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lift",
                      selectedId === c.id && "shadow-glow"
                    )}
                  >
                    {c.unreadCount > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 min-w-[20px] rounded-full bg-accent px-1.5 text-center font-mono text-[10.5px] font-bold leading-5 text-accent-ink shadow-[0_0_0_3px_rgb(var(--c-panel))]">{c.unreadCount}</span>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Avatar name={name} contactId={c.contact.id} hasPhoto={c.contact.hasPhoto} size={30} />
                      <span className={cn("truncate text-sm", c.unreadCount > 0 ? "font-extrabold" : "font-bold")}>{name}</span>
                      <PlatformBadge platform={c.platform} />
                      <PriorityBadge priority={c.leadPriority} />
                      <CustomerBadge type={c.customerType} past={c.pastBookings} />
                      <span className="ml-auto shrink-0 font-mono text-[10.5px] text-card-muted">{shortTime(c.lastMessageAt, now)}</span>
                    </div>
                    <div className="ml-9 mt-0.5 truncate font-mono text-[10px] tracking-[0.03em] text-card-muted">
                      {c.source.kind === "ad" ? `${c.platform === "instagram" ? "IG" : "FB"} ad · ${c.source.label}` : c.source.kind === "link" ? `Link · ${c.source.label}` : "Direct message"}
                      {c.lead ? ` · ${c.lead}` : ""}
                    </div>
                    <div className={cn("ml-9 mt-1.5 truncate text-[11.5px]", c.unreadCount > 0 ? "font-medium text-card-ink" : "text-card-muted")}>{c.lastMessagePreview ?? ""}</div>
                    <div className="ml-9 mt-2 flex flex-wrap items-center gap-1.5">
                      <StageChip stage={c.leadStage} byStaff={c.leadStageBy === "staff"} />
                      {c.leadStage !== "booked" && c.leadStage !== "lost" && <ShootDateChip day={c.prefDate} kind={c.prefDateKind} label={c.prefDateLabel} today={manilaDay(now)} time />}
                      {c.leadStage !== "booked" && c.leadStage !== "lost" && <VisitChip plan={c.visitPlan} short />}
                      {followDue && (
                        <span className="pill bg-[#fff1e4] text-[#a24b0b]" title="Follow-up due">
                          <BellRing className="mr-1 h-2.5 w-2.5" /> Follow up
                        </span>
                      )}
                      {c.tags.slice(0, 2).map((t) => <TagChip key={t.id} name={t.name} color={t.color} />)}
                      <SlaChip dueAt={c.slaDueAt} warnAt={c.slaWarnAt} now={now} paused={c.status !== "resolved" && !!c.lastStaffReplyAt && c.leadStage !== "booked"} className="ml-auto" />
                    </div>
                    {age !== null && (
                      <div className="ml-9 mt-2 h-[3px] overflow-hidden rounded-full bg-card-line">
                        <i
                          className={cn("block h-full rounded-full transition-[width] duration-1000", overdue ? "animate-stripe-slide bg-[repeating-linear-gradient(-45deg,#ef5a5f_0_5px,#f6a3a6_5px_10px)] bg-[length:200%_100%]" : "bg-accent")}
                          style={{ width: `${age}%` }}
                        />
                      </div>
                    )}
                    {c.assignedUserName && <div className="sr-only">Assigned to {c.assignedUserName}</div>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Thread */}
        <section className={cn("min-w-0 flex-1 flex-col", selectedId ? "flex" : "hidden md:flex")}>
          {selectedId ? (
            <ConversationView detail={detail} onBack={() => setSelectedId(null)} onChanged={refresh} onTogglePanel={() => setPanelOpen((v) => !v)} />
          ) : (
            <div className="m-auto max-w-xs text-center">
              <div className="text-6xl font-extrabold tracking-tighter text-accent">{counts?.reply ?? "–"}</div>
              <div className="mt-1 text-[18px] font-extrabold tracking-tight">waiting for a reply</div>
              <div className="mt-1 text-sm text-muted">Pick a chat on the left. Overdue ones are marked in red.</div>
            </div>
          )}
        </section>

        {/* Lead panel: a column on wide screens, a drawer below that */}
        {selectedId && detail && (
          <>
            <aside className="hidden w-[352px] shrink-0 overflow-y-auto border-l border-line bg-panel min-[1360px]:block">
              <LeadPanel detail={detail} onChanged={refresh} onDeleted={() => { setSelectedId(null); void loadList(); }} />
            </aside>
            {panelOpen && (
              <div className="fixed inset-0 z-30 min-[1360px]:hidden" onClick={() => setPanelOpen(false)}>
                <div className="absolute inset-0 bg-black/40" />
                <aside onClick={(e) => e.stopPropagation()} className="absolute bottom-0 right-0 top-0 w-[min(380px,100vw)] animate-rise-in overflow-y-auto border-l border-line bg-panel shadow-lift">
                  <button onClick={() => setPanelOpen(false)} className="btn absolute right-3 top-3 z-10 px-2" aria-label="Close"><X className="h-3.5 w-3.5" /></button>
                  <LeadPanel detail={detail} onChanged={refresh} onDeleted={() => { setSelectedId(null); setPanelOpen(false); void loadList(); }} />
                </aside>
              </div>
            )}
          </>
        )}
      </div>
      <KpiBar stats={stats} />
    </div>
  );
}
