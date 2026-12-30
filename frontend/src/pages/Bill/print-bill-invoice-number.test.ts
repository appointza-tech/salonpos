import { describe, expect, it } from "vitest";
import {
  invoiceNumberOf,
  invoiceReferenceNumber,
  loyaltyInvoiceReference,
  reprintInvoiceNumber,
  resolveInvoiceNumber,
} from "@/pages/Invoices/invoice-number";
import { buildReceiptHtml } from "@/pages/Bill/print-bill";
import { defaultBillSettings } from "@/pages/Settings/bill-settings";

describe("POS and receipt invoice number display", () => {
  const stored = { id: 58, invoiceNo: "AI12/26-27/0001" };

  it("uses the stored number returned by the sale", () => {
    expect(resolveInvoiceNumber(stored, [])).toBe("AI12/26-27/0001");
  });

  it("falls back to the old prefix-id display when the stored number is empty", () => {
    expect(invoiceNumberOf({ id: 58, invoiceNo: "" })).toBe("INV-58");
    expect(invoiceNumberOf({ id: 58, invoiceNo: "   " }, "BL")).toBe("BL-58");
    expect(invoiceNumberOf({ id: 58, invoiceNo: null }, "BL")).toBe("BL-58");
    expect(resolveInvoiceNumber({ id: 58 }, [], "BL")).toBe("BL-58");
  });

  it("uses the loaded invoice when the current row has no number", () => {
    expect(resolveInvoiceNumber({ id: "58", invoiceNo: "" }, [stored])).toBe("AI12/26-27/0001");
  });

  it("prints the stored number on the receipt and falls back for old bills", () => {
    const base = {
      settings: { ...defaultBillSettings(), invoicePrefix: "BL" },
      salonName: "Krios",
      date: "29/12/2026",
      lines: [{ name: "Beard Shave", qty: 1, gstRate: 0, amount: 100 }],
      invoiceId: 58,
    };
    const html = buildReceiptHtml({ ...base, billNo: "INV-58", invoiceNo: stored.invoiceNo });
    expect(html).toContain("Bill No: AI12/26-27/0001");
    expect(html).not.toContain("Bill No: INV-58");

    expect(buildReceiptHtml({ ...base, billNo: "", invoiceNo: "" })).toContain("Bill No: BL-58");
    expect(buildReceiptHtml({ ...base, billNo: "BL-58" })).toContain("Bill No: BL-58");
  });

  it("corrects an old POS snapshot on reprint", () => {
    expect(reprintInvoiceNumber("58", "INV-58", [stored])).toBe("AI12/26-27/0001");
    expect(reprintInvoiceNumber("58", "BL-58", [{ id: 58, invoiceNo: "" }])).toBe("BL-58");
    expect(reprintInvoiceNumber("58", "", [], "BL")).toBe("BL-58");
  });

  it("shows invoice references without changing unrelated loyalty references", () => {
    expect(invoiceReferenceNumber([stored], 58)).toBe("AI12/26-27/0001");
    expect(invoiceReferenceNumber([stored], 12)).toBe("INV-12");
    expect(invoiceReferenceNumber([stored], "", "—")).toBe("—");
    expect(loyaltyInvoiceReference([stored], { source: "invoice", invoiceId: 58 }, 58)).toBe("AI12/26-27/0001");
    expect(loyaltyInvoiceReference([stored], { source: "checkin", invoiceId: 58 }, 58)).toBe("58");
  });
});
