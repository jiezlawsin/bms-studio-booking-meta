// Sends a signed fake webhook to a running dev server, for local testing only.
// Usage: node scripts/send-test-webhook.mjs <payload.json> [url]
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const [file, url = "http://localhost:3100/api/webhooks/meta"] = process.argv.slice(2);
const secret = process.env.META_APP_SECRET;
if (!file || !secret) {
  console.error("Usage: META_APP_SECRET=... node scripts/send-test-webhook.mjs <payload.json> [url]");
  process.exit(1);
}
const body = readFileSync(file, "utf8");
const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig }, body });
console.log(res.status, await res.text());
