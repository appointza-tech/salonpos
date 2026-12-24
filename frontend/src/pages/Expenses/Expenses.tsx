import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { StockFlowNote } from "@/components/StockFlowNote";
import { skuName, useStockService } from "@/pages/Inventory/stock";
import type { Row } from "@/store";

const title = "Expenses";
const description = "Approved product purchases post a Purchase movement. Other categories never touch stock.";
const NONE = "__none__";

function todayIso() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
    { name: "payment", label: "Payment mode", type: "select", options: ["Cash", "Card", "UPI", "Bank Transfer"] },
    { name: "status", label: "Status", type: "select", options: ["Pending", "Approved", "Rejected"], table: true, badge: true },
    { name: "approver", label: "Approved by" },
    { name: "notes", label: "Notes", type: "textarea" },
    { name: "skuId", label: "Product SKU", table: true, form: false },
    { name: "quantity", label: "Qty received", type: "number", table: true, form: false },
    { name: "stockPosted", label: "Posted to stock", form: false },
  ],
};

export function Page() {
  const stock = useStockService({ prefetchRemaining: true });

  return (
    <div className="space-y-6">
      <StockFlowNote />
      <CrudPage
        module={expensesModule}
        displayValue={(field, row) => {
          if (field.name === "skuId") return row["skuId"] ? `${skuName(stock.skus, row["skuId"])} (${row["skuId"]})` : "—";
          return undefined;
        }}
        prepareNew={(row: Row) => ({
          ...row,
          date: String(row["date"] ?? "") || todayIso(),
          status: String(row["status"] ?? "") || "Pending",
          payment: String(row["payment"] ?? "") || "Cash",
        })}
        extraFields={({ editing, setEditing }) => {
          if (String(editing["category"]) !== "Purchase") return null;
          const skuId = String(editing["skuId"] ?? "");
          return (
            <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5">Product / SKU</Label>
                <Select
                  value={skuId || NONE}
                  onValueChange={(v) => setEditing({ ...editing, skuId: v === NONE ? "" : v, sku: v === NONE ? "" : v })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select SKU" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not a stock purchase</SelectItem>
                    {stock.skus.map((s) => (
                      <SelectItem key={String(s.id)} value={String(s.id)}>
                        {String(s["name"])} · {String(s.id)} · {stock.remaining(String(s.id))} remaining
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
          if (String(row["category"]) !== "Purchase" || String(row["status"]) !== "Approved") return null;
          if (String(row["stockPosted"]) === "Yes") return null;
          if (!row["skuId"]) return "Pick the product this purchase received";
          if (Number(row["quantity"] ?? 0) <= 0) return "Enter quantity received";
          return null;
        }}
        onSaved={(row) => stock.receivePurchase(row)}
      />
    </div>
  );
}
