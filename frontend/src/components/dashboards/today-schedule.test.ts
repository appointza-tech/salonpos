import { describe, expect, it } from "vitest";
import { todaysSchedule } from "@/components/dashboards/today-schedule";
import type { Row } from "@/store";

describe("todaysSchedule", () => {
  const rows = [
    { id: 28, date: "2026-12-13", time: "13:00", status: "Confirmed", locationId: 4, customer: "Old" },
    { id: 40, date: "2027-01-02", time: "11:00", status: "Pending", locationId: 4, customer: "Today A" },
    { id: 41, date: "2027-01-02", time: "10:00", status: "Confirmed", locationId: 5, customer: "Other outlet" },
    { id: 42, date: "2027-01-02", time: "15:00", status: "Cancelled", locationId: 4, customer: "Cancelled" },
  ] as Row[];

  it("keeps only today's open bookings for the selected outlet", () => {
    const list = todaysSchedule(rows, "2027-01-02", 4);
    expect(list.map((r) => r.id)).toEqual([40]);
  });

  it("does not list a December booking as today", () => {
    expect(todaysSchedule(rows, "2027-01-02", "all").some((r) => r.id === 28)).toBe(false);
  });
});
