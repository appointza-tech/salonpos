import { describe, expect, it } from "vitest";
import { collectionKeysForPath } from "@/route-collections";

describe("collectionKeysForPath", () => {
  it("loads invoices and customers on /invoices", () => {
    expect(collectionKeysForPath("/invoices")).toEqual(["invoices", "customers"]);
    expect(collectionKeysForPath("/invoices/")).toEqual(["invoices", "customers"]);
  });

  it("loads franchises on /franchises (Outlets)", () => {
    expect(collectionKeysForPath("/franchises")).toEqual(["franchises"]);
  });

  it("loads customers for appointment booking and membership enrolment", () => {
    expect(collectionKeysForPath("/appointments")).toContain("customers");
    expect(collectionKeysForPath("/memberships")).toContain("customers");
  });

  it("loads the ledgers that were written by POS but missing on screen", () => {
    expect(collectionKeysForPath("/loyalty/ledger")).toContain("loyaltyTransactions");
    expect(collectionKeysForPath("/inventory")).toContain("stockMovements");
    expect(collectionKeysForPath("/commissions")).toContain("commissions");
    expect(collectionKeysForPath("/reports")).toContain("commissions");
    expect(collectionKeysForPath("/reports")).toContain("expenses");
    expect(collectionKeysForPath("/customers/55")).toEqual(
      expect.arrayContaining(["invoices", "loyaltyTransactions", "qrCheckins", "appointments"]),
    );
  });

  it("loads roles for the users screen, not only /roles", () => {
    expect(collectionKeysForPath("/users")).toContain("roles");
  });

  it("loads payroll inputs on direct /payroll open, including commissions", () => {
    expect(collectionKeysForPath("/payroll")).toEqual(
      expect.arrayContaining(["commissions", "staff", "attendance", "leaves", "shifts", "payroll"]),
    );
  });
});