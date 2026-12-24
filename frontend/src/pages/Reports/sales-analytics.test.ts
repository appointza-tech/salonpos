import { describe, expect, it } from "vitest";
import {
  allocateByLineValue,
  expensesByCategory,
  invoiceNetRevenueExGst,
  paidInvoices,
  parseInvoiceItems,
  revenueByServices,
  scopedCommissions,
  scopedExpenses,
  summarizeProfit,
} from "@/pages/Reports/sales-analytics";
import type { Row } from "@/store";

describe("paidInvoices location scope", () => {
  const range = { start: "2026-12-01", end: "2026-12-31", label: "This month" };
  const invoices = [
    { id: 1, status: "Paid", orgId: 4, locationId: 4, date: "2026-12-12", total: 614 },
  ] as Row[];

  it("keeps an invoice when the outlet id is a number", () => {
    expect(paidInvoices(invoices, range, 4, 4)).toHaveLength(1);
  });

  it("keeps an invoice when the outlet id is a string", () => {
    expect(paidInvoices(invoices, range, "4", "4")).toHaveLength(1);
  });
});

describe("revenueByServices", () => {
  it("splits a bill in proportion to line value instead of evenly", () => {
    const invoices = [
      { id: 34, status: "Paid", total: 614, items: "Hair Ironing x1, Kids Haircut x1" },
    ] as Row[];
    const commissions = [
      { invoiceId: 34, item: "Hair Ironing", baseAmount: 400 },
      { invoiceId: 34, item: "Kids Haircut", baseAmount: 120 },
    ] as Row[];
    const rows = revenueByServices(invoices, commissions, []);
    const ironing = rows.find((r) => r.name === "Hair Ironing");
    const kids = rows.find((r) => r.name === "Kids Haircut");
    expect(ironing?.revenue).toBe(472);
    expect(kids?.revenue).toBe(142);
    expect((ironing?.revenue ?? 0) + (kids?.revenue ?? 0)).toBe(614);
  });

  it("reads an explicit @price from the items string", () => {
    expect(parseInvoiceItems("Hair Ironing x1 @400, Kids Haircut x1 @120")).toEqual([
      { name: "Hair Ironing", qty: 1, lineValue: 400 },
      { name: "Kids Haircut", qty: 1, lineValue: 120 },
    ]);
    expect(allocateByLineValue(520, [400, 120])).toEqual([400, 120]);
  });
});

describe("profit formula", () => {
  const range = { start: "2026-12-01", end: "2026-12-31", label: "This month" };

  it("uses net revenue ex-GST minus expenses minus staff commissions", () => {
    const invoices = [
      { id: 1, total: 630, tax: 30 },
      { id: 2, total: 210, tax: 10 },
    ] as Row[];
    const expenses = [{ id: 9, amount: 120, category: "Rent" }] as Row[];
    const commissions = [{ id: 3, amount: 60 }] as Row[];
    expect(invoiceNetRevenueExGst(invoices[0]!)).toBe(600);
    expect(summarizeProfit(invoices, expenses, commissions)).toEqual({
      collectedRevenue: 840,
      tax: 40,
      netRevenue: 800,
      expenses: 120,
      staffCommissions: 60,
      netProfit: 620,
    });
  });

  it("scopes expenses and commissions by outlet, date, and rejected status", () => {
    const expenses = [
      { id: 1, orgId: 4, locationId: 4, date: "2026-12-12", amount: 50, status: "Approved", category: "Rent" },
      { id: 2, orgId: 4, locationId: 5, date: "2026-12-12", amount: 80, status: "Approved", category: "Utilities" },
      { id: 3, orgId: 4, locationId: 4, date: "2026-12-12", amount: 20, status: "Rejected", category: "Other" },
      { id: 4, orgId: 4, locationId: 4, date: "2026-11-01", amount: 10, status: "Approved", category: "Rent" },
    ] as Row[];
    const commissions = [
      { id: 1, orgId: 4, locationId: 4, date: "2026-12-12", amount: 15, status: "Open" },
      { id: 2, orgId: 4, locationId: 5, date: "2026-12-12", amount: 9, status: "Open" },
    ] as Row[];
    expect(scopedExpenses(expenses, range, 4, 4)).toHaveLength(1);
    expect(scopedCommissions(commissions, range, 4, 4)).toHaveLength(1);
    expect(expensesByCategory(scopedExpenses(expenses, range, 4, "all"))).toEqual([
      { name: "Utilities", amount: 80, count: 1 },
      { name: "Rent", amount: 50, count: 1 },
    ]);
  });
});
