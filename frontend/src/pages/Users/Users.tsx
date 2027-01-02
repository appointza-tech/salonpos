import { useMemo } from "react";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { UsersRolesSubnav } from "@/components/UsersRolesSubnav";
import { useAuth } from "@/hooks/useAuth";
import { roleByStoredValue, roleLabel } from "@/pages/Roles/default-roles";
import { permissionSummary } from "@/pages/Roles/permissions";
import { useCollection, type Row } from "@/store";
import { cleanEmail, cleanPassword } from "@/utils/credentials";
import { LoginHistoryPanel } from "@/pages/Users/LoginHistoryPanel";
import { formatSalonDateTime } from "@/pages/Book/salon-time";

const DUMMY_PASSWORD = "Welcome1";
const SUPER_ADMIN_ROLE = "SUPER_ADMIN";
const PRIOR_ROLE_KEY = "_priorRole";

const usersModule: ModuleDef = {
  key: "users",
  title: "Users & Roles",
  subtitle: "Access control across HQ and outlets.",
  idPrefix: "U-",
  fields: [
    { name: "name", label: "Name", table: true },
    { name: "email", label: "Email", table: true },
    { name: "phone", label: "Phone", table: true },
    { name: "password", label: "Password", type: "password" },
    {
      name: "role",
      label: "Role",
      type: "select",
      options: ["Owner", "Outlet Manager", "Stylist", "Receptionist", "Admin"],
      table: true,
      badge: true,
    },
    { name: "outlet", label: "Outlet", type: "select", options: ["All"], table: true },
    { name: "expenseApproverId", label: "Expense approver", type: "select", table: true },
    { name: "permissions", label: "Permissions", table: true, form: false },
    { name: "lastLogin", label: "Last login", table: true },
    {
      name: "status",
      label: "Status",
      type: "select",
      options: ["Active", "Suspended"],
      table: true,
      badge: true,
    },
  ],
};

function isSuperAdminRole(value: unknown) {
  const raw = String(value ?? "").trim();
  return (
    raw === SUPER_ADMIN_ROLE ||
    raw.toLowerCase() === "super admin" ||
    raw.toLowerCase() === "superadmin"
  );
}

export function Page() {
  const { user } = useAuth();
  const canAssignSuperAdmin = user?.role === "SUPER_ADMIN";
  const { rows: roles } = useCollection("roles", { refetchOnMount: true });
  const { rows: outlets } = useCollection("franchises", { refetchOnMount: true });
  const { rows: accounts } = useCollection("users", { refetchOnMount: true });
  const roleOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [];
    for (const role of roles) {
      const name = String(role["name"] ?? "").trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      options.push({ value: name, label: `${name} · ${String(role["code"] ?? "")}` });
    }
    if (canAssignSuperAdmin && !seen.has("super admin")) {
      options.unshift({ value: SUPER_ADMIN_ROLE, label: "Super Admin · platform" });
    }
    return options;
  }, [roles, canAssignSuperAdmin]);
  const outletOptions = outlets.map((o) => ({
    value: String(o["name"]),
    label: String(o["name"]),
  }));

  return (
    <div className="space-y-6">
      <UsersRolesSubnav />
      <LoginHistoryPanel orgWide title="Workspace login history" />
      <CrudPage
        module={{
          ...usersModule,
          subtitle: canAssignSuperAdmin
            ? "People who can sign in. Super Admin opens the platform console for all organisations and plans."
            : "People who can sign in. Admins can reset passwords; only Super Admin can assign the Super Admin role.",
        }}
        selectOptions={(field, row) => {
          if (field.name === "role") {
            // Keep Super Admin visible when Admin edits an existing Super Admin (password, etc.).
            if (
              !canAssignSuperAdmin &&
              row &&
              isSuperAdminRole(row[PRIOR_ROLE_KEY] ?? row["role"])
            ) {
              return [{ value: SUPER_ADMIN_ROLE, label: "Super Admin · platform" }];
            }
            return roleOptions;
          }
          if (field.name === "outlet") return outletOptions.length ? outletOptions : undefined;
          if (field.name === "expenseApproverId") {
            const currentId = String(row?.id ?? "");
            return [
              { value: "0", label: "Owner / Admin" },
              ...accounts
                .filter((account) => String(account["status"] ?? "Active") !== "Inactive")
                .filter((account) => String(account.id) !== currentId)
                .map((account) => ({
                  value: String(account.id),
                  label: String(account["name"] ?? account.id),
                })),
            ];
          }
          return undefined;
        }}
        displayValue={(field, row) => {
          if (field.name === "role") {
            if (isSuperAdminRole(row["role"])) return "Super Admin";
            return roleLabel(roles, row["role"]);
          }
          if (field.name === "expenseApproverId") {
            const id = String(row["expenseApproverId"] ?? "0");
            if (!id || id === "0") return "Owner / Admin";
            return String(accounts.find((account) => String(account.id) === id)?.["name"] ?? id);
          }
          if (field.name === "lastLogin") {
            const raw = String(row["lastLogin"] ?? "").trim();
            return raw ? formatSalonDateTime(raw) : "—";
          }
          if (field.name !== "permissions") return undefined;
          if (isSuperAdminRole(row["role"])) return "All organisations · manage plans";
          const role = roleByStoredValue(roles, row["role"]);
          return role ? permissionSummary(role) : String(row["permissions"] ?? "—");
        }}
        prepareNew={(row) => ({
          ...row,
          password: DUMMY_PASSWORD,
          expenseApproverId: 0,
          [PRIOR_ROLE_KEY]: "",
        })}
        prepareEdit={(row) => ({
          ...row,
          password: "",
          [PRIOR_ROLE_KEY]: row["role"],
          role: isSuperAdminRole(row["role"]) ? SUPER_ADMIN_ROLE : row["role"],
        })}
        validate={(row: Row, isNew) => {
          const phone = String(row["phone"] ?? "").replace(/\s+/g, "");
          const email = cleanEmail(String(row["email"] ?? ""));
          const password = cleanPassword(String(row["password"] ?? ""));
          if (!email && !phone) return "Enter an email or phone so this person can sign in";
          if (isNew && password.length < 6) return "Set a password of at least 6 characters";
          if (!isNew && password && password.length < 6)
            return "Password must be at least 6 characters";
          if (
            !isNew &&
            Number(row["expenseApproverId"] ?? 0) > 0 &&
            String(row["expenseApproverId"]) === String(row.id)
          ) {
            return "Pick a different user as the expense approver";
          }

          if (!canAssignSuperAdmin) {
            const nextIsSa = isSuperAdminRole(row["role"]);
            const wasSa = isSuperAdminRole(row[PRIOR_ROLE_KEY]);
            // Admins may edit password/details on an existing Super Admin, but cannot assign or remove the role.
            if (isNew && nextIsSa) return "Only a Super Admin can assign the Super Admin role";
            if (!isNew && nextIsSa && !wasSa)
              return "Only a Super Admin can assign the Super Admin role";
            if (!isNew && wasSa && !nextIsSa)
              return "Only a Super Admin can change the Super Admin role";
          }
          return null;
        }}
        prepareSave={(row) => {
          const { [PRIOR_ROLE_KEY]: _prior, ...rest } = row;
          if (
            isSuperAdminRole(rest["role"]) ||
            (!canAssignSuperAdmin && isSuperAdminRole(_prior))
          ) {
            return {
              ...rest,
              name: String(rest["name"] ?? "").trim(),
              phone: String(rest["phone"] ?? "").replace(/\s+/g, ""),
              email: cleanEmail(String(rest["email"] ?? "")),
              password: cleanPassword(String(rest["password"] ?? "")),
              role: SUPER_ADMIN_ROLE,
              permissions: "all",
              outlet: "All",
              locationId: 0,
              expenseApproverId: Number(rest["expenseApproverId"] ?? 0) || 0,
            };
          }
          const role = roleByStoredValue(roles, rest["role"]);
          const outletName = String(rest["outlet"] ?? "").trim();
          const outletMatch = outlets.find((o) => String(o["name"] ?? "").trim() === outletName);
          const locationId =
            Number(outletMatch?.["locationId"] || outletMatch?.id || rest["locationId"] || 0) || 0;
          return {
            ...rest,
            name: String(rest["name"] ?? "").trim(),
            phone: String(rest["phone"] ?? "").replace(/\s+/g, ""),
            email: cleanEmail(String(rest["email"] ?? "")),
            password: cleanPassword(String(rest["password"] ?? "")),
            role: role ? String(role["name"] ?? rest["role"] ?? "") : String(rest["role"] ?? ""),
            permissions: role ? permissionSummary(role) : String(rest["permissions"] ?? ""),
            locationId,
            outlet: outletName || String(outletMatch?.["name"] ?? rest["outlet"] ?? ""),
            expenseApproverId: Number(rest["expenseApproverId"] ?? 0) || 0,
          };
        }}
      />
    </div>
  );
}
