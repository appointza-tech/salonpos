import type { Row } from "@/store";
import { franchiseForOutlet, type BillSettings } from "@/pages/Settings/bill-settings";

function filled(value: unknown) {
  return String(value ?? "").trim();
}

/** Fill blank bill contact fields from the outlet / location record. */
export function withOutletContactFallback(
  settings: BillSettings,
  opts: {
    franchises?: Row[];
    locations?: Row[];
    locationId?: string | number | null;
  },
): BillSettings {
  const lid = String(opts.locationId ?? "").trim();
  const franchise = franchiseForOutlet(opts.franchises, lid);
  const location = (opts.locations ?? []).find((row) => String(row["locationId"] ?? row.id) === lid);
  const pick = (current: string, ...fallbacks: unknown[]) => {
    if (filled(current)) return filled(current);
    for (const value of fallbacks) {
      const next = filled(value);
      if (next) return next;
    }
    return "";
  };
  return {
    ...settings,
    address: pick(settings.address, franchise?.["address"], location?.["address"]),
    city: pick(settings.city, franchise?.["city"], location?.["city"]),
    state: pick(settings.state, franchise?.["state"], location?.["state"]),
    pincode: pick(settings.pincode, franchise?.["pincode"], location?.["pincode"]),
    phone: pick(settings.phone, franchise?.["phone"], location?.["phone"]),
    email: pick(settings.email, location?.["email"]),
  };
}
