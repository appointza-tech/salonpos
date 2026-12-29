import { invoiceNumberOf } from "@/pages/Invoices/invoice-number";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useBillSettings, invoiceDisplayId } from "@/pages/Settings/bill-settings";
import { invoiceDiscountTotal } from "@/pages/Reports/sales-analytics";
import { printStoredInvoice } from "@/pages/Bill/print-bill";
import { claimedRewardsForInvoice } from "@/pages/Invoices/invoice-claimed-rewards";
import { invoiceService } from "@/services/invoice.service";
import { toRow } from "@/entity-row";
import { useData } from "@/store";
import { useTenant } from "@/tenant";
import type { Row } from "@/store";

function money(n: number) {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function InvoiceDetailPage() {
  const { invoiceId } = useParams({ from: "/_app/invoices/$invoiceId" });
  const { allRows, reloadCollections, applyCache } = useData();
  const { org, orgId, loading: tenantLoading } = useTenant();
  const { settings } = useBillSettings();
  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId)),
    [allRows, orgId],
  );
  const [fetching, setFetching] = useState(true);
  const [fetched, setFetched] = useState<Row | null>(null);

  useEffect(() => {
    void reloadCollections(["wheelSpins", "scratchPlays", "partnerCoupons"]);
  }, [reloadCollections]);

  useEffect(() => {
    let cancelled = false;
    const cached = (allRows["invoices"] ?? []).find((i) => String(i.id) === String(invoiceId));
    if (cached) {
      setFetched(cached);
      setFetching(false);
    }

    const idNum = Number(invoiceId);
    if (!idNum) {
      setFetching(false);
      return;
    }
    if (tenantLoading || !Number(orgId)) {
      if (!cached) setFetching(true);
      return;
    }

    if (!cached) setFetching(true);
    void invoiceService
      .select({ orgId: Number(orgId), id: idNum })
      .then((items) => {
        if (cancelled) return;
        const hit = items?.[0];
        if (!hit) {
          if (!cached) setFetched(null);
          return;
        }
        const row = toRow(hit as unknown as Record<string, unknown>);
        setFetched(row);
        applyCache((prev) => {
          const list = prev["invoices"] ?? [];
          const next = list.some((i) => String(i.id) === String(row.id))
            ? list.map((i) => (String(i.id) === String(row.id) ? row : i))
            : [row, ...list];
          return { ...prev, invoices: next };
        });
      })
      .finally(() => {
        if (!cancelled) setFetching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [invoiceId, orgId, tenantLoading, applyCache]);

  const row =
    fetched ??
    (allRows["invoices"] ?? []).find((i) => String(i.id) === String(invoiceId)) ??
    null;

  const claimed = useMemo(
    () => (row ? claimedRewardsForInvoice(allRows, row.id, settings) : []),
    [allRows, row, settings],
  );

  if ((fetching || tenantLoading) && !row) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-6 animate-pulse" aria-busy="true" aria-label="Loading invoice">
        <div className="h-8 w-48 rounded bg-muted" />
        <div className="h-4 w-64 rounded bg-muted" />
        <div className="h-40 rounded-lg bg-muted" />
        <div className="h-56 rounded-lg bg-muted" />
      </div>
    );
  }

  if (!row) {
    return (
      <div className="p-6">
        <p className="text-sm text-muted-foreground">Invoice not found.</p>
        <Button variant="link" asChild className="mt-2 px-0">
          <Link to="/invoices">
            <ArrowLeft className="size-4" /> Back to invoices
          </Link>
        </Button>
      </div>
    );
  }

  const discounts = invoiceDiscountTotal(row);

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/invoices">
            <ArrowLeft className="size-4" /> Invoices
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const ok = printStoredInvoice(row, {
              orgRow,
              orgId,
              salonName: org.name,
              logo: org.logo,
              db: allRows,
            });
            if (!ok) toast.error("Allow pop-ups to print this invoice");
          }}
        >
          <Printer className="size-4" /> Print
        </Button>
      </div>

      <header>
        <h1 className="font-display text-2xl">{invoiceNumberOf(row, settings.invoicePrefix)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {String(row["customer"] ?? "")} · {String(row["outlet"] ?? "")} · {String(row["date"] ?? "").slice(0, 10)}
        </p>
      </header>

      <section className="rounded-lg border border-border p-4 text-sm">
        <h2 className="mb-2 font-medium">Line items</h2>
        <p className="whitespace-pre-wrap text-muted-foreground">{String(row["items"] ?? "—")}</p>
      </section>

      {claimed.length > 0 ? (
        <section className="rounded-lg border border-border p-4 text-sm">
          <h2 className="mb-2 font-medium">Rewards claimed</h2>
          <ul className="space-y-2">
            {claimed.map((line) => (
              <li key={line.label} className="flex justify-between gap-4">
                <span>{line.label}</span>
                <span className="shrink-0 text-muted-foreground">{money(line.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-lg border border-border p-4">
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>{money(Number(row["subtotal"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Manual discount</dt>
            <dd>-{money(Number(row["discount"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Membership</dt>
            <dd>-{money(Number(row["membershipDiscount"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Coupons</dt>
            <dd>-{money(Number(row["couponDiscount"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Rewards</dt>
            <dd>-{money(Number(row["rewardDiscount"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Points value</dt>
            <dd>-{money(Number(row["pointsValue"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between border-t border-border pt-2 font-medium">
            <dt>Total discounts</dt>
            <dd>-{money(discounts)}</dd>
          </div>
          {Number(row["tax"] ?? 0) > 0 || Number(row["gstRate"] ?? 0) > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">GST ({String(row["gstRate"] ?? 0)}%)</dt>
              <dd>{money(Number(row["tax"] ?? 0))}</dd>
            </div>
          ) : null}
          <div className="flex justify-between text-base font-semibold">
            <dt>Total</dt>
            <dd>{money(Number(row["total"] ?? 0))}</dd>
          </div>
          <div className="flex justify-between pt-2">
            <dt className="text-muted-foreground">Payment</dt>
            <dd>{String(row["payment"] ?? "—")}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Status</dt>
            <dd>{String(row["status"] ?? "")}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}