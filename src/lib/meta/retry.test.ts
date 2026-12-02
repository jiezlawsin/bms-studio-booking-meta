import { MAX_ATTEMPTS, nextAttemptAt, nextAttemptDelayMs } from "./retry";

describe("retry policy", () => {
  it("backs off 1, 5, 15, 60 minutes", () => {
    expect([1, 2, 3, 4].map((n) => nextAttemptDelayMs(n)! / 60_000)).toEqual([1, 5, 15, 60]);
  });
  it("gives up after MAX_ATTEMPTS", () => {
    expect(nextAttemptDelayMs(MAX_ATTEMPTS)).toBeNull();
    expect(nextAttemptAt(MAX_ATTEMPTS)).toBeNull();
  });
  it("computes the next attempt time from now", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    expect(nextAttemptAt(1, now)?.toISOString()).toBe("2026-12-02T00:01:00.000Z");
  });
});
