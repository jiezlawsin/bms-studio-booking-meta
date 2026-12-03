import { logWarn } from "./logger";

/**
 * Our own copies of small images whose Meta links expire: ad creative thumbnails and customer
 * profile photos (jiez, 3 Dec 2026). Private Supabase Storage bucket, reached with the service
 * role key from the server only; the browser gets short-lived signed links via /api/media/*.
 *
 * Only small, already-compressed JPEG/PNG/WebP files are kept (Meta serves these sizes); anything
 * over MAX_BYTES is skipped. Paths are deterministic (ads/<adId>, contacts/<contactId>) so a
 * delete never needs a lookup.
 */
export const MEDIA_BUCKET = "meta-images";
const MAX_BYTES = 200_000;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

export const adImagePath = (adId: string) => `ads/${adId}`;
export const contactPhotoPath = (contactId: string) => `contacts/${contactId}`;

function cfg() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url: url.replace(/\/$/, ""), key } : null;
}

const headers = (key: string, extra: Record<string, string> = {}) => ({ apikey: key, Authorization: `Bearer ${key}`, ...extra });

let bucketReady = false;
async function ensureBucket(c: { url: string; key: string }): Promise<void> {
  if (bucketReady) return;
  const res = await fetch(`${c.url}/storage/v1/bucket`, {
    method: "POST",
    headers: headers(c.key, { "Content-Type": "application/json" }),
    body: JSON.stringify({ id: MEDIA_BUCKET, name: MEDIA_BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: ALLOWED }),
    signal: AbortSignal.timeout(5000),
  });
  // 200 created; 400/409 "already exists" is fine too.
  if (res.ok || res.status === 400 || res.status === 409) bucketReady = true;
}

/** Downloads an image from Meta and stores it at `path`. Best effort: returns false on any problem. */
export async function copyImage(sourceUrl: string, path: string): Promise<boolean> {
  const c = cfg();
  if (!c) return false;
  try {
    const src = await fetch(sourceUrl, { signal: AbortSignal.timeout(6000) });
    if (!src.ok) return false;
    const type = (src.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED.includes(type)) return false;
    const body = await src.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > MAX_BYTES) return false;
    await ensureBucket(c);
    const up = await fetch(`${c.url}/storage/v1/object/${MEDIA_BUCKET}/${path}`, {
      method: "POST",
      headers: headers(c.key, { "Content-Type": type, "x-upsert": "true", "Cache-Control": "max-age=86400" }),
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!up.ok) logWarn("image upload failed", { path, status: up.status });
    return up.ok;
  } catch (e) {
    logWarn("image copy failed", { path, error: String(e) });
    return false;
  }
}

/** Short-lived link for the browser (null when storage isn't configured or the file is missing). */
export async function signedImageUrl(path: string, seconds = 3600): Promise<string | null> {
  const c = cfg();
  if (!c) return null;
  try {
    const res = await fetch(`${c.url}/storage/v1/object/sign/${MEDIA_BUCKET}/${path}`, {
      method: "POST",
      headers: headers(c.key, { "Content-Type": "application/json" }),
      body: JSON.stringify({ expiresIn: seconds }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { signedURL?: string };
    return data.signedURL ? `${c.url}/storage/v1${data.signedURL}` : null;
  } catch {
    return null;
  }
}

/** Removes stored images (e.g. when customer data is deleted). Best effort. */
export async function removeImages(paths: string[]): Promise<void> {
  const c = cfg();
  if (!c || !paths.length) return;
  for (let i = 0; i < paths.length; i += 500) {
    try {
      await fetch(`${c.url}/storage/v1/object/${MEDIA_BUCKET}`, {
        method: "DELETE",
        headers: headers(c.key, { "Content-Type": "application/json" }),
        body: JSON.stringify({ prefixes: paths.slice(i, i + 500) }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      logWarn("image delete failed", { count: paths.length, error: String(e) });
    }
  }
}
