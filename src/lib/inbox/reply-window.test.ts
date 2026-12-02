import { isTransientSendError, nextSendAttemptAt, replyMode, sendApiFields } from "./reply-window";

const now = new Date("2026-12-02T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("replyMode", () => {
  it("is closed when the customer never wrote", () => {
    expect(replyMode(null, now)).toEqual({ kind: "closed" });
  });

  it("is standard within 24 hours and ends 24h after the customer's message", () => {
    const m = replyMode(hoursAgo(23), now);
    expect(m.kind).toBe("standard");
    expect(m.kind !== "closed" && m.endsAt.toISOString()).toBe("2026-12-02T13:00:00.000Z");
  });

  it("switches to human agent at exactly 24 hours", () => {
    expect(replyMode(hoursAgo(24), now).kind).toBe("human_agent");
  });

  it("stays human agent until 7 days, then closes", () => {
    expect(replyMode(hoursAgo(7 * 24 - 1), now).kind).toBe("human_agent");
    expect(replyMode(hoursAgo(7 * 24), now).kind).toBe("closed");
  });

  it("accepts ISO strings", () => {
    expect(replyMode(hoursAgo(1).toISOString(), now).kind).toBe("standard");
  });
});

describe("sendApiFields", () => {
  it("maps modes to Send API fields", () => {
    expect(sendApiFields(replyMode(hoursAgo(1), now))).toEqual({ messaging_type: "RESPONSE" });
    expect(sendApiFields(replyMode(hoursAgo(30), now))).toEqual({ messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
    expect(sendApiFields({ kind: "closed" })).toBeNull();
  });
});

describe("send retries", () => {
  it("retries network, 5xx and throttling but not request errors", () => {
    expect(isTransientSendError(0)).toBe(true);
    expect(isTransientSendError(503)).toBe(true);
    expect(isTransientSendError(400, 613)).toBe(true);
    expect(isTransientSendError(400, 10)).toBe(false); // outside window / permission
    expect(isTransientSendError(400, 551)).toBe(false); // user unavailable
    expect(isTransientSendError(400, 190)).toBe(false); // bad token
  });

  it("schedules 1 min then 5 min, then stops", () => {
    expect(nextSendAttemptAt(1, now)?.toISOString()).toBe("2026-12-02T12:01:00.000Z");
    expect(nextSendAttemptAt(2, now)?.toISOString()).toBe("2026-12-02T12:05:00.000Z");
    expect(nextSendAttemptAt(3, now)).toBeNull();
  });
});
