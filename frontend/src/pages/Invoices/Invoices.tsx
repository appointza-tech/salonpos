import { invoiceNumberOf } from "@/pages/Invoices/invoice-number";
import { useMemo } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Eye, Printer } from "lucide-react";
import { toast } from "sonner";
import { CrudPage, type ModuleDef } from "@/components/CrudPage";
import { Button } from "@/components/ui/button";
import { useBillSettings, invoiceDisplayId } from "@/pages/Settings/bill-settings";
import { printStoredInvoice } from "@/pages/Bill/print-bill";
import { normalizePhone } from "@/pages/Customers/customer-lookup";
import { invoiceOutletName } from "@/pages/Invoices/invoice-rows";
import { useTenant } from "@/tenant";
import { useData, type Row } from "@/store";

export function Page() {
  const { settings } = useBillSettings();
  const { org, orgId } = useTenant();
  const navigate = useNavigate();
  const { allRows } = useData();
  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId)),
    [allRows, orgId],
  );

  const phoneByCustomerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allRows["customers"] ?? []) {
      map.set(String(c.id), normalizePhone(String(c["phone"] ?? "")));
    }
    return map;
  }, [allRows]);

  const locName = (id: string | number | undefined) =>
    org.locations.find((l) => String(l.locationId) === String(id))?.name ?? "—";

  const invoicesModule: ModuleDef = {
    key: "invoices",
    title: "Invoices",
    subtitle: "GST-compliant invoices, discounts, payments and refunds. Configure the printed bill in Settings → Bill.",
    idPrefix: `${settings.invoicePrefix}-`,
    fields: [
      { name: "id", label: "Invoice", table: true },
      { name: "customer", label: "Customer", type: "select", table: true },
      { name: "outlet", label: "Outlet", type: "select", options: ["All"], table: true },
      { name: "date", label: "Invoice date", type: "date", table: true },
      { name: "items", label: "Line items", type: "textarea", table: true },
      { name: "subtotal", label: "Subtotal", type: "number", money: true },
      { name: "discount", label: "Discount", type: "number", money: true },
      { name: "gstRate", label: "GST %", type: "select", options: ["0", "5", "12", "18", "28"] },
      { name: "tax", label: "Tax amount", type: "number", money: true },
      { name: "total", label: "Total", type: "number", money: true, table: true },
      {
        name: "payment",
        label: "Payment mode",
        type: "select",
        options: ["Cash", "Card", "UPI", "Wallet + Card", "Split"],
      },
      { name: "status", label: "Status", type: "select", options: ["Paid", "Unpaid", "Refunded"], table: true, badge: true },
    ],
  };

  function printRow(row: Row) {
    const ok = printStoredInvoice(row, {
      orgRow,
      orgId,
      salonName: org.name,
      logo: org.logo,
      db: allRows,
    });
    if (!ok) toast.error("Allow pop-ups to print this invoice");
    else toast.message("Print dialog opened", { description: invoiceNumberOf(row, settings.invoicePrefix) });
  }

  return (
    <CrudPage
      module={invoicesModule}
      canCreate={false}
      canEdit={false}
      canDelete={false}
      inlineEditable={false}
      rowNavigate={(row) =>
        void navigate({ to: "/invoices/$invoiceId", params: { invoiceId: String(row.id) } })
      }
      resolveOutletName={(row) => invoiceOutletName(row, org.locations, locName)}
      displayValue={(field, row) => {
        if (field.name === "id") return invoiceNumberOf(row, settings.invoicePrefix);
        if (field.name === "outlet") return invoiceOutletName(row, org.locations, locName);
        return undefined;
      }}
      searchFields={(row) => {
        const bill = invoiceNumberOf(row, settings.invoicePrefix);
        const phone = phoneByCustomerId.get(String(row["customerId"] ?? "")) ?? "";
        return [bill, phone].filter(Boolean);
      }}
      rowActions={(row) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="icon" className="size-9" aria-label={`View ${String(row.id)}`} asChild>
            <Link to="/invoices/$invoiceId" params={{ invoiceId: String(row.id) }}>
              <Eye className="size-4" />
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            aria-label={`Print ${String(row.id)}`}
            onClick={(e) => {
              e.stopPropagation();
              printRow(row);
            }}
          >
            <Printer className="size-4" />
            Print
          </Button>
        </div>
      )}
    />
  );
}