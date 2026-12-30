import { useInvoiceNumberRows } from "@/pages/Invoices/use-invoice-number-rows";
import { invoiceReferenceNumber } from "@/pages/Invoices/invoice-number";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useListView } from "@/list-view";
import { customerName } from "@/pages/Customers/customer-lookup";
import { useData } from "@/store";

export function RedemptionsPage() {
  const { view } = useListView();
  const { allRows } = useData();
  const invoiceNumbers = useInvoiceNumberRows();
  const offers = allRows["qrOfferRedemptions"] ?? [];
  const spins = (allRows["wheelSpins"] ?? []).filter((s) => String(s["status"]) === "Redeemed");
  const rewards = (allRows["customerRewards"] ?? []).filter((r) => String(r["status"]) === "Redeemed");
  const rows = [
    ...offers.map((r) => ({ kind: "Offer", row: r })),
    ...spins.map((r) => ({ kind: "Wheel", row: r })),
    ...rewards.map((r) => ({ kind: "Stamp", row: r })),
  ].sort((a, b) =>
    String(b.row["redeemedAt"] ?? b.row["issuedAt"] ?? "").localeCompare(
      String(a.row["redeemedAt"] ?? a.row["issuedAt"] ?? ""),
    ),
  );

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No redemptions recorded yet.</p>;
  }

  if (view === "card") {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ kind, row }) => (
          <div key={`${kind}-${String(row.id)}`} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{kind}</p>
              <Badge variant="secondary">{String(row["status"] ?? "")}</Badge>
            </div>
            <p className="mt-1 text-sm">{customerName(allRows, String(row["customerId"] ?? ""))}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {String(row["offerTitle"] ?? row["label"] ?? row["title"] ?? row.id)}
            </p>
            <p className="mt-2 font-mono text-xs text-muted-foreground">{invoiceReferenceNumber(invoiceNumbers, row["invoiceId"], "—")}</p>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Reward</TableHead>
            <TableHead>Invoice</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ kind, row }) => (
            <TableRow key={`${kind}-${String(row.id)}`}>
              <TableCell>{kind}</TableCell>
              <TableCell>{customerName(allRows, String(row["customerId"] ?? ""))}</TableCell>
              <TableCell className="text-sm">
                {String(row["offerTitle"] ?? row["label"] ?? row["title"] ?? row.id)}
              </TableCell>
              <TableCell className="font-mono text-xs">{invoiceReferenceNumber(invoiceNumbers, row["invoiceId"], "—")}</TableCell>
              <TableCell>
                <Badge variant="secondary">{String(row["status"] ?? "")}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
