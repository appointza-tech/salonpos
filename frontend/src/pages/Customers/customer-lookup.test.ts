import { describe, expect, it } from "vitest";
import {
  customersForOutlet,
  customerName,
  findCustomerByPhoneInOrg,
  hasDuplicatePhoneAtOutlet,
  normalizePhone,
} from "@/pages/Customers/customer-lookup";
import {
  FIXTURE_ORG_ID,
  FIXTURE_OUTLET_A,
  FIXTURE_OUTLET_B,
  FIXTURE_PHONE,
  fixtureCustomers,
} from "@/pages/Pos/business/business-fixtures";

describe("customer scoping (organisation-wide)", () => {
  it("normalizes phone to last 10 digits", () => {
    expect(normalizePhone("+91 98765-43210")).toBe(FIXTURE_PHONE);
  });

  it("lists all organisation customers at every outlet", () => {
    const atA = customersForOutlet(fixtureCustomers, FIXTURE_ORG_ID, FIXTURE_OUTLET_A);
    const atB = customersForOutlet(fixtureCustomers, FIXTURE_ORG_ID, FIXTURE_OUTLET_B);
    expect(atA.map((c) => c.id).sort()).toEqual(atB.map((c) => c.id).sort());
    expect(atA.length).toBeGreaterThanOrEqual(2);
  });

  it("same phone at two outlets resolves to one organisation customer", () => {
    const atA = findCustomerByPhoneInOrg(fixtureCustomers, FIXTURE_PHONE, FIXTURE_ORG_ID, FIXTURE_OUTLET_A);
    const atB = findCustomerByPhoneInOrg(fixtureCustomers, FIXTURE_PHONE, FIXTURE_ORG_ID, FIXTURE_OUTLET_B);
    expect(atA?.id).toBe(atB?.id);
    expect(atA?.orgId).toBe(FIXTURE_ORG_ID);
  });

  it("does not match customer from another organisation", () => {
    const match = findCustomerByPhoneInOrg(fixtureCustomers, FIXTURE_PHONE, 2);
    expect(match?.orgId).toBe(2);
    expect(match?.id).toBe(201);
  });

  it("customerName uses Deleted customer when row missing", () => {
    expect(customerName({ customers: fixtureCustomers }, 999)).toBe("Deleted customer");
    expect(customerName({ customers: fixtureCustomers }, 101)).toBe("Priya Sharma");
  });

  it("scopes lookup and duplicates to the outlet when sharing is separate", () => {
    const atA = findCustomerByPhoneInOrg(
      fixtureCustomers,
      FIXTURE_PHONE,
      FIXTURE_ORG_ID,
      FIXTURE_OUTLET_A,
      undefined,
      "separate",
    );
    const atB = findCustomerByPhoneInOrg(
      fixtureCustomers,
      FIXTURE_PHONE,
      FIXTURE_ORG_ID,
      FIXTURE_OUTLET_B,
      undefined,
      "separate",
    );
    expect(atA?.id).toBe(101);
    expect(atB?.id).toBe(102);
    expect(customersForOutlet(fixtureCustomers, FIXTURE_ORG_ID, FIXTURE_OUTLET_A, "separate").map((c) => c.id)).toEqual([
      101,
    ]);
  });

  it("detects duplicate phone within the organisation", () => {
    expect(
      hasDuplicatePhoneAtOutlet(fixtureCustomers, FIXTURE_PHONE, FIXTURE_ORG_ID, FIXTURE_OUTLET_A),
    ).toBe(true);
    expect(
      hasDuplicatePhoneAtOutlet(fixtureCustomers, FIXTURE_PHONE, FIXTURE_ORG_ID, FIXTURE_OUTLET_A, 101),
    ).toBe(true);
    expect(
      hasDuplicatePhoneAtOutlet(fixtureCustomers, "9000000000", FIXTURE_ORG_ID, FIXTURE_OUTLET_A),
    ).toBe(false);
  });
});
