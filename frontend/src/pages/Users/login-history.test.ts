import { describe, expect, it } from "vitest";

function orgWideHistory(role: string | undefined) {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

describe("login history visibility", () => {
  it("lets owner-level workspace roles review the organisation log", () => {
    expect(orgWideHistory("ADMIN")).toBe(true);
    expect(orgWideHistory("SUPER_ADMIN")).toBe(true);
  });

  it("keeps staff on their own sign-in rows", () => {
    expect(orgWideHistory("STAFF")).toBe(false);
    expect(orgWideHistory("STYLIST")).toBe(false);
  });
});
