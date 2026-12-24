import { describe, expect, it } from "vitest";
import { firstPermittedPath, workspaceHomePath } from "@/session";

describe("role home redirect", () => {
  it("sends super admin to the platform console", () => {
    expect(workspaceHomePath("SUPER_ADMIN", "all")).toBe("/platform");
  });

  it("keeps dashboard when the role can view it", () => {
    expect(workspaceHomePath("STAFF", "/dashboard,/pos")).toBe("/dashboard");
    expect(firstPermittedPath("all")).toBe("/dashboard");
  });

  it("uses the first permitted screen when dashboard is removed", () => {
    expect(workspaceHomePath("STAFF", "/pos,/appointments")).toBe("/pos");
    expect(firstPermittedPath("/appointments,/customers")).toBe("/appointments");
  });
});
