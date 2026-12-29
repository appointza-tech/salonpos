import { invoiceDisplayId } from "@/pages/Settings/bill-settings";

type InvoiceLike = { id?: unknown; invoiceNo?: unknown } | null | undefined;

/**
 * Invoice number shown everywhere: the stored number when the backend saved one
 * (PREFIX/FY/seq for outlets with a prefix, INV-{id} for new invoices without one).
 * Old invoices have no stored number and keep the previous {prefix}-{id} display.
 * A stored legacy INV-{id} keeps following the bill-settings prefix, as before.
 */
export function invoiceNumberOf(row: InvoiceLike, prefix = "INV"): string {
  const stored = String(row?.invoiceNo ?? "").trim();
  const id = row?.id as string | number | undefined;
  if (!stored) return invoiceDisplayId(id, prefix);
  if (stored.toUpperCase() === `INV-${String(id ?? "").trim()}`) return invoiceDisplayId(id, prefix);
  return stored;
}

/** Looks up an invoice by id in the loaded rows and returns its display number. */
export function invoiceNumberById(
  invoices: Array<{ id?: unknown; invoiceNo?: unknown }> | undefined,
  id: string | number | undefined,
  prefix = "INV",
): string {
  const key = String(id ?? "").trim();
  const row = key ? (invoices ?? []).find((i) => String(i.id) === key) : undefined;
  return invoiceNumberOf(row ?? { id: key }, prefix);
}

export const INVOICE_PREFIX_MAX = 5;

/** Uppercase, trim. Empty means "no prefix" (legacy numbering). */
export function normalizeOutletInvoicePrefix(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase();
}

/** Returns an error message, or null when valid (empty allowed). */
export function outletInvoicePrefixError(raw: unknown): string | null {
  const p = normalizeOutletInvoicePrefix(raw);
  if (!p) return null;
  if (!/^[A-Z0-9/-]+$/.test(p)) return "Invoice prefix can only use capital letters, digits, - and /.";
  if (p.length > INVOICE_PREFIX_MAX)
    return `Invoice prefix can be at most ${INVOICE_PREFIX_MAX} characters so the full number stays within 16 characters.`;
  return null;
}

/** Indian financial year label (1 Apr - 31 Mar), e.g. 2026-12-29 -> "26-27". */
export function indianFinancialYear(date: Date): string {
  const y = date.getFullYear();
  const start = date.getMonth() >= 3 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Builds PREFIX/FY/seq, e.g. DZ/26-27/0001. */
export function buildInvoiceNumber(prefix: string, fy: string, seq: number): string {
  return `${normalizeOutletInvoicePrefix(prefix)}/${fy}/${String(seq).padStart(4, "0")}`;
}
