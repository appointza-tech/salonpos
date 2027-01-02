import { describe, expect, it } from "vitest";
import { parseExpenseImportTable } from "@/pages/Expenses/expense-import";

const outlets = [
  { name: "Anna Nagar", locationId: 10 },
  { name: "T Nagar", locationId: 11 },
];

describe("expense import", () => {
  it("accepts a valid row and defaults payment to Cash", () => {
    const result = parseExpenseImportTable(
      [
        ["Date", "Category", "Amount", "Outlet", "Vendor/Paid to"],
        ["01/04/2026", "Rent", "25000", "Anna Nagar", "Landlord"],
      ],
      { orgId: 1, outlets, defaultOutlet: outlets[0]!, lockOutlet: false },
    );
    expect(result.error).toBeNull();
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.status).toBe("ready");
    expect(result.rows[0]?.payload?.date).toBe("2026-04-01");
    expect(result.rows[0]?.payload?.payment).toBe("Cash");
    expect(result.rows[0]?.payload?.locationId).toBe(10);
  });

  it("flags bad dates, amounts, categories and outlets", () => {
    const result = parseExpenseImportTable(
      [
        ["Date", "Category", "Amount", "Outlet"],
        ["not-a-date", "Rent", "100", "Anna Nagar"],
        ["2026-04-01", "Snacks", "100", "Anna Nagar"],
        ["2026-04-01", "Rent", "0", "Anna Nagar"],
        ["2026-04-01", "Rent", "100", "Unknown Mall"],
      ],
      { orgId: 1, outlets, defaultOutlet: outlets[0]!, lockOutlet: false },
    );
    expect(result.rows.map((r) => r.reason)).toEqual([
      "Bad date",
      "Unknown category",
      "Amount must be greater than zero",
      "Unknown outlet",
    ]);
  });
});
