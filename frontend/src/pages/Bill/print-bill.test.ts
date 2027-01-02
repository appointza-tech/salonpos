import { describe, expect, it } from "vitest";
import { defaultBillSettings } from "@/pages/Settings/bill-settings";
import {
  buildReceiptHtml,
  checkoutDiscountLines,
  discountLinesFromInvoice,
  invoiceLineBase,
  linesFromInvoice,
} from "@/pages/Bill/print-bill";
import type { Row } from "@/store";

describe("printed bill discounts", () => {
  it("rebuilds pre-discount line amounts from stored unit prices", () => {
    const row = {
      id: 12,
      items: "Haircut x1 @500, Oil x2 @100",
      subtotal: 700,
      discount: 50,
      total: 650,
    } as Row;
    const lines = linesFromInvoice(row, 0);
    expect(lines).toEqual([
      { name: "Haircut", qty: 1, gstRate: 0, amount: 500 },
      { name: "Oil", qty: 2, gstRate: 0, amount: 200 },
    ]);
  });

  it("allocates invoice subtotal, not the post-discount total, when prices are missing", () => {
    const row = {
      id: 13,
      items: "Hair Ironing x1, Kids Haircut x1",
      subtotal: 520,
      discount: 20,
      total: 500,
      gstRate: 0,
    } as Row;
    const lines = linesFromInvoice(row, 0);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(520);
    expect(lines[0]?.name).toBe("Hair Ironing");
  });

  it("lists each applied discount from the invoice", () => {
    const row = {
      id: 14,
      discount: 50,
      membershipDiscount: 20,
      rewardDiscount: 10,
      couponDiscount: 15,
      pointsValue: 5,
    } as Row;
    expect(discountLinesFromInvoice(row)).toEqual([
      { label: "Discount", amount: 50 },
      { label: "Membership", amount: 20 },
      { label: "Rewards", amount: 10 },
      { label: "Coupon", amount: 15 },
      { label: "Points redeemed", amount: 5 },
    ]);
  });

  it("prints the typed POS discount even when coupon lines only have a code", () => {
    const lines = checkoutDiscountLines(
      {
        membershipDiscount: 0,
        otherDiscount: 0,
        rewardDiscount: 0,
        couponDiscount: 25,
        couponLines: [{ code: "SAVE25", title: "Save 25", amount: 25 }],
        loyaltyValue: 0,
      },
      { id: 15, discount: 0 } as Row,
      40,
    );
    expect(lines).toEqual([
      { label: "Discount", amount: 40 },
      { label: "Save 25", amount: 25 },
    ]);
  });

  it("shows applied discounts and the reduced payable total on the receipt", () => {
    const html = buildReceiptHtml({
      settings: defaultBillSettings(),
      salonName: "Krios",
      billNo: "INV12",
      date: "25/12/2026",
      lines: [{ name: "Haircut", qty: 1, gstRate: 0, amount: 500 }],
      discountLines: [{ label: "Discount", amount: 50 }],
      cashReceived: 450,
    });
    expect(html).toContain("Discount");
    expect(html).toContain("-50.00");
    expect(html).toContain("500.00");
    expect(html).toContain("450.00");
  });

  it("does not print GST as a discount on a GST-included bill with no stored discount", () => {
    const row = {
      id: 55,
      items: "Haircut x1 @105",
      subtotal: 105,
      tax: 5,
      total: 105,
      gstRate: 5,
    } as Row;
    expect(discountLinesFromInvoice(row, true)).toEqual([]);
    expect(invoiceLineBase(row, true)).toBe(105);
  });
});
