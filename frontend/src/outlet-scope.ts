import type { SessionUser } from "@/auth";

/** Owner / Super Admin keep every outlet, including All outlets. */
export function canSwitchOutlets(user: Pick<SessionUser, "role" | "viewPaths"> | null | undefined) {
  if (!user) return false;
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") return true;
  return String(user.viewPaths ?? "").trim().toLowerCase() === "all" && user.role !== "STAFF" && user.role !== "STYLIST";
}

export function assignedOutletId(user: Pick<SessionUser, "locationId"> | null | undefined) {
  const id = Number(user?.locationId ?? 0);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

/** Receptionist, stylist, and other single-outlet staff stay on their assigned outlet. */
export function locksToAssignedOutlet(user: Pick<SessionUser, "role" | "locationId" | "viewPaths"> | null | undefined) {
  if (!user || canSwitchOutlets(user)) return false;
  return assignedOutletId(user) > 0;
}
