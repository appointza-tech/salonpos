import { describe, expect, it } from "vitest";
import { countInvoiceServiceNames, rankFrequentServices } from "@/pages/Pos/frequent-services";

const outlet = [
  { id: 1, name: "Haircut", locationId: 1, active: "Yes" },
  { id: 2, name: "Color", locationId: 1, active: "Yes" },
  { id: 3, name: "Spa", locationId: 1, active: "Yes" },
  { id: 4, name: "Facial", locationId: 1, active: "Yes" },
];

describe("POS frequent services", () => {
  it("puts pins first, then frequency", () => {
    const counts = countInvoiceServiceNames([
      "Haircut x2 @500, Color x1 @1200",
      "Haircut x1 @500",
      "Spa x1 @800",
    ]);
    const ranked = rankFrequentServices({
      outletServices: outlet,
      pinnedIds: [4],
      outletCounts: counts,
      orgCounts: counts,
    });
    expect(ranked.map((r) => r.serviceId)).toEqual(["4", "1", "2", "3"]);
    expect(ranked[0]?.pinned).toBe(true);
    expect(ranked[1]?.count).toBe(3);
  });

  it("falls back to org-wide counts, then newest services", () => {
    const orgCounts = countInvoiceServiceNames(["Color x4 @1200, Haircut x1 @500"]);
    const orgFallback = rankFrequentServices({
      outletServices: outlet.slice(0, 2),
      orgServices: outlet,
      pinnedIds: [],
      outletCounts: new Map(),
      orgCounts,
    });
    expect(orgFallback.map((r) => r.serviceId)).toEqual(["2", "1"]);

    const newest = rankFrequentServices({
      outletServices: outlet.slice(0, 2),
      pinnedIds: [],
      outletCounts: new Map(),
      orgCounts: new Map(),
      limit: 2,
    });
    expect(newest.map((r) => r.serviceId)).toEqual(["2", "1"]);
  });
});
