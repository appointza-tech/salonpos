import { describe, expect, it } from "vitest";
import type { Row } from "@/store";
import {
  changeMembershipPlanOutlet,
  membershipPlanServices,
  retainMembershipPlanServices,
} from "@/pages/Memberships/membership-plan-services";
import { applyMembershipBenefits } from "@/pages/Memberships/membership";

const services: Row[] = [
  { id: 1, orgId: 1, locationId: 10, name: "Hair Ironing", active: "Yes" },
  { id: 2, orgId: 1, locationId: 10, name: "Beard Shave", active: "Yes" },
  { id: 3, orgId: 1, locationId: 20, name: "Hair Ironing", active: "Yes" },
  { id: 4, orgId: 1, locationId: 20, name: "Facial", active: "Yes" },
  { id: 5, orgId: 2, locationId: 20, name: "Other org service", active: "Yes" },
  { id: 6, orgId: 1, locationId: 0, name: "Unassigned", active: "Yes" },
];

describe("membership plan services by outlet", () => {
  it("lists only services of the selected organisation and outlet", () => {
    expect(
      membershipPlanServices(services, { id: 1, orgId: 1, locationId: 10 }, 1).map((s) => s.id),
    ).toEqual([1, 2]);
    expect(
      membershipPlanServices(services, { id: 1, orgId: 1, locationId: "20" }, 1).map((s) => s.id),
    ).toEqual([3, 4]);
    expect(membershipPlanServices(services, { id: 1, orgId: 1, locationId: 30 }, 1)).toEqual([]);
    expect(membershipPlanServices(services, { id: 1, orgId: 1, locationId: "" }, 1)).toEqual([]);
    expect(membershipPlanServices(services, { id: 1, orgId: 2, locationId: 20 }, 1)).toEqual([]);
  });

  it("drops free and discounted services from the previous outlet, including same-named services", () => {
    const plan: Row = {
      id: 1,
      orgId: 1,
      locationId: 20,
      includedMatch: "1, 4",
      extraDiscountMatch: "2, 3, 5",
    };
    expect(changeMembershipPlanOutlet(plan, services, 1)).toEqual({
      id: 1,
      orgId: 1,
      locationId: 20,
      includedMatch: "4",
      extraDiscountMatch: "3",
    });
  });

  it("resolves legacy names the same way as POS and preserves unchanged values", () => {
    const first: Row = { id: 1, orgId: 1, locationId: 10 };
    const second: Row = { id: 1, orgId: 1, locationId: 20 };
    expect(retainMembershipPlanServices("Hair Ironing, Facial", services, second, 1)).toBe(
      "Facial",
    );
    expect(retainMembershipPlanServices("1,Beard Shave", services, first, 1)).toBe("1,Beard Shave");
    expect(retainMembershipPlanServices("", services, first, 1)).toBe("");
  });

  it("applies the POS discount to the selected outlet's service id only", () => {
    const plan: Row = {
      id: 9,
      orgId: 1,
      locationId: 20,
      name: "QA Test Membership",
      includedMatch: "",
      extraDiscountMatch: "3",
      extraDiscountPct: 10,
    };
    const member: Row = {
      id: 8,
      planId: 9,
      status: "Active",
      startDate: "2020-01-01",
      endDate: "2099-12-31",
    };
    const here = applyMembershipBenefits(
      member,
      [{ id: "3", kind: "service", name: "Hair Ironing", price: 400, qty: 1 }],
      services,
      [plan],
    );
    const elsewhere = applyMembershipBenefits(
      member,
      [{ id: "1", kind: "service", name: "Hair Ironing", price: 400, qty: 1 }],
      services,
      [plan],
    );
    expect(here.amount).toBe(40);
    expect(elsewhere.amount).toBe(0);
  });
});
