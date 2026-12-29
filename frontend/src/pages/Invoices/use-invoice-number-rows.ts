import { useEffect, useMemo, useState } from "react";
import { useData, type Row } from "@/store";
import { useTenant } from "@/tenant";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/pages/Roles/permissions";
import { invoiceService } from "@/services/invoice.service";

export type InvoiceNumberRow = Pick<Row, "id"> & { invoiceNo?: unknown };

const pending = new Map<string, { at: number; promise: Promise<InvoiceNumberRow[]> }>();

function loadInvoiceNumbers(key: string, orgId: number): Promise<InvoiceNumberRow[]> {
  const hit = pending.get(key);
  if (hit && Date.now() - hit.at < 10_000) return hit.promise;
  const promise = invoiceService
    .select({ orgId })
    .then((items) => (Array.isArray(items) ? items.map((i) => ({ id: i.id, invoiceNo: i.invoiceNo ?? "" })) : []))
    .catch(() => {
      pending.delete(key);
      return [] as InvoiceNumberRow[];
    });
  pending.set(key, { at: Date.now(), promise });
  return promise;
}

/**
 * Read-only invoice numbers for screens that show invoice references but don't load invoices.
 * Kept local so loading them doesn't change coupon, discount or membership behaviour.
 * Failures leave the existing cached rows and the normal fallback display.
 */
export function useInvoiceNumberRows(): InvoiceNumberRow[] {
  const { allRows } = useData();
  const { orgId } = useTenant();
  const { user } = useAuth();
  const { canView } = usePermissions();
  const allowed =
    user?.role === "SUPER_ADMIN" ||
    ["/invoices", "/pos", "/reports", "/dashboard"].some((path) => canView(path));
  const key = `${user?.email ?? ""}:${orgId}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: InvoiceNumberRow[] }>({ key: "", rows: [] });

  useEffect(() => {
    if (!allowed || !Number(orgId)) return;
    let cancelled = false;
    void loadInvoiceNumbers(key, Number(orgId)).then((rows) => {
      if (!cancelled) setLoaded({ key, rows });
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, key, orgId]);

  return useMemo(() => {
    const merged = new Map<string, InvoiceNumberRow>();
    if (loaded.key === key) {
      for (const row of loaded.rows) merged.set(String(row.id), row);
    }
    for (const row of allRows["invoices"] ?? []) {
      const k = String(row.id);
      if (!merged.has(k) || String(row["invoiceNo"] ?? "").trim()) merged.set(k, row);
    }
    return [...merged.values()];
  }, [allRows, key, loaded]);
}
