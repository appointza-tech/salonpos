import { useMemo } from "react";
import { useRouterState } from "@tanstack/react-router";
import { ROLE_NAV, useAuth, type Role, type SessionUser } from "@/auth";
import { PERMISSION_SCREENS as SCREEN_LIST } from "@/pages/Roles/permission-model";
import { withReceptionistExpenses } from "@/pages/Expenses/expense-approval";
import { useData, type Row } from "@/store";

export const PERMISSION_SCREENS = SCREEN_LIST;

export function splitPaths(value: string | number | undefined): "all" | string[] {
  const s = String(value ?? "").trim();
  if (s === "all") return "all";
  if (!s) return [];
  return [
    ...new Set(
      s
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ];
}

export function joinPaths(paths: string[], isAll: boolean) {
  return isAll ? "all" : paths.join(",");
}

export function hasPath(list: "all" | string[], path: string) {
  if (list === "all") return true;
  return list.some((allowed) => path === allowed || path.startsWith(`${allowed}/`));
}

export function permissionSummary(row: Row) {
  const view = splitPaths(row["view"]);
  const edit = splitPaths(row["edit"]);
  if (view === "all" && edit === "all") return "View & edit all screens";
  const v = view === "all" ? PERMISSION_SCREENS.length : view.length;
  const e = edit === "all" ? PERMISSION_SCREENS.length : edit.length;
  return `View ${v} · Edit ${e}`;
}

export function resolveWorkspaceRole(
  roles: Row[],
  users: Row[],
  user: SessionUser | null,
): Row | null {
  if (!user || user.role === "SUPER_ADMIN") return null;
  if (user.roleName) {
    const bySessionName = roles.find(
      (r) => String(r["name"]).toLowerCase() === user.roleName!.trim().toLowerCase(),
    );
    if (bySessionName) return bySessionName;
  }
  const email = user.email.trim().toLowerCase();
  const account = users.find(
    (u) =>
      String(u["email"] ?? "")
        .trim()
        .toLowerCase() === email,
  );
  const byName = account
    ? roles.find(
        (r) => String(r["name"]).toLowerCase() === String(account["role"] ?? "").toLowerCase(),
      )
    : null;
  if (byName) return byName;
  const byCode = roles.filter((r) => String(r["code"]) === user.role);
  if (byCode.length === 1) return byCode[0];
  const receptionist = byCode.find((r) => String(r["name"]).toLowerCase() === "receptionist");
  if (receptionist) return receptionist;
  return byCode[0] ?? null;
}

export function fallbackNav(role: Role): string[] | "all" {
  return ROLE_NAV[role] ?? [];
}

export function usePermissions() {
  const { user } = useAuth();
  const { db } = useData();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const roleRow = useMemo(
    () => resolveWorkspaceRole(db["roles"] ?? [], db["users"] ?? [], user),
    [db, user],
  );

  const roleName = String(roleRow?.["name"] ?? user?.roleName ?? "");
  const view = withReceptionistExpenses(
    roleName,
    roleRow
      ? splitPaths(roleRow["view"])
      : user?.viewPaths
        ? splitPaths(user.viewPaths)
        : user
          ? fallbackNav(user.role)
          : "all",
  );
  const edit = withReceptionistExpenses(
    roleName,
    roleRow
      ? splitPaths(roleRow["edit"])
      : user?.editPaths
        ? splitPaths(user.editPaths)
        : user?.role === "STYLIST"
          ? ["/appointments"]
          : view,
  );

  return {
    roleRow,
    canView: (path: string) => hasPath(view, path),
    canEdit: (path: string) => hasPath(edit, path),
    allowedNav: view,
    canEditHere: hasPath(edit, pathname),
    canViewHere: hasPath(view, pathname),
  };
}
