import type { EntityId } from "@/ids";
import {
  CUSTOMER_COOKIE,
  CUSTOMER_STORAGE_KEY,
  WORKSPACE_COOKIE,
  WORKSPACE_STORAGE_KEY,
  readPersistedJson,
  writePersistedJson,
} from "@/persist-auth";
import { clearTenantSession } from "@/tenant-session";
import { authTokenStore } from "@/utils/auth-token.util";

/** Workspace login session — shared by auth + tenant without circular imports. */

export const WORKSPACE_SESSION_KEY = WORKSPACE_STORAGE_KEY;
export const WORKSPACE_SESSION_EVENT = "workspace-session-changed";
export const CUSTOMER_SESSION_KEY = CUSTOMER_STORAGE_KEY;
export const CUSTOMER_SESSION_EVENT = "customer-session-changed";

export type WorkspaceRole = "SUPER_ADMIN" | "ADMIN" | "STAFF" | "STYLIST";

export type WorkspaceSession = {
  id: EntityId;
  orgId: EntityId | null;
  name: string;
  email: string;
  phone: string;
  role: WorkspaceRole;
  language?: string;
  staffId?: EntityId;
  locationId?: EntityId;
  /** Named role such as Receptionist. `role` stays the login code. */
  roleName?: string;
  /** Screen paths from the role row, or "all". */
  viewPaths?: string;
  editPaths?: string;
};

export type StoredCustomerSession = { userId?: number; name: string; phone: string; since: string };

export function readWorkspaceSession(): WorkspaceSession | null {
  const session = readPersistedJson<WorkspaceSession>(WORKSPACE_SESSION_KEY, WORKSPACE_COOKIE);
  if (!session?.email || !session.role) return null;
  return session;
}

export function writeWorkspaceSession(session: WorkspaceSession | null) {
  writePersistedJson(WORKSPACE_SESSION_KEY, WORKSPACE_COOKIE, session);
  dispatchWorkspaceSessionChange();
}

export function dispatchWorkspaceSessionChange() {
  window.dispatchEvent(new Event(WORKSPACE_SESSION_EVENT));
}

/** Clear tokens + org + workspace session (e.g. 401 / org missing). AuthProvider listens and drops user. */
export function forceWorkspaceSignOut() {
  authTokenStore.clear();
  clearTenantSession();
  writeWorkspaceSession(null);
}

export function readCustomerSession(): StoredCustomerSession | null {
  const session = readPersistedJson<StoredCustomerSession>(CUSTOMER_SESSION_KEY, CUSTOMER_COOKIE);
  if (!session?.phone || !session.name) return null;
  return session;
}

export function writeCustomerSession(session: StoredCustomerSession | null) {
  writePersistedJson(CUSTOMER_SESSION_KEY, CUSTOMER_COOKIE, session);
  window.dispatchEvent(new Event(CUSTOMER_SESSION_EVENT));
}

export function normalizeWorkspaceRole(raw: unknown): WorkspaceRole {
  const code = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (code === "SUPER_ADMIN" || code === "SUPERADMIN") return "SUPER_ADMIN";
  if (code === "ADMIN" || code === "OWNER") return "ADMIN";
  if (code === "STYLIST") return "STYLIST";
  if (code === "STAFF" || code === "OUTLET_MANAGER" || code === "RECEPTIONIST") return "STAFF";
  return "STAFF";
}

export function firstPermittedPath(viewPaths: string | undefined): string {
  const raw = String(viewPaths ?? "").trim();
  if (!raw || raw.toLowerCase() === "all") return "/dashboard";
  const paths = [...new Set(raw.split(",").map((p) => p.trim()).filter(Boolean))];
  if (paths.includes("/dashboard")) return "/dashboard";
  return paths[0] || "/dashboard";
}

export function workspaceHomePath(
  role: string | undefined,
  viewPaths?: string,
): string {
  if (normalizeWorkspaceRole(role) === "SUPER_ADMIN") return "/platform";
  return firstPermittedPath(viewPaths);
}
