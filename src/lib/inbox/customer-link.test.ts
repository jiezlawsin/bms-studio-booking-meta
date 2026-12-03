import { LinkCustomerBody, normalizeEmail, phoneKey, searchTerms } from "./customer-link";

describe("phoneKey", () => {
  it("compares Philippine numbers in any format on the last 10 digits", () => {
    expect(phoneKey("+63 917 123 4567")).toBe("9171234567");
    expect(phoneKey("0917-123-4567")).toBe("9171234567");
    expect(phoneKey("9171234567")).toBe("9171234567");
  });
  it("ignores fragments too short to be a number", () => {
    expect(phoneKey("123")).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Maria@Example.COM ")).toBe("maria@example.com");
    expect(normalizeEmail(" ")).toBeNull();
  });
});

describe("searchTerms", () => {
  it("needs two characters", () => {
    expect(searchTerms(" a ")).toBeNull();
  });
  it("detects phone searches", () => {
    expect(searchTerms("0917 123 4567")).toEqual({ text: "0917 123 4567", phone: "9171234567" });
    expect(searchTerms("maria")).toEqual({ text: "maria", phone: null });
    expect(searchTerms("ANS-1234")).toEqual({ text: "ANS-1234", phone: null });
  });
});

describe("LinkCustomerBody", () => {
  it("accepts and normalises an email and phone", () => {
    expect(LinkCustomerBody.parse({ customerEmail: " Maria@Example.com ", customerPhone: "0917 123 4567" })).toEqual({
      customerEmail: "maria@example.com",
      customerPhone: "0917 123 4567",
    });
  });
  it("clears a field with an empty string", () => {
    expect(LinkCustomerBody.parse({ customerEmail: "" })).toEqual({ customerEmail: null });
  });
  it("rejects bad values and empty bodies", () => {
    expect(LinkCustomerBody.safeParse({ customerEmail: "nope" }).success).toBe(false);
    expect(LinkCustomerBody.safeParse({ customerPhone: "12" }).success).toBe(false);
    expect(LinkCustomerBody.safeParse({}).success).toBe(false);
  });
});
