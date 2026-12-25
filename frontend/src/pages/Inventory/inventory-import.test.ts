import { describe, expect, it } from "vitest";
import {
  findInventoryImportHeaderRow,
  mapInventoryImportHeaders,
  parseInventoryImportTable,
} from "@/pages/Inventory/inventory-import";

const outlets = [
  { name: "Anna Nagar", locationId: 10 },
  { name: "T Nagar", locationId: 11 },
];

const vendors = [{ id: 7, name: "Salon Supply Co" }];

describe("inventory import", () => {
  it("maps header aliases", () => {
    expect(
      mapInventoryImportHeaders(["Product Name", "Qty", "Selling Price", "Supplier"]),
    ).toMatchObject({
      name: 0,
      openingQty: 1,
      sellPrice: 2,
      vendor: 3,
    });
    expect(findInventoryImportHeaderRow([["Salon export"], ["Name", "Opening qty"]])).toBe(1);
  });

  it("requires a name and skips the same product at the outlet", () => {
    const result = parseInventoryImportTable(
      [
        ["Name", "Outlet", "Opening qty"],
        ["", "Anna Nagar", "2"],
        ["Argan Hair Oil", "Anna Nagar", "12"],
        ["Keratin Mask", "Anna Nagar", "5"],
        ["Keratin Mask", "Anna Nagar", "1"],
      ],
      {
        orgId: 1,
        outlets,
        defaultOutlet: outlets[0]!,
        lockOutlet: false,
        existing: [{ id: 3, orgId: 1, locationId: 10, name: "Argan Hair Oil" }],
        vendors,
      },
    );
    expect(result.error).toBeNull();
    expect(result.rows.map((row) => row.status)).toEqual([
      "invalid",
      "duplicate",
      "ready",
      "duplicate",
    ]);
    expect(result.rows[2]?.payload?.openingQty).toBe(5);
    expect(result.rows[2]?.payload?.stock).toBe(0);
    expect(result.rows[2]?.payload?.locationId).toBe(10);
  });

  it("uses the default outlet and allows the same name at another outlet", () => {
    const result = parseInventoryImportTable(
      [
        ["Name", "Category", "Outlet", "Expiry", "Vendor"],
        ["Argan Hair Oil", "back bar", "T Nagar", "31/12/2027", "Salon Supply Co"],
      ],
      {
        orgId: 1,
        outlets,
        defaultOutlet: outlets[0]!,
        lockOutlet: false,
        existing: [{ id: 3, orgId: 1, locationId: 10, name: "Argan Hair Oil" }],
        vendors,
      },
    );
    expect(result.rows[0]?.status).toBe("ready");
    expect(result.rows[0]?.payload?.category).toBe("Back-bar");
    expect(result.rows[0]?.payload?.locationId).toBe(11);
    expect(result.rows[0]?.payload?.expiry).toBe("2027-12-31");
    expect(result.rows[0]?.payload?.vendorId).toBe(7);
  });

  it("rejects unknown category, vendor, and fractional opening qty", () => {
    const result = parseInventoryImportTable(
      [
        ["Name", "Category", "Opening qty", "Vendor"],
        ["Oil", "Spa", "1", ""],
        ["Mask", "Retail", "1.5", ""],
        ["Serum", "Retail", "2", "Unknown Vendor"],
      ],
      {
        orgId: 1,
        outlets,
        defaultOutlet: outlets[0]!,
        lockOutlet: false,
        existing: [],
        vendors,
      },
    );
    expect(result.rows.map((row) => row.status)).toEqual(["invalid", "invalid", "invalid"]);
  });
});
