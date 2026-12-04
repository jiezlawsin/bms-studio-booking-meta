import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { metaConfig } from "./config";
import { graphRequest, GraphApiError } from "./graph-client";
import { isDefaultBookedLabel } from "@/lib/attribution/booked-match";

/**
 * Page labels (the labels staff add to chats in Business Suite / Page inbox), via Meta's Custom
 * Labels API with the Page token. Meta can list a Page's labels and a person's labels, but not
 * "everyone with label X", so the import reads each chat's labels as it goes.
 */

export interface PageLabel {
  id: string;
  name: string;
}

/** Meta's error when a Page admin hasn't accepted the Page contact terms that labels need. */
export function labelsErrorMessage(e: unknown): string {
  if (e instanceof GraphApiError && e.subcode === 2018344) return "Meta: a Page admin must accept the Page contact terms before labels can be read";
  return e instanceof GraphApiError ? `Meta: ${e.message}` : e instanceof Error ? e.message : "Couldn't read labels";
}

export async function fetchPageLabels(): Promise<PageLabel[]> {
  const pageId = metaConfig.pageId();
  if (!pageId) throw new Error("META_PAGE_ID is not configured");
  const out: PageLabel[] = [];
  let after: string | undefined;
  for (let i = 0; i < 10; i++) {
    const { data } = await graphRequest<{ data?: Array<{ id: string; page_label_name?: string; name?: string }>; paging?: { cursors?: { after?: string }; next?: string } }>(`${pageId}/custom_labels`, {
      params: { fields: "page_label_name", limit: 100, after },
    });
    for (const l of data.data ?? []) out.push({ id: l.id, name: (l.page_label_name ?? l.name ?? "").trim() });
    if (!data.paging?.next || !data.paging.cursors?.after) break;
    after = data.paging.cursors.after;
  }
  return out.filter((l) => l.name);
}

/**
 * Labels for up to 50 people in one Graph batch call. Returns PSID → labels; a person whose
 * lookup failed (e.g. a phone-number Messenger account, which Meta can't label) is left out.
 */
export async function fetchLabelsFor(psids: string[]): Promise<Map<string, PageLabel[]>> {
  const out = new Map<string, PageLabel[]>();
  const ids = Array.from(new Set(psids)).slice(0, 50);
  if (!ids.length) return out;
  const { data } = await graphRequest<Array<{ code: number; body: string } | null>>("", {
    method: "POST",
    body: { batch: ids.map((id) => ({ method: "GET", relative_url: `${id}/custom_labels?fields=page_label_name&limit=50` })) },
    timeoutMs: 20_000,
  });
  const firstError = (data ?? []).find((r) => r && r.code !== 200);
  (data ?? []).forEach((r, i) => {
    if (!r || r.code !== 200) return;
    try {
      const body = JSON.parse(r.body) as { data?: Array<{ id: string; page_label_name?: string; name?: string }> };
      out.set(ids[i], (body.data ?? []).map((l) => ({ id: l.id, name: (l.page_label_name ?? l.name ?? "").trim() })).filter((l) => l.name));
    } catch {
      /* unreadable entry: skip that person */
    }
  });
  // Every lookup failed the same way (terms not accepted, missing permission): say so instead of importing without labels.
  if (!out.size && firstError) {
    let err: { message?: string; code?: number; error_subcode?: number } = {};
    try {
      err = (JSON.parse(firstError.body) as { error?: typeof err }).error ?? {};
    } catch {
      /* keep the generic message */
    }
    throw new GraphApiError(err.message ?? "Couldn't read labels", firstError.code, err.code, err.error_subcode);
  }
  return out;
}

/**
 * The tag for each Page label (created on first sight, named after the label). A tag with the same
 * name made by staff is reused. New Booked / Paid tags start as "means booked".
 */
export async function tagsForLabels(labels: PageLabel[]): Promise<Map<string, { id: string; meansBooked: boolean }>> {
  const out = new Map<string, { id: string; meansBooked: boolean }>();
  const unique = Array.from(new Map(labels.map((l) => [l.id, l])).values());
  if (!unique.length) return out;
  const existing = await prisma.tag.findMany({
    where: { OR: [{ metaLabelId: { in: unique.map((l) => l.id) } }, { name: { in: unique.map((l) => l.name), mode: "insensitive" } }] },
    select: { id: true, name: true, metaLabelId: true, meansBooked: true },
  });
  for (const l of unique) {
    let tag = existing.find((t) => t.metaLabelId === l.id) ?? existing.find((t) => !t.metaLabelId && t.name.toLowerCase() === l.name.toLowerCase());
    if (tag && !tag.metaLabelId) {
      tag = await prisma.tag.update({ where: { id: tag.id }, data: { metaLabelId: l.id }, select: { id: true, name: true, metaLabelId: true, meansBooked: true } });
    }
    if (!tag) {
      const data = { metaLabelId: l.id, color: isDefaultBookedLabel(l.name) ? "emerald" : "stone", meansBooked: isDefaultBookedLabel(l.name) };
      try {
        tag = await prisma.tag.create({ data: { name: l.name.slice(0, 40), ...data }, select: { id: true, name: true, metaLabelId: true, meansBooked: true } });
      } catch (e) {
        // Same name as a tag already linked to another label: keep both, marked as from Meta.
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
        tag = await prisma.tag.upsert({
          where: { metaLabelId: l.id },
          create: { name: `${l.name.slice(0, 32)} (Meta)`, ...data },
          update: {},
          select: { id: true, name: true, metaLabelId: true, meansBooked: true },
        });
      }
    }
    existing.push(tag);
    out.set(l.id, { id: tag.id, meansBooked: tag.meansBooked });
  }
  return out;
}
