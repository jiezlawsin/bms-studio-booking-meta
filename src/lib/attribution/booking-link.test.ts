import { describe, expect, it } from "vitest";
import { bookingLinkUrl, fillBookingLink, generateBookingRef, hasBookingLinkPlaceholder, normalizeRef } from "./booking-link";

describe("generateBookingRef", () => {
  it("makes 6 unambiguous characters", () => {
    const code = generateBookingRef((n) => Uint8Array.from({ length: n }, (_, i) => i * 37));
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
  });
  it("skips bytes that would bias the alphabet", () => {
    const bytes = [255, 250, 248, 0, 1, 2, 3, 4, 5];
    expect(generateBookingRef(() => Uint8Array.from(bytes))).toBe("ABCDEF");
  });
  it("is different for different randomness", () => {
    const a = generateBookingRef((n) => Uint8Array.from({ length: n }, () => 7));
    const b = generateBookingRef((n) => Uint8Array.from({ length: n }, () => 9));
    expect(a).not.toBe(b);
  });
});

describe("bookingLinkUrl", () => {
  it("sends the customer to /book with ?c=", () => {
    expect(bookingLinkUrl("https://www.aninagstudio.ph", "K7M2QX")).toBe("https://www.aninagstudio.ph/book?c=K7M2QX");
    expect(bookingLinkUrl("https://www.aninagstudio.ph/", "K7M2QX")).toBe("https://www.aninagstudio.ph/book?c=K7M2QX");
    expect(bookingLinkUrl(undefined, "K7M2QX")).toBe("https://www.aninagstudio.ph/book?c=K7M2QX");
    expect(bookingLinkUrl("https://www.aninagstudio.ph/book", "K7M2QX")).toBe("https://www.aninagstudio.ph/book?c=K7M2QX");
  });
});

describe("normalizeRef", () => {
  it("matches studio-booking's rules", () => {
    expect(normalizeRef(" k7m2qx ")).toBe("K7M2QX");
    expect(normalizeRef("ab")).toBeNull();
    expect(normalizeRef("K7M-2QX")).toBeNull();
    expect(normalizeRef(null)).toBeNull();
  });
});

describe("fillBookingLink", () => {
  it("fills the placeholder", () => {
    const body = "Book here: {booking_link}";
    expect(hasBookingLinkPlaceholder(body)).toBe(true);
    expect(fillBookingLink(body, "https://x.ph/?c=ABCDEF")).toBe("Book here: https://x.ph/?c=ABCDEF");
    expect(hasBookingLinkPlaceholder("Hi {first_name}")).toBe(false);
  });
});
