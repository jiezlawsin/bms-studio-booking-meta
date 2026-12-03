import { describe, expect, it } from "vitest";
import { RETENTION_DAYS, retentionCutoff } from "./retention";

describe("retentionCutoff", () => {
  it("is 90 days before now", () => {
    expect(RETENTION_DAYS).toBe(90);
    expect(retentionCutoff(new Date("2026-12-03T00:00:00Z")).toISOString()).toBe("2026-09-04T00:00:00.000Z");
  });
});
