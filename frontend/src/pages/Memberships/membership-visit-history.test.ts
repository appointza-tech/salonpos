import { describe, expect, it } from "vitest";
import {
  buildMembershipVisitHistory,
  membershipPlanBenefitLabel,
} from "@/pages/Memberships/membership-visit-history";
import { includedUsed } from "@/pages/Memberships/membership";
import type { Row } from "@/store";

const plans: Row[] = [{ id: 6, orgId: 4, name: "QA Test Membership", includedMatch: "", includedLimit: 0, extraDiscountPct: 10 }];
const memberships: Row[] = [{ id: 6316, orgId: 4, customerId: 52, planId: 6, plan: "QA Test Membership" }];
const customers: Row[] = [{ id: 52, orgId: 4, name: "QA Test RefF" }];

describe("membership visit history", () => {
  it("lists past bills with a membership benefit that were never recorded", () => {
    const invoices: Row[] = [
      { id: 55, orgId: 4, customerId: 52, membershipId: 6316, date: "2026-12-29", items: "Membership · QA Test Membership x1 @100", membershipDiscount: 0, status: "Paid" },
      { id: 56, orgId: 4, customerId: 52, membershipId: 6316, date: "2026-12-29", items: "Hair Ironing x1 @400", membershipDiscount: 40, status: "Paid", invoiceNo: "INV-56" },
    ];
    const rows = buildMembershipVisitHistory({ usage: [], invoices, memberships, plans, customers });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerName: "QA Test RefF",
      planName: "QA Test Membership",
      invoiceNo: "INV-56",
      type: "Discount",
      benefitAmount: 40,
    });
  });

  it("does not duplicate a bill that already has recorded usage", () => {
    const invoices: Row[] = [{ id: 60, customerId: 52, membershipId: 6316, date: "2026-12-30", items: "Hair Ironing x1 @400", membershipDiscount: 40, status: "Paid" }];
    const usage: Row[] = [{ id: 1, customerId: 52, membershipId: 6316, invoiceId: 60, serviceName: "Hair Ironing", quantity: 1, type: "Discount", benefitAmount: 40, usedOn: "2026-12-30", status: "Active" }];
    const rows = buildMembershipVisitHistory({ usage, invoices, memberships, plans, customers });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.services).toBe("1× Hair Ironing");
  });

  it("discount rows do not count as free visits", () => {
    const usage: Row[] = [
      { membershipId: 6316, type: "Discount", quantity: 1 },
      { membershipId: 6316, type: "Included", quantity: 2 },
    ];
    expect(includedUsed(usage, "6316")).toBe(2);
  });

  it("describes discount-only plans by their discount", () => {
    expect(membershipPlanBenefitLabel(plans[0])).toBe("10% off selected services");
    expect(membershipPlanBenefitLabel({ includedMatch: "Haircut", includedLimit: 0 })).toBe("Unlimited free services");
    expect(membershipPlanBenefitLabel({ includedMatch: "Haircut", includedLimit: 3, extraDiscountPct: 5 })).toBe("3 free visits · 5% off selected services");
  });
});
