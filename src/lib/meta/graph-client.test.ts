import { isRetryable, maxUsagePercent } from "./graph-client";

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

describe("isRetryable", () => {
  it("retries server errors, 429 and throttle codes", () => {
    expect(isRetryable(500)).toBe(true);
    expect(isRetryable(429)).toBe(true);
    expect(isRetryable(400, 4)).toBe(true);
    expect(isRetryable(400, 80004)).toBe(true);
    expect(isRetryable(400, 2)).toBe(true);
  });
  it("does not retry permission, token or validation errors", () => {
    expect(isRetryable(400, 100)).toBe(false); // invalid parameter
    expect(isRetryable(401, 190)).toBe(false); // invalid token
    expect(isRetryable(403, 10)).toBe(false); // permission
    expect(isRetryable(400, 551)).toBe(false); // user unavailable
  });
});

describe("maxUsagePercent", () => {
  it("reads the highest value across usage headers", () => {
    expect(maxUsagePercent(headers({ "x-app-usage": JSON.stringify({ call_count: 12, total_cputime: 3, total_time: 40 }) }))).toBe(40);
    expect(
      maxUsagePercent(headers({ "x-business-use-case-usage": JSON.stringify({ "123": [{ type: "ads_insights", call_count: 5, total_cputime: 81, total_time: 9 }] }) }))
    ).toBe(81);
  });
  it("is 0 without headers or with malformed JSON", () => {
    expect(maxUsagePercent(headers({}))).toBe(0);
    expect(maxUsagePercent(headers({ "x-app-usage": "{oops" }))).toBe(0);
  });
});
