import { describe, expect, it } from "vitest";
import { orgMovements } from "@/pages/Pos/business/inventory-service";
import type { Row } from "@/store";

const movements: Row[] = [
  { id: 1, orgId: 9, locationId: 7, skuName: "Serum", type: "Adjustment" },
  { id: 2, orgId: 9, locationId: 8, skuName: "Oil", type: "Sale" },
  { id: 3, orgId: 9, locationId: 0, skuName: "Wax", type: "Purchase" },
  { id: 4, orgId: 2, locationId: 7, skuName: "Other org", type: "Sale" },
];

describe("orgMovements", () => {
  it("returns every org movement when the header is All locations", () => {
    const rows = orgMovements({ stockMovements: movements }, 9);
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it("keeps the selected outlet and unscoped rows", () => {
    const rows = orgMovements({ stockMovements: movements }, 9, 7);
    expect(rows.map((r) => r.id)).toEqual([1, 3]);
  });

  it("matches numeric org and location ids against string row values", () => {
    const rows = orgMovements(
      { stockMovements: [{ id: 5, orgId: "9", locationId: "7", type: "Sale" }] },
      9,
      "7",
    );
    expect(rows).toHaveLength(1);
  });
});
