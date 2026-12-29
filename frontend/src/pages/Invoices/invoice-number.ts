import { invoiceDisplayId } from "@/pages/Settings/bill-settings";

type InvoiceLike = { id?: unknown; invoiceNo?: unknown } | null | undefined;

/**
 * Invoice number shown everywhere: the stored number when the backend saved one
 * (running number for outlets with a configured last invoice number, INV-{id} for new invoices without one).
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

/** Uses the row's own stored number, then the same invoice in loaded rows, then the legacy display. */
export function resolveInvoiceNumber(
  row: InvoiceLike,
  invoices: Array<{ id?: unknown; invoiceNo?: unknown }> | undefined,
  prefix = "INV",
): string {
  if (String(row?.invoiceNo ?? "").trim()) return invoiceNumberOf(row, prefix);
  const key = String(row?.id ?? "").trim();
  const cached = key ? (invoices ?? []).find((i) => String(i.id) === key) : undefined;
  return invoiceNumberOf(cached ? { id: row?.id, invoiceNo: cached.invoiceNo } : row, prefix);
}

/** Number for a saved POS bill, including bills saved in the browser before this fix. */
export function reprintInvoiceNumber(
  invoiceId: string | number,
  savedBillNo: string,
  invoices: Array<{ id?: unknown; invoiceNo?: unknown }> | undefined,
  prefix = "INV",
): string {
  const cached = (invoices ?? []).find((i) => String(i.id) === String(invoiceId));
  if (cached && String(cached.invoiceNo ?? "").trim()) return invoiceNumberOf(cached, prefix);
  return savedBillNo || invoiceDisplayId(invoiceId, prefix);
}

/** Display for a reference to another invoice. Keeps blank and non-numeric references unchanged. */
export function invoiceReferenceNumber(
  invoices: Array<{ id?: unknown; invoiceNo?: unknown }> | undefined,
  ref: unknown,
  empty = "",
): string {
  if (ref === null || ref === undefined || String(ref).trim() === "") return empty;
  const key = String(ref).trim();
  if (key === "0") return String(ref);
  if (!/^\d+$/.test(key)) return key;
  return invoiceNumberById(invoices, key);
}

/** Loyalty entries can refer to non-invoice records; only translate invoice-related entries. */
export function loyaltyInvoiceReference(
  invoices: Array<{ id?: unknown; invoiceNo?: unknown }> | undefined,
  row: { [key: string]: unknown },
  original: unknown,
): string {
  const source = String(row["source"] ?? "").toLowerCase();
  if ((source === "invoice" || source === "reversal") && Number(row["invoiceId"] ?? 0) > 0) {
    return invoiceNumberById(invoices, String(row["invoiceId"]));
  }
  return String(original);
}

export const INVOICE_PREFIX_MAX = 16;

/** Uppercase, trim. Empty means "no prefix" (legacy numbering). */
export function normalizeOutletInvoicePrefix(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase();
}

/** Returns an error message, or null when valid (empty allowed). */
export function outletInvoicePrefixError(raw: unknown): string | null {
  const p = normalizeOutletInvoicePrefix(raw);
  if (!p) return null;
  if (!/^[A-Z0-9/-]+$/.test(p)) return "Last invoice number used can only use capital letters, digits, - and /.";
  if (p.length > INVOICE_PREFIX_MAX)
    return `Last invoice number used can be at most ${INVOICE_PREFIX_MAX} characters.`;
  const { last } = splitInvoiceCode(p);
  if (last >= 2147483647n) return "The number in the last invoice number used is too large.";
  if (buildInvoiceNumber(p, last + 1n).length > INVOICE_PREFIX_MAX)
    return `The next invoice number would be longer than ${INVOICE_PREFIX_MAX} characters.`;
  return null;
}

/** ABC009 -> text ABC, last 9, width 3. AI -> text AI, last 0, width 4. */
export function splitInvoiceCode(raw: unknown): { text: string; last: bigint; width: number } {
  const p = normalizeOutletInvoicePrefix(raw);
  const m = /^(.*?)([0-9]*)$/.exec(p)!;
  const digits = m[2] ?? "";
  return { text: m[1] ?? "", last: digits ? BigInt(digits) : 0n, width: digits ? digits.length : 4 };
}

/** Formats a running invoice number, keeping the configured zero-padding. */
export function buildInvoiceNumber(prefix: string, seq: number | bigint): string {
  const { text, width } = splitInvoiceCode(prefix);
  return `${text}${String(seq).padStart(width, "0")}`;
}

/** Next bill number: one more than the higher of the configured value and the last issued number. */
export function nextInvoiceNumbers(prefix: string, count = 2): string[] {
  const { last } = splitInvoiceCode(prefix);
  return Array.from({ length: count }, (_, i) => buildInvoiceNumber(prefix, last + BigInt(i + 1)));
}
