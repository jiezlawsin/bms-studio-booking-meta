"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TAG_COLORS } from "@/lib/inbox/tag-colors";
import { TagChip } from "../inbox/bits";

interface TagRow { id: string; name: string; color: string; isSystem: boolean; conversationCount: number }
interface QuickReplyRow { id: string; shortcut: string; title: string; body: string }

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) toast.error(String(data.error ?? "Something went wrong"));
  return res.ok;
}

const input = "rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900";
const primary = "rounded-md bg-stone-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900";

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {TAG_COLORS.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)} title={c} className={cn("rounded p-0.5", value === c && "ring-2 ring-stone-500")}>
          <TagChip name={c} color={c} />
        </button>
      ))}
    </div>
  );
}

function TagsSection() {
  const [tags, setTags] = useState<TagRow[] | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("stone");
  const [editing, setEditing] = useState<TagRow | null>(null);
  const load = useCallback(() => {
    fetch("/api/inbox/tags").then((r) => r.json()).then((d: { tags: TagRow[] }) => setTags(d.tags)).catch(() => setTags([]));
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await call("/api/inbox/tags", "POST", { name, color })) {
      setName("");
      load();
    }
  }
  async function save() {
    if (!editing) return;
    if (await call(`/api/inbox/tags/${editing.id}`, "PATCH", { name: editing.name, color: editing.color })) {
      setEditing(null);
      load();
    }
  }
  async function remove(t: TagRow) {
    const note = t.conversationCount ? ` It will be removed from ${t.conversationCount} conversation${t.conversationCount === 1 ? "" : "s"}.` : "";
    if (!window.confirm(`Delete the tag "${t.name}"?${note}`)) return;
    if (await call(`/api/inbox/tags/${t.id}`, "DELETE")) load();
  }

  return (
    <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
      <h2 className="font-semibold">Tags</h2>
      <p className="mb-3 text-sm text-stone-500">Labels staff put on conversations. &ldquo;Qualified&rdquo; is built in and used for reports, so it can be recoloured but not renamed or deleted.</p>
      <form onSubmit={add} className="mb-4 flex flex-wrap items-center gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag name" maxLength={40} className={input} />
        <ColorPicker value={color} onChange={setColor} />
        <button disabled={!name.trim()} className={primary}><Plus className="mr-1 inline h-4 w-4" />Add tag</button>
      </form>
      {tags === null ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {tags.map((t) =>
            editing?.id === t.id ? (
              <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                <input value={editing.name} disabled={t.isSystem} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={40} className={input} />
                <ColorPicker value={editing.color} onChange={(c) => setEditing({ ...editing, color: c })} />
                <button onClick={save} className={primary}>Save</button>
                <button onClick={() => setEditing(null)} className="text-sm text-stone-500 underline">Cancel</button>
              </li>
            ) : (
              <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                <TagChip name={t.name} color={t.color} className="text-xs" />
                {t.isSystem && <span className="text-xs text-stone-400">built in</span>}
                <span className="ml-auto text-xs text-stone-500">{t.conversationCount} conversation{t.conversationCount === 1 ? "" : "s"}</span>
                <button onClick={() => setEditing(t)} title="Edit" className="text-stone-500 hover:text-stone-900 dark:hover:text-white"><Pencil className="h-4 w-4" /></button>
                {!t.isSystem && (
                  <button onClick={() => remove(t)} title="Delete" className="text-stone-500 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </section>
  );
}

const emptyReply = { id: "", shortcut: "", title: "", body: "" };

function QuickRepliesSection() {
  const [rows, setRows] = useState<QuickReplyRow[] | null>(null);
  const [form, setForm] = useState<QuickReplyRow | null>(null);
  const load = useCallback(() => {
    fetch("/api/inbox/quick-replies").then((r) => r.json()).then((d: { quickReplies: QuickReplyRow[] }) => setRows(d.quickReplies)).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const { id, ...body } = form;
    if (await call(id ? `/api/inbox/quick-replies/${id}` : "/api/inbox/quick-replies", id ? "PATCH" : "POST", body)) {
      setForm(null);
      load();
    }
  }
  async function remove(r: QuickReplyRow) {
    if (!window.confirm(`Delete /${r.shortcut}?`)) return;
    if (await call(`/api/inbox/quick-replies/${r.id}`, "DELETE")) load();
  }

  return (
    <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
      <div className="flex items-start gap-2">
        <div>
          <h2 className="font-semibold">Quick replies</h2>
          <p className="mb-3 text-sm text-stone-500">
            Staff type <code>/</code> and the shortcut in the reply box to insert one. <code>{"{first_name}"}</code> and <code>{"{name}"}</code> are filled with the customer&apos;s name, and <code>{"{booking_link}"}</code> with this chat&apos;s booking link (bookings made through it are tied to the chat automatically).
          </p>
        </div>
        {!form && <button onClick={() => setForm({ ...emptyReply })} className={cn(primary, "ml-auto shrink-0")}><Plus className="mr-1 inline h-4 w-4" />New</button>}
      </div>
      {form && (
        <form onSubmit={save} className="mb-4 space-y-2 rounded-md bg-stone-50 p-3 dark:bg-stone-900">
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-1 text-sm">
              <span className="text-stone-500">/</span>
              <input value={form.shortcut} onChange={(e) => setForm({ ...form, shortcut: e.target.value })} placeholder="rates" maxLength={30} className={cn(input, "w-36")} />
            </label>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title, e.g. Package rates" maxLength={80} className={cn(input, "min-w-0 flex-1")} />
          </div>
          <textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} rows={5} maxLength={2000} placeholder="Hi {first_name}! Our packages…" className={cn(input, "w-full resize-y")} />
          <div className="flex items-center gap-2">
            <button disabled={!form.shortcut.trim() || !form.title.trim() || !form.body.trim()} className={primary}>Save</button>
            <button type="button" onClick={() => setForm(null)} className="inline-flex items-center gap-1 text-sm text-stone-500"><X className="h-4 w-4" />Cancel</button>
            <span className="ml-auto text-xs text-stone-400">{form.body.length}/2000</span>
          </div>
        </form>
      )}
      {rows === null ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-stone-500">No quick replies yet.</p>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div><span className="font-medium">/{r.shortcut}</span> <span className="text-stone-500">· {r.title}</span></div>
                <p className="whitespace-pre-wrap text-xs text-stone-500 line-clamp-3">{r.body}</p>
              </div>
              <button onClick={() => setForm(r)} title="Edit" className="text-stone-500 hover:text-stone-900 dark:hover:text-white"><Pencil className="h-4 w-4" /></button>
              <button onClick={() => remove(r)} title="Delete" className="text-stone-500 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
type DayKey = "0" | "1" | "2" | "3" | "4" | "5" | "6";
type Hours = Record<DayKey, { open: string; close: string } | null>;
interface SlaSettingsRow { firstResponseMinutes: number; nextResponseMinutes: number; warnPercent: number; chatHours: Hours | null }

const allDays = (v: { open: string; close: string } | null): Hours =>
  Object.fromEntries(DAYS.map((_, i) => [String(i), v])) as Hours;

function SlaSection() {
  const [s, setS] = useState<SlaSettingsRow | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    fetch("/api/sla/settings").then((r) => r.json()).then((d: { settings: SlaSettingsRow }) => setS(d.settings)).catch(() => setS(null));
  }, []);
  if (!s) return <section className="rounded-lg border border-stone-200 p-4 text-sm text-stone-500 dark:border-stone-800">Loading reply targets…</section>;

  const hours = s.chatHours;
  const setDay = (k: DayKey, v: { open: string; close: string } | null) => setS({ ...s, chatHours: { ...(hours ?? allDays(null)), [k]: v } });
  const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));

  async function save() {
    if (!s) return;
    setSaving(true);
    if (await call("/api/sla/settings", "PUT", s)) toast.success("Reply targets saved. New chats use them from now on.");
    setSaving(false);
  }

  return (
    <section className="rounded-lg border border-stone-200 p-4 dark:border-stone-800">
      <h2 className="font-semibold">Reply targets (SLA)</h2>
      <p className="mb-3 text-sm text-stone-500">How fast a customer should get a human reply. The timer only runs during chat hours. Changes apply to new messages; timers already running keep their due time.</p>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">First reply within (min)
          <input type="number" min={1} value={s.firstResponseMinutes} onChange={(e) => setS({ ...s, firstResponseMinutes: num(e.target.value) })} className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="text-sm">Later replies within (min)
          <input type="number" min={1} value={s.nextResponseMinutes} onChange={(e) => setS({ ...s, nextResponseMinutes: num(e.target.value) })} className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="text-sm">Warn at (% of target)
          <input type="number" min={10} max={100} value={s.warnPercent} onChange={(e) => setS({ ...s, warnPercent: num(e.target.value) })} className={cn(input, "mt-1 w-full")} />
        </label>
      </div>
      <div className="mb-2 flex items-center gap-3 text-sm">
        <span className="font-medium">Chat hours (Manila time)</span>
        <label className="flex items-center gap-1 text-stone-600 dark:text-stone-400">
          <input type="checkbox" checked={!hours} onChange={(e) => setS({ ...s, chatHours: e.target.checked ? null : allDays({ open: "09:00", close: "21:00" }) })} />
          24/7
        </label>
      </div>
      {hours && (
        <ul className="mb-4 space-y-1">
          {DAYS.map((d, i) => {
            const k = String(i) as DayKey;
            const v = hours[k];
            return (
              <li key={k} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-24">{d}</span>
                <label className="flex items-center gap-1 text-stone-600 dark:text-stone-400">
                  <input type="checkbox" checked={!!v} onChange={(e) => setDay(k, e.target.checked ? { open: "09:00", close: "21:00" } : null)} />
                  Open
                </label>
                {v ? (
                  <>
                    <input type="time" value={v.open} onChange={(e) => setDay(k, { ...v, open: e.target.value })} className={input} />
                    <span>to</span>
                    <input type="time" value={v.close === "24:00" ? "23:59" : v.close} onChange={(e) => setDay(k, { ...v, close: e.target.value })} className={input} />
                  </>
                ) : (
                  <span className="text-stone-400">Closed (timer paused)</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button onClick={save} disabled={saving} className={primary}>Save reply targets</button>
    </section>
  );
}

export function SettingsClient() {
  return (
    <div className="h-full overflow-y-auto"><div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-8">
      <h1 className="text-xl font-semibold">Inbox settings</h1>
      <SlaSection />
      <QuickRepliesSection />
      <TagsSection />
    </div></div>
  );
}
