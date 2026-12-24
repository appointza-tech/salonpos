import { useEffect, useMemo, useState } from "react";
import { useParams } from "@tanstack/react-router";
import { invoiceService } from "@/services/invoice.service";
import { toRow } from "@/entity-row";
import { mergeFranchiseGstin, readBillSettingsForOutlet } from "@/pages/Settings/bill-settings";
import { withOutletContactFallback } from "@/pages/Settings/bill-contact";
import { printInvoiceRow } from "@/pages/Bill/print-bill";
import { useData } from "@/store";
import { useTenant } from "@/tenant";
import type { Row } from "@/store";

export function InvoicePrintPage() {
  const { invoiceId } = useParams({ from: "/_app/invoices/$invoiceId/print" });
  const { allRows, applyCache, reloadCollections } = useData();
  const { org, orgId, loading: tenantLoading } = useTenant();
  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId)),
    [allRows, orgId],
  );
  const [row, setRow] = useState<Row | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void reloadCollections(["wheelSpins", "scratchPlays", "partnerCoupons"]);
  }, [reloadCollections]);

  useEffect(() => {
    const cached = (allRows["invoices"] ?? []).find((i) => String(i.id) === String(invoiceId));
    if (cached) setRow(cached);
  }, [allRows, invoiceId]);

  useEffect(() => {
    let cancelled = false;
    const idNum = Number(invoiceId);
    if (!idNum || tenantLoading || !Number(orgId)) return;
    void invoiceService
      .select({ orgId: Number(orgId), id: idNum })
      .then((items) => {
        if (cancelled) return;
        const hit = items?.[0];
        if (!hit) return;
        const loaded = toRow(hit as unknown as Record<string, unknown>);
        setRow(loaded);
        applyCache((prev) => {
          const list = prev["invoices"] ?? [];
          const next = list.some((i) => String(i.id) === String(loaded.id))
            ? list.map((i) => (String(i.id) === String(loaded.id) ? loaded : i))
            : [loaded, ...list];
          return { ...prev, invoices: next };
        });
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId, orgId, tenantLoading, applyCache]);

  const settings = useMemo(
    () =>
      row && orgRow
        ? withOutletContactFallback(
            mergeFranchiseGstin(
              readBillSettingsForOutlet(orgRow, orgId, String(row["locationId"] ?? "0")),
              allRows["franchises"],
              String(row["locationId"] ?? "0"),
            ),
            {
              franchises: allRows["franchises"],
              locations: allRows["locations"],
              locationId: String(row["locationId"] ?? "0"),
            },
          )
        : readBillSettingsForOutlet(orgRow, orgId, "0"),
    [orgRow, orgId, row, allRows],
  );

  const canPrint = useMemo(() => Boolean(row && orgRow), [row, orgRow]);

  useEffect(() => {
    if (!canPrint || !ready) return;
    const t = window.setTimeout(() => {
      printInvoiceRow(row!, settings, org.name, org.logo, allRows);
    }, 100);
    return () => window.clearTimeout(t);
  }, [canPrint, ready, row, settings, org.name, org.logo, allRows]);

  if (!row && ready) {
    return (
      <main className="min-h-dvh bg-background p-6 text-center text-sm text-muted-foreground">
        Invoice not found.
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-center text-sm text-muted-foreground">
      <p>Preparing print…</p>
      <p className="mt-1 text-xs">You can close this tab after printing.</p>
    </main>
  );
}