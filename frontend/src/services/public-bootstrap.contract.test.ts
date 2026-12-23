import { describe, expect, it } from "vitest";
import { bootstrapToDb } from "@/services/public-salon.service";
import { isPublishedService, servicesAtOutlet } from "@/pages/Book/booking";

const sample = {
  orgId: 7,
  name: "Dazzler",
  slug: "dazzler",
  brandColor: "#000",
  logo: "",
  bookingRules: "{}",
  referralRules: "{}",
  billSettings: "{}",
  publicBookingShowPrizeWheel: "Yes",
  publicBookingShowScratchCard: "Yes",
  walkInRewardMode: "both",
  location: { id: 1, orgId: 7, locationId: 4, status: "Active", name: "Main" },
  locations: [{ id: 1, orgId: 7, locationId: 4, status: "Active", name: "Main", city: "Puducherry" }],
  services: [{ id: 1, locationId: 4, name: "Haircut", price: 200, duration: 30, category: "Hair", active: "Yes" }],
  staff: [{ id: 1, locationId: 4, name: "Alex", role: "Stylist", outlet: "Main", status: "Active", serviceIds: "1" }],
  shifts: [{ locationId: 4, staffId: 1, date: "2026-12-05", startTime: "09:00", endTime: "18:00", status: "Published" }],
  leaves: [],
  loyaltyPrograms: [
    {
      id: 1,
      locationId: 4,
      name: "Points",
      type: "Points",
      earnUnitRupees: 100,
      pointsPerUnit: 1,
      rupeesPerPoint: 1,
      minSpend: 500,
      tier: "Bronze",
      status: "Active",
    },
  ],
  qrOffers: [
    {
      id: 1,
      locationId: 4,
      title: "Welcome",
      offerType: "% off",
      eligibleSegment: "New customer",
      value: 10,
      status: "Active",
    },
  ],
  membershipPlans: [
    {
      id: 3,
      name: "Gold",
      price: 100,
      validityMonths: 12,
      benefits: "Benefits",
      includedMatch: "",
      includedLimit: 0,
      extraDiscountMatch: "",
      extraDiscountPct: 0,
      retailDiscountPct: 0,
      status: "Active",
    },
  ],
  appointments: [{ locationId: 4, staffId: 1, date: "2026-12-05", time: "10:00", duration: 60, status: "Booked" }],
  wheelSegments: [
    {
      id: 2,
      locationId: 4,
      label: "10% off",
      rewardTier: "Bronze",
      prizeType: "Percentage discount",
      prizeValue: 10,
      serviceId: 0,
      colorHex: "#f00",
      active: "Yes",
    },
  ],
  scratchPrizes: [],
};

describe("public bootstrap contract", () => {
  it("stamps orgId on locations for outlet filters", () => {
    const db = bootstrapToDb(sample);
    expect(db.locations?.length).toBe(1);
    expect(String(db.locations?.[0]?.orgId)).toBe("7");
    expect(String(db.locations?.[0]?.status)).toBe("Active");
    expect(Number(db.qrOffers?.[0]?.["value"])).toBe(10);
  });

  it("contains no audit fields or emails in nested rows", () => {
    const db = bootstrapToDb(sample);
    const blob = JSON.stringify(db);
    expect(blob.includes("@")).toBe(false);
    expect(blob.includes("createdby")).toBe(false);
    expect(blob.includes("updatedby")).toBe(false);
  });

  it("stamps orgId on catalogue rows for rowsAtLocation", () => {
    const withOrgWide = {
      ...sample,
      services: [
        { id: 1, locationId: 4, name: "Haircut", price: 200, duration: 30, category: "Hair", active: "Yes" },
        { id: 2, locationId: 0, name: "Org-wide", price: 50, duration: 15, category: "Hair", active: "Active" },
      ],
    };
    const db = bootstrapToDb(withOrgWide);
    for (const key of ["services", "staff", "wheelSegments"] as const) {
      for (const row of db[key] ?? []) {
        expect(String(row.orgId)).toBe("7");
      }
    }
    const atOutlet = servicesAtOutlet(db.services ?? [], 7, 4).filter(isPublishedService);
    expect(atOutlet.length).toBe(1);
    expect(String(atOutlet[0]?.["name"])).toBe("Haircut");
  });
});