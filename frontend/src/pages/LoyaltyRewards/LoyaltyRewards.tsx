import { useInvoiceNumberRows } from "@/pages/Invoices/use-invoice-number-rows";
import { invoiceReferenceNumber } from "@/pages/Invoices/invoice-number";
import { CrudPage } from "@/components/CrudPage";

export function RewardsPage() {
  const invoiceNumbers = useInvoiceNumberRows();
  return (
    <CrudPage
      displayValue={(field, row) =>
        field.name === "invoiceId" && Number(row["invoiceId"] ?? 0) > 0
          ? invoiceReferenceNumber(invoiceNumbers, row["invoiceId"])
          : undefined
      }
      module={{
        key: "customerRewards",
        title: "Customer rewards",
        subtitle: "Stamp completions and other issued rewards awaiting POS redemption.",
        idPrefix: "CR-",
        fields: [
          { name: "customerId", label: "Customer ID", table: true },
          { name: "title", label: "Title", table: true },
          { name: "description", label: "Description", table: true },
          {
            name: "sourceType",
            label: "Source",
            type: "select",
            options: ["stamp", "wheel", "offer", "referral", "campaign"],
            table: true,
          },
          {
            name: "rewardType",
            label: "Type",
            type: "select",
            options: ["Free service", "Free item", "Flat discount", "Percentage discount"],
            table: true,
          },
          {
            name: "status",
            label: "Status",
            type: "select",
            options: ["Available", "Redeemed", "Expired", "Cancelled"],
            table: true,
            badge: true,
          },
          { name: "issuedAt", label: "Issued", type: "date", table: true },
          { name: "expiresAt", label: "Expires", type: "date", table: true },
          { name: "invoiceId", label: "Invoice", table: true },
        ],
      }}
    />
  );
}
