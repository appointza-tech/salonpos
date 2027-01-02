import type { EntityId } from "@/ids";
import type { Row } from "@/store";

function appointmentDate(row: Row) {
  return String(row["date"] ?? "").slice(0, 10);
}

function appointmentTime(row: Row) {
  return String(row["time"] ?? "");
}

/** Open bookings for the salon calendar day, optionally limited to one outlet. */
export function todaysSchedule(
  appointments: Row[],
  today: string,
  locationId?: EntityId | "all" | null,
): Row[] {
  const scoped =
    locationId != null && String(locationId) !== "" && String(locationId) !== "all"
      ? appointments.filter((a) => String(a["locationId"] ?? "") === String(locationId))
      : appointments;
  return scoped
    .filter((a) => a["status"] === "Confirmed" || a["status"] === "Pending")
    .filter((a) => appointmentDate(a) === today)
    .slice()
    .sort((a, b) => appointmentTime(a).localeCompare(appointmentTime(b)));
}
