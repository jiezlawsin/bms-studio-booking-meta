import { createHmac } from "node:crypto";
import { parseSignedRequest, verifyMetaSignature, verifySubscription } from "./signature";

const secret = "test-app-secret";
const body = JSON.stringify({ object: "page", entry: [] });
const sign = (b: string, s = secret) => "sha256=" + createHmac("sha256", s).update(b).digest("hex");

describe("verifyMetaSignature", () => {
  it("accepts a correct signature", () => {
    expect(verifyMetaSignature(body, sign(body), secret)).toBe(true);
  });
  it("accepts an upper-case hex digest", () => {
    expect(verifyMetaSignature(body, sign(body).toUpperCase().replace("SHA256", "sha256"), secret)).toBe(true);
  });
  it("rejects a body that was changed after signing", () => {
    expect(verifyMetaSignature(body + " ", sign(body), secret)).toBe(false);
  });
  it("rejects a signature made with another secret", () => {
    expect(verifyMetaSignature(body, sign(body, "other"), secret)).toBe(false);
  });
  it("rejects missing, malformed or sha1 headers", () => {
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=xyz", secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=" + "a".repeat(40), secret)).toBe(false);
  });
  it("rejects everything when no secret is configured", () => {
    expect(verifyMetaSignature(body, sign(body, ""), "")).toBe(false);
  });
});

describe("verifySubscription", () => {
  const params = (o: Record<string, string>) => new URLSearchParams(o);
  it("returns the challenge for a matching token", () => {
    expect(verifySubscription(params({ "hub.mode": "subscribe", "hub.verify_token": "t", "hub.challenge": "123" }), "t")).toBe("123");
  });
  it("rejects a wrong token, wrong mode or missing challenge", () => {
    expect(verifySubscription(params({ "hub.mode": "subscribe", "hub.verify_token": "x", "hub.challenge": "1" }), "t")).toBeNull();
    expect(verifySubscription(params({ "hub.mode": "other", "hub.verify_token": "t", "hub.challenge": "1" }), "t")).toBeNull();
    expect(verifySubscription(params({ "hub.mode": "subscribe", "hub.verify_token": "t" }), "t")).toBeNull();
    expect(verifySubscription(params({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" }), "")).toBeNull();
  });
});

describe("parseSignedRequest", () => {
  const secret = "app-secret";
  const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const make = (payload: object, key = secret) => {
    const p = b64url(Buffer.from(JSON.stringify(payload)));
    const sig = b64url(createHmac("sha256", key).update(p).digest());
    return `${sig}.${p}`;
  };

  it("returns the payload for a correctly signed request", () => {
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA256", issued_at: 1, user_id: "123" }), secret)).toMatchObject({ user_id: "123" });
  });

  it("rejects a wrong secret, tampering and junk", () => {
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1" }, "other"), secret)).toBeNull();
    const good = make({ algorithm: "HMAC-SHA256", user_id: "1" });
    const tampered = good.split(".")[0] + "." + b64url(Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "2" })));
    expect(parseSignedRequest(tampered, secret)).toBeNull();
    expect(parseSignedRequest("nope", secret)).toBeNull();
    expect(parseSignedRequest(null, secret)).toBeNull();
    expect(parseSignedRequest(good, "")).toBeNull();
  });

  it("rejects other algorithms", () => {
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA1", user_id: "1" }), secret)).toBeNull();
  });
});
