import { describe, expect, it } from "vitest";
import {
  effectiveOutletGstRate,
  franchiseGst,
  outletChargesGst,
  outletPricesIncludeGst,
  mergeFranchiseGstin,
  defaultBillSettings,
} from "@/pages/Settings/bill-settings";
import { withOutletContactFallback } from "@/pages/Settings/bill-contact";

describe("GST only when GSTIN is set", () => {
  it("charges no GST without a GSTIN", () => {
    const gst = franchiseGst([{ locationId: 10, gstin: "", gstRate: 18, pricesIncludeGst: 0 }], 10);
    expect(gst.gstRate).toBe(0);
    expect(gst.pricesIncludeGst).toBe(false);
    const settings = mergeFranchiseGstin(defaultBillSettings(), [{ locationId: 10, gstin: "" }], 10);
    expect(outletChargesGst(settings)).toBe(false);
    expect(effectiveOutletGstRate(settings)).toBe(0);
    expect(outletPricesIncludeGst(settings)).toBe(false);
  });

  it("uses 5% included GST when GSTIN is present", () => {
    const gst = franchiseGst(
      [{ locationId: 10, gstin: "29abcde1234f1z5", gstRate: 18, pricesIncludeGst: 0 }],
      10,
    );
    expect(gst.gstin).toBe("29ABCDE1234F1Z5");
    expect(gst.gstRate).toBe(5);
    expect(gst.pricesIncludeGst).toBe(true);
    const settings = mergeFranchiseGstin(
      defaultBillSettings(),
      [{ locationId: 10, gstin: "29ABCDE1234F1Z5" }],
      10,
    );
    expect(outletChargesGst(settings)).toBe(true);
    expect(effectiveOutletGstRate(settings)).toBe(5);
    expect(outletPricesIncludeGst(settings)).toBe(true);
  });
});

describe("bill contact fallback", () => {
  it("fills blank bill fields from the outlet record", () => {
    const next = withOutletContactFallback(defaultBillSettings(), {
      franchises: [
        {
          locationId: 10,
          address: "12 MG Road",
          city: "Bengaluru",
          state: "KA",
          pincode: "560001",
          phone: "9876543210",
        },
      ],
      locations: [{ locationId: 10, email: "salon@example.com" }],
      locationId: 10,
    });
    expect(next.address).toBe("12 MG Road");
    expect(next.city).toBe("Bengaluru");
    expect(next.state).toBe("KA");
    expect(next.pincode).toBe("560001");
    expect(next.phone).toBe("9876543210");
    expect(next.email).toBe("salon@example.com");
  });
});
