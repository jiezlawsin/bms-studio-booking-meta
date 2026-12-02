import { classifySender, isHumanResponse } from "./sender";

describe("classifySender", () => {
  it("customer messages", () => expect(classifySender({ isEcho: false }, "1", [])).toBe("customer"));
  it("our own app's echoes are staff", () => expect(classifySender({ isEcho: true, appId: "1" }, "1", [])).toBe("staff"));
  it("configured automation app ids are automated", () =>
    expect(classifySender({ isEcho: true, appId: "77" }, "1", ["77"])).toBe("automated"));
  it("any other echo is a Business Suite reply", () => {
    expect(classifySender({ isEcho: true, appId: "263902037430900" }, "1", [])).toBe("business_suite");
    expect(classifySender({ isEcho: true }, "1", [])).toBe("business_suite");
  });
  it("only staff and Business Suite replies count as human responses", () => {
    expect(["customer", "staff", "business_suite", "automated"].map((k) => isHumanResponse(k as never))).toEqual([false, true, true, false]);
  });
});
