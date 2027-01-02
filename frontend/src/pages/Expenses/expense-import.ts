import { ExpenseRes } from "@/model/expenses";
import { normalizeHeader, parseImportDate } from "@/pages/Customers/customer-import";
import { salonToday } from "@/pages/Book/salon-time";

export const EXPENSE_IMPORT_HEADERS = [
  "Date",
  "Category",
  "Description",
  "Amount",
  "Payment mode",
  "Outlet",
  "Vendor/Paid to",
  "Notes",
] as const;

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Utilities",
  "Purchase",
  "Marketing",
  "Maintenance",
  "Salary",
  "Other",
] as const;

export const EXPENSE_PAYMENTS = ["Cash", "Card", "UPI", "Bank Transfer"] as const;

export type ExpenseImportOutlet = { name: string; locationId: number };

export type ExpenseImportStatus = "ready" | "invalid";

export type ExpenseImportRow = {
  rowNumber: number;
  date: string;
  category: string;
  amount: string;
  outlet: string;
  status: ExpenseImportStatus;
  reason: string;
  payload: ExpenseRes | null;
};

type FieldKey =
  | "date"
  | "category"
  | "description"
  | "amount"
  | "payment"
  | "outlet"
  | "vendor"
  | "notes";

const HEADER_ALIASES: Record<FieldKey, string[]> = {
  date: ["date", "expense date", "paid on"],
  category: ["category", "type", "expense category"],
  description: ["description", "detail", "details", "particulars"],
  amount: ["amount", "value", "total", "spend"],
  payment: ["payment mode", "payment", "mode", "paid by"],
  outlet: ["outlet", "location", "branch"],
  vendor: ["vendor/paid to", "vendor", "paid to", "payee", "supplier"],
  notes: ["notes", "note", "comment", "remarks"],
};

export function expenseImportTemplateRows() {
  return [["2026-04-01", "Rent", "April shop rent", 25000, "Bank Transfer", "Anna Nagar", "Landlord", "Paid on 1st"]];
}

export function mapExpenseImportHeaders(headers: string[]): Partial<Record<FieldKey, number>> {
  const mapped: Partial<Record<FieldKey, number>> = {};
  headers.forEach((header, index) => {
    const key = normalizeHeader(header);
    if (!key) return;
    (Object.keys(HEADER_ALIASES) as FieldKey[]).forEach((field) => {
      if (mapped[field] !== undefined) return;
      if (HEADER_ALIASES[field].includes(key)) mapped[field] = index;
    });
  });
  return mapped;
}

export function findExpenseImportHeaderRow(table: string[][]) {
  for (let i = 0; i < table.length; i++) {
    const mapped = mapExpenseImportHeaders(table[i] ?? []);
    if (mapped.category !== undefined && mapped.amount !== undefined) return i;
  }
  return -1;
}

function cellAt(row: string[], index: number | undefined) {
  if (index === undefined) return "";
  return String(row[index] ?? "").trim();
}

function parseAmount(value: string) {
  const text = value.replace(/,/g, "").replace(/[₹rs.\s]/gi, "").trim();
  if (!text) return NaN;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

function matchCategory(value: string) {
  const key = value.trim().toLowerCase();
  return EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === key) ?? "";
}

function matchPayment(value: string) {
  const key = value.trim().toLowerCase();
  if (!key) return "Cash";
  return EXPENSE_PAYMENTS.find((p) => p.toLowerCase() === key) ?? "";
}

export function parseExpenseImportTable(
  table: string[][],
  opts: {
    orgId: number;
    outlets: ExpenseImportOutlet[];
    defaultOutlet: ExpenseImportOutlet | null;
    lockOutlet: boolean;
  },
): { error: string | null; rows: ExpenseImportRow[] } {
  const headerIndex = findExpenseImportHeaderRow(table);
  if (headerIndex < 0) {
    return { error: "Could not find Date, Category and Amount columns.", rows: [] };
  }
  const mapped = mapExpenseImportHeaders(table[headerIndex] ?? []);
  const rows: ExpenseImportRow[] = [];

  for (let i = headerIndex + 1; i < table.length; i++) {
    const raw = table[i] ?? [];
    if (raw.every((cell) => !String(cell ?? "").trim())) continue;
    const dateRaw = cellAt(raw, mapped.date);
    const categoryRaw = cellAt(raw, mapped.category);
    const description = cellAt(raw, mapped.description);
    const amountRaw = cellAt(raw, mapped.amount);
    const paymentRaw = cellAt(raw, mapped.payment);
    const outletRaw = cellAt(raw, mapped.outlet);
    const vendor = cellAt(raw, mapped.vendor);
    const notesRaw = cellAt(raw, mapped.notes);
    const rowNumber = i + 1;

    const fail = (reason: string): ExpenseImportRow => ({
      rowNumber,
      date: dateRaw,
      category: categoryRaw,
      amount: amountRaw,
      outlet: outletRaw,
      status: "invalid",
      reason,
      payload: null,
    });

    const date = dateRaw ? parseImportDate(dateRaw) : salonToday();
    if (dateRaw && !date) {
      rows.push(fail("Bad date"));
      continue;
    }
    const category = matchCategory(categoryRaw);
    if (!category) {
      rows.push(fail(categoryRaw ? "Unknown category" : "Category is required"));
      continue;
    }
    const amount = parseAmount(amountRaw);
    if (!Number.isFinite(amount) || amount <= 0) {
      rows.push(fail("Amount must be greater than zero"));
      continue;
    }
    const payment = matchPayment(paymentRaw);
    if (!payment) {
      rows.push(fail("Unknown payment mode"));
      continue;
    }

    let outlet = opts.defaultOutlet;
    if (!opts.lockOutlet && outletRaw) {
      outlet =
        opts.outlets.find((o) => o.name.trim().toLowerCase() === outletRaw.toLowerCase()) ?? null;
    }
    if (!outlet) {
      rows.push(fail(outletRaw ? "Unknown outlet" : "Outlet is required"));
      continue;
    }

    const notes = [description, notesRaw].filter(Boolean).join(" — ");
    const payload = new ExpenseRes();
    payload.orgId = opts.orgId;
    payload.locationId = outlet.locationId;
    payload.category = category;
    payload.vendor = vendor;
    payload.outlet = outlet.name;
    payload.date = date;
    payload.amount = amount;
    payload.payment = payment;
    payload.status = "Pending";
    payload.notes = notes;

    rows.push({
      rowNumber,
      date,
      category,
      amount: String(amount),
      outlet: outlet.name,
      status: "ready",
      reason: "",
      payload,
    });
  }

  return { error: null, rows };
}
