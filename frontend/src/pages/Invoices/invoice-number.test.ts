import { describe, expect, it } from "vitest";
import {
  buildInvoiceNumber,
  invoiceNumberById,
  invoiceNumberOf,
  nextInvoiceNumbers,
  normalizeOutletInvoicePrefix,
  outletInvoicePrefixError,
  splitInvoiceCode,
} from "@/pages/Invoices/invoice-number";

describe("invoice numbering", () => {
  it("starts after the last invoice number used", () => {
    expect(nextInvoiceNumbers("abc123", 3)).toEqual(["ABC124", "ABC125", "ABC126"]);
    expect(nextInvoiceNumbers("ABC009")).toEqual(["ABC010", "ABC011"]);
    expect(nextInvoiceNumbers("ABC999")).toEqual(["ABC1000", "ABC1001"]);
  });

  it("uses four digits when there is no trailing number", () => {
    expect(nextInvoiceNumbers("AI")).toEqual(["AI0001", "AI0002"]);
    expect(splitInvoiceCode("AI12")).toEqual({ text: "AI", last: 12n, width: 2 });
    expect(buildInvoiceNumber("DZ-1/", 7)).toBe("DZ-1/0007");
  });

  it("validates the last invoice number used", () => {
    expect(outletInvoicePrefixError("")).toBeNull();
    expect(outletInvoicePrefixError("dz")).toBeNull();
    expect(outletInvoicePrefixError("DZ-1/")).toBeNull();
    expect(outletInvoicePrefixError("ABC123")).toBeNull();
    expect(outletInvoicePrefixError("ABCDEFGHIJKL1234")).toBeNull();
    expect(outletInvoicePrefixError("ABCDEFGHIJKLM1234")).not.toBeNull();
    expect(outletInvoicePrefixError("ABCDEFGHIJKLM")).not.toBeNull();
    expect(outletInvoicePrefixError("ABCDEFGHIJKLM999")).not.toBeNull();
    expect(outletInvoicePrefixError("ABC2147483647")).not.toBeNull();
    expect(outletInvoicePrefixError("DZ 1")).not.toBeNull();
    expect(outletInvoicePrefixError("DZ_1")).not.toBeNull();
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
