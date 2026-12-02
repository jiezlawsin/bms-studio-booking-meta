import { INBOX_PERMISSIONS, resolveInboxPermissions } from "./permissions";

describe("resolveInboxPermissions", () => {
  it("gives the owner (integrations admin) every inbox permission", () => {
    expect(resolveInboxPermissions(["settings.manage_integrations", "bookings.view"])).toEqual([...INBOX_PERMISSIONS]);
  });
  it("passes through explicitly granted inbox keys only", () => {
    expect(resolveInboxPermissions(["inbox.view", "inbox.reply", "bookings.view"])).toEqual(["inbox.view", "inbox.reply"]);
  });
  it("gives nothing to roles without inbox keys", () => {
    expect(resolveInboxPermissions(["bookings.view", "calendar.view"])).toEqual([]);
  });
});
