import { describe, expect, it } from "vitest";
import { formatSalonDateTime } from "@/pages/Book/salon-time";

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

  it("formats login history timestamps in IST", () => {
    expect(formatSalonDateTime("2026-12-30T18:40:58Z")).toBe("31 Dec 2026, 12:10 AM");
  });
});
