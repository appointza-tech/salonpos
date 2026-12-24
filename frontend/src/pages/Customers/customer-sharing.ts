import type { Row } from "@/store";

export type CustomerSharingMode = "shared" | "separate";

export function normalizeCustomerSharing(raw: unknown): CustomerSharingMode {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (value === "separate" || value === "outlet" || value === "per-outlet" || value === "separate per outlet") {
    return "separate";
  }
  return "shared";
}

export function customerSharingOf(orgRow: Row | undefined | null): CustomerSharingMode {
  return normalizeCustomerSharing(orgRow?.["customerSharing"]);
}

export function customersAreSeparate(orgRow: Row | undefined | null) {
  return customerSharingOf(orgRow) === "separate";
}
