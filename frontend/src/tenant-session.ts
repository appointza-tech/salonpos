/** Organisation context persisted across refresh / reopen after login. */

export const TENANT_ORG_KEY = "krios-tenant-org-id";
export const TENANT_LOC_KEY = "krios-tenant-location-id";
export const TENANT_ORG_NAME_KEY = "krios-tenant-org-name";

export function readTenantStored(key: string): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(key) || sessionStorage.getItem(key) || "";
}

export function writeTenantStored(key: string, value: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, value);
  sessionStorage.setItem(key, value);
}

export function readStoredOrgId(): number {
  const n = Number(readTenantStored(TENANT_ORG_KEY) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Persist organisation from login so refresh / reopen keeps workspace context. */
export function persistTenantOrg(orgId: number, name?: string) {
  if (!(orgId > 0)) return;
  writeTenantStored(TENANT_ORG_KEY, String(orgId));
  const trimmed = String(name ?? "").trim();
  if (trimmed) writeTenantStored(TENANT_ORG_NAME_KEY, trimmed);
}

export function clearTenantSession() {
  if (typeof window === "undefined") return;
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem(TENANT_ORG_KEY);
    store.removeItem(TENANT_LOC_KEY);
    store.removeItem(TENANT_ORG_NAME_KEY);
  }
}
