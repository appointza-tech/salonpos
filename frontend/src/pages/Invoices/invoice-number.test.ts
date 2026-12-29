
import { describe, expect, it } from "vitest";
import {
  buildInvoiceNumber,
  indianFinancialYear,
  invoiceNumberById,
  invoiceNumberOf,
  normalizeOutletInvoicePrefix,
  outletInvoicePrefixError,
} from "@/pages/Invoices/invoice-number";

describe("invoice numbering", () => {
  it("formats the Indian financial year (Apr-Mar)", () => {
    expect(indianFinancialYear(new Date(2026, 11, 29))).toBe("26-27");
    expect(indianFinancialYear(new Date(2027, 2, 31))).toBe("26-27");
    expect(indianFinancialYear(new Date(2027, 3, 1))).toBe("27-28");
    expect(indianFinancialYear(new Date(2099, 5, 1))).toBe("99-00");
  });

  it("builds PREFIX/FY/seq padded to 4 digits within 16 chars", () => {
    expect(buildInvoiceNumber("dz", "26-27", 1)).toBe("DZ/26-27/0001");
    expect(buildInvoiceNumber("DZ1", "26-27", 12345)).toBe("DZ1/26-27/12345");
    expect(buildInvoiceNumber("ABCDE", "26-27", 1).length).toBeLessThanOrEqual(16);
  });

  it("validates outlet prefixes", () => {
    expect(outletInvoicePrefixError("")).toBeNull();
    expect(outletInvoicePrefixError("dz")).toBeNull();
    expect(outletInvoicePrefixError("DZ-1/")).toBeNull();
    expect(outletInvoicePrefixError("DZ 1")).not.toBeNull();
    expect(outletInvoicePrefixError("ABCDEF")).not.toBeNull();
    expect(normalizeOutletInvoicePrefix(" dz ")).toBe("DZ");
  });

  it("prefers the stored invoice number and falls back for old invoices", () => {
    expect(invoiceNumberOf({ id: 70, invoiceNo: "DZ/26-27/0001" })).toBe("DZ/26-27/0001");
    expect(invoiceNumberOf({ id: 55 })).toBe("INV-55");
    expect(invoiceNumberOf({ id: 55, invoiceNo: "" }, "BL")).toBe("BL-55");
    expect(invoiceNumberOf({ id: 71, invoiceNo: "INV-71" }, "BL")).toBe("BL-71");
  });

  it("looks up stored numbers by invoice id", () => {
    const invoices = [{ id: 70, invoiceNo: "DZ/26-27/0001" }, { id: 30 }];
    expect(invoiceNumberById(invoices, "70")).toBe("DZ/26-27/0001");
    expect(invoiceNumberById(invoices, 30)).toBe("INV-30");
    expect(invoiceNumberById(invoices, 99)).toBe("INV-99");
  });
});
