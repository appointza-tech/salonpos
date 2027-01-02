import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { useAuth } from "@/hooks/useAuth";
import { skuName, useStockService } from "@/pages/Inventory/stock";
import { canDecideExpense, needsExpenseApproval } from "@/pages/Expenses/expense-approval";
import { useCollection, useData, type Row } from "@/store";
import { salonToday } from "@/pages/Book/salon-time";
import { useTenant } from "@/tenant";
import { ExpenseImportDialog } from "@/pages/Expenses/ExpenseImportDialog";
import { locksToAssignedOutlet } from "@/outlet-scope";
import { Button } from "@/components/ui/button";
import { useState } from "react";

const title = "Expenses";
const description =
  "Approved product purchases post a Purchase movement. Other categories never touch stock.";
const NONE = "__none__";

function todayIso() {
  return salonToday();
}

function isNewExpense(row: Row) {
  const id = Number(row.id);
  return !Number.isFinite(id) || id <= 0;
}

const expensesModule: ModuleDef = {
  key: "expenses",
  title: "Expenses",
  subtitle: "Outlet spend with approval workflow.",
  idPrefix: "EXP-",
  fields: [
    {
      name: "category",
      label: "Category",
      type: "select",
      options: ["Rent", "Utilities", "Purchase", "Marketing", "Maintenance", "Salary", "Other"],
      table: true,
    },
    { name: "vendor", label: "Vendor (legacy)", table: true },
    { name: "vendorId", label: "Vendor", table: true },
    { name: "outlet", label: "Outlet", type: "select", options: ["All"], table: true },
    { name: "date", label: "Date", type: "date", table: true },
    { name: "amount", label: "Amount", type: "number", money: true, table: true },
    {
      name: "payment",
      label: "Payment mode",
      type: "select",
      options: ["Cash", "Card", "UPI", "Bank Transfer"],
    },
    {
      name: "status",
      label: "Status",
      type: "select",
      options: ["Pending", "Approved", "Rejected"],
      table: true,
      badge: true,
    },
    { name: "approver", label: "Approved by" },
    { name: "notes", label: "Notes", type: "textarea" },
    { name: "skuId", label: "Product SKU", table: true, form: false },
    { name: "quantity", label: "Qty received", type: "number", table: true, form: false },
    { name: "stockPosted", label: "Posted to stock", form: false },
  ],
};

export function Page() {
  const stock = useStockService();
  const { user } = useAuth();
  const { org, location, locationId, orgId } = useTenant();
  const { reloadCollections } = useData();
  const { rows: accounts } = useCollection("users");
  const actorId = Number(user?.id) || 0;
  const raisesForApproval = needsExpenseApproval(user?.roleName);
  const [importOpen, setImportOpen] = useState(false);
  const outlets = org.locations.map((l) => ({ locationId: Number(l.locationId) || 0, name: l.name }));
  const defaultOutlet =
    outlets.find((l) => String(l.locationId) === String(locationId === "all" ? location?.locationId : locationId)) ??
    outlets[0] ??
    null;

  function creatorOf(row: Row) {
    const creatorId = Number(row["createdby"]) || 0;
    return accounts.find((account) => Number(account.id) === creatorId);
  }

  function actorCanDecide(row: Row, isNew: boolean) {
    if (isNew) return !raisesForApproval;
    const creator = creatorOf(row);
    if (
      canDecideExpense({
        actorId,
        actorRoleName: user?.roleName,
        actorRoleCode: user?.role,
        creatorId: Number(row["createdby"]) || 0,
        creatorApproverId: Number(creator?.["expenseApproverId"] ?? 0) || 0,
      })
    ) {
      return true;
    }
    const assigned = String(row["approver"] ?? "")
      .trim()
      .toLowerCase();
    const actorName = String(user?.name ?? "")
      .trim()
      .toLowerCase();
    return Boolean(
      assigned &&
      actorName &&
      assigned === actorName &&
      String(row["createdby"] ?? "") !== String(actorId),
    );
  }

  return (
    <div className="space-y-6">
      <ExpenseImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        orgId={Number(orgId) || 0}
        outlets={outlets}
        defaultOutlet={defaultOutlet}
        lockOutlet={locksToAssignedOutlet(user)}
        onImported={async () => {
          await reloadCollections(["expenses"]);
        }}
      />
      <CrudPage
        module={expensesModule}
        extraToolbar={() => (
          <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            Import Excel
          </Button>
        )}
        inlineEditable={expensesModule.fields
          .filter((field) => field.table && field.name !== "status" && field.name !== "approver")
          .map((field) => field.name)}
        displayValue={(field, row) => {
          if (field.name === "skuId")
            return row["skuId"] ? `${skuName(stock.skus, row["skuId"])} (${row["skuId"]})` : "—";
          return undefined;
        }}
        prepareNew={(row: Row) => ({
          ...row,
          date: String(row["date"] ?? "") || todayIso(),
          status: "Pending",
          payment: String(row["payment"] ?? "") || "Cash",
          approver: "",
        })}
        renderFormField={(field, editing) => {
          const isNew = isNewExpense(editing);
          if (actorCanDecide(editing, isNew)) return undefined;
          if (field.name === "status") {
            return (
              <div>
                <Label className="mb-1.5">Status</Label>
                <Input
                  readOnly
                  className="bg-muted"
                  value={String(editing["status"] || "Pending")}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  This expense is sent for approval. The assigned approver, Owner, or Admin can
                  approve it.
                </p>
              </div>
            );
          }
          if (field.name === "approver") {
            return (
              <div>
                <Label className="mb-1.5">Approver</Label>
                <Input
                  readOnly
                  className="bg-muted"
                  value={String(editing["approver"] || "Assigned on save")}
                />
              </div>
            );
          }
          return undefined;
        }}
        extraFields={({ editing, setEditing }) => {
          if (String(editing["category"]) !== "Purchase") return null;
          const skuId = String(editing["skuId"] ?? "");
          return (
            <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5">Product / SKU</Label>
                <Select
                  value={skuId || NONE}
                  onValueChange={(v) =>
                    setEditing({ ...editing, skuId: v === NONE ? "" : v, sku: v === NONE ? "" : v })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select SKU" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not a stock purchase</SelectItem>
                    {stock.skus.map((s) => (
                      <SelectItem key={String(s.id)} value={String(s.id)}>
                        {String(s["name"])} · {String(s.id)} · {stock.remaining(String(s.id))}{" "}
                        remaining
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="exp-qty" className="mb-1.5">
                  Quantity received
                </Label>
                <Input
                  id="exp-qty"
                  type="number"
                  min={0}
                  value={Number(editing["quantity"] ?? 0)}
                  onChange={(e) => setEditing({ ...editing, quantity: Number(e.target.value) })}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Approve once to add this qty. Approving again will not receive stock twice.
                </p>
              </div>
            </div>
          );
        }}
        validate={(row) => {
          if (!String(row["category"] ?? "").trim()) return "Pick a category.";
          if (!(Number(row["amount"]) > 0)) return "Enter an amount greater than zero.";
          if (String(row["category"]) !== "Purchase" || String(row["status"]) !== "Approved")
            return null;
          if (String(row["stockPosted"]) === "Yes") return null;
          if (!row["skuId"]) return "Pick the product this purchase received";
          if (Number(row["quantity"] ?? 0) <= 0) return "Enter quantity received";
          return null;
        }}
        prepareSave={(row) => {
          const isNew = isNewExpense(row);
          if (actorCanDecide(row, isNew)) {
            const status = String(row["status"] ?? "Pending");
            if (status === "Approved" || status === "Rejected") {
              return { ...row, status, approver: String(user?.name ?? row["approver"] ?? "") };
            }
            return { ...row, status };
          }
          return {
            ...row,
            status: isNew ? "Pending" : String(row["status"] ?? "Pending"),
            approver: isNew ? "" : String(row["approver"] ?? ""),
          };
        }}
        onSaved={(row) => stock.receivePurchase(row)}
      />
    </div>
  );
}
