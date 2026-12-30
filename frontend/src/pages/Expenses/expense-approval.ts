export function needsExpenseApproval(roleName: string | undefined) {
  const value = String(roleName ?? "")
    .trim()
    .toLowerCase();
  return value === "outlet manager" || value === "receptionist";
}

export function isExpenseOwnerOrAdmin(roleName: string | undefined, roleCode?: string) {
  const name = String(roleName ?? "")
    .trim()
    .toLowerCase();
  const code = String(roleCode ?? "")
    .trim()
    .toUpperCase();
  return (
    name === "owner" ||
    name === "admin" ||
    name === "super admin" ||
    code === "ADMIN" ||
    code === "SUPER_ADMIN"
  );
}

export function canDecideExpense(input: {
  actorId: number;
  actorRoleName?: string | undefined;
  actorRoleCode?: string | undefined;
  creatorId: number;
  creatorApproverId: number;
}) {
  if (!(input.actorId > 0)) return false;
  if (isExpenseOwnerOrAdmin(input.actorRoleName, input.actorRoleCode)) return true;
  if (input.creatorId > 0 && input.actorId === input.creatorId) return false;
  return input.creatorApproverId > 0 && input.actorId === input.creatorApproverId;
}

export function withReceptionistExpenses(roleName: string | undefined, paths: "all" | string[]) {
  if (paths === "all") return paths;
  if (
    String(roleName ?? "")
      .trim()
      .toLowerCase() !== "receptionist"
  )
    return paths;
  return paths.includes("/expenses") ? paths : [...paths, "/expenses"];
}
