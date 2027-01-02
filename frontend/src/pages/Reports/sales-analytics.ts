import type { EntityId } from "@/ids";
import { salonCalendar } from "@/pages/Book/salon-time";
import type { Row } from "@/store";

export type ReportPeriod = "day" | "week" | "month" | "quarter" | "half" | "year";

export type PeriodRange = { start: string; end: string; label: string };

export type RevenueRow = { name: string; revenue: number; count: number };

export type SalesSummary = {
  revenue: number;
  invoices: number;
  discounts: number;
  tax: number;
  avgTicket: number;
};

export type ProfitSummary = {
  collectedRevenue: number;
  tax: number;
  netRevenue: number;
  expenses: number;
  staffCommissions: number;
  netProfit: number;
};

export type ExpenseCategoryRow = { name: string; amount: number; count: number };

export const PROFIT_FORMULA = "Profit = Net Revenue (ex-GST) − Expenses − Staff Commissions";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function isoYmd(year: number, month: number, day: number) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + days));
  return isoYmd(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

export function periodRange(period: ReportPeriod, anchor = new Date()): PeriodRange {
  const cal = salonCalendar(anchor);
  const end = cal.iso;
  if (period === "day") {
    return { start: end, end, label: "Today" };
  }
  if (period === "week") {
    const diff = cal.weekday === 0 ? -6 : 1 - cal.weekday;
    return { start: addDaysIso(end, diff), end, label: "This week" };
  }
  if (period === "month") {
    return { start: isoYmd(cal.year, cal.month, 1), end, label: "This month" };
  }
  if (period === "quarter") {
    const qStart = Math.floor((cal.month - 1) / 3) * 3 + 1;
    return { start: isoYmd(cal.year, qStart, 1), end, label: "This quarter" };
  }
  if (period === "half") {
    const hStart = cal.month <= 6 ? 1 : 7;
    return { start: isoYmd(cal.year, hStart, 1), end, label: "Half year" };
  }
  return { start: isoYmd(cal.year, 1, 1), end, label: "This year" };
}

export function inPeriod(dateStr: string, range: PeriodRange) {
  const d = String(dateStr ?? "").slice(0, 10);
  if (!d) return false;
  return d >= range.start && d <= range.end;
}

export function paidInvoices(invoices: Row[], range: PeriodRange, orgId?: EntityId, locationId?: EntityId) {
  return invoices.filter((inv) => {
    if (!/^paid$/i.test(String(inv["status"] ?? ""))) return false;
    if (orgId && String(inv["orgId"]) !== String(orgId)) return false;
    if (locationId != null && String(locationId) !== "" && String(locationId) !== "all" && String(inv["locationId"]) !== String(locationId)) return false;
    return inPeriod(String(inv["date"] ?? ""), range);
  });
}

/** Stored bill discounts only. GST inside a GST-included total is never a discount. */
export function invoiceDiscountTotal(inv: Row): number {
  return (
    Number(inv["discount"] ?? 0) +
    Number(inv["membershipDiscount"] ?? 0) +
    Number(inv["rewardDiscount"] ?? 0) +
    Number(inv["couponDiscount"] ?? 0) +
    Number(inv["pointsValue"] ?? 0) +
    Number(inv["prizeDiscount"] ?? 0)
  );
}

export function invoiceNetRevenueExGst(inv: Row): number {
  const total = Number(inv["total"] ?? 0);
  const tax = Number(inv["tax"] ?? 0);
  return Math.max(0, total - tax);
}

export function countsTowardProfit(status: unknown): boolean {
  const value = String(status ?? "").trim();
  if (!value) return true;
  return !/^rejected$/i.test(value) && !/^inactive$/i.test(value);
}

function inScope(row: Row, orgId?: EntityId, locationId?: EntityId) {
  if (orgId && String(row["orgId"]) !== String(orgId)) return false;
  if (locationId != null && String(locationId) !== "" && String(locationId) !== "all" && String(row["locationId"]) !== String(locationId)) {
    return false;
  }
  return true;
}

export function scopedExpenses(expenses: Row[], range: PeriodRange, orgId?: EntityId, locationId?: EntityId) {
  return expenses.filter((row) => {
    if (!countsTowardProfit(row["status"])) return false;
    if (!inScope(row, orgId, locationId)) return false;
    return inPeriod(String(row["date"] ?? ""), range);
  });
}

export function scopedCommissions(commissions: Row[], range: PeriodRange, orgId?: EntityId, locationId?: EntityId) {
  return commissions.filter((row) => {
    if (!countsTowardProfit(row["status"])) return false;
    if (!inScope(row, orgId, locationId)) return false;
    return inPeriod(String(row["date"] ?? ""), range);
  });
}

export function summarizeProfit(invoices: Row[], expenses: Row[], commissions: Row[]): ProfitSummary {
  const collectedRevenue = Math.round(invoices.reduce((s, i) => s + Number(i["total"] ?? 0), 0));
  const tax = Math.round(invoices.reduce((s, i) => s + Number(i["tax"] ?? 0), 0));
  const netRevenue = Math.round(invoices.reduce((s, i) => s + invoiceNetRevenueExGst(i), 0));
  const expenseTotal = Math.round(expenses.reduce((s, e) => s + Number(e["amount"] ?? 0), 0));
  const staffCommissions = Math.round(commissions.reduce((s, c) => s + Number(c["amount"] ?? 0), 0));
  return {
    collectedRevenue,
    tax,
    netRevenue,
    expenses: expenseTotal,
    staffCommissions,
    netProfit: Math.round(netRevenue - expenseTotal - staffCommissions),
  };
}

export function expensesByCategory(expenses: Row[]): ExpenseCategoryRow[] {
  const map = new Map<string, { amount: number; count: number }>();
  for (const row of expenses) {
    const name = String(row["category"] ?? "").trim() || "Other";
    const prev = map.get(name) ?? { amount: 0, count: 0 };
    map.set(name, { amount: prev.amount + Number(row["amount"] ?? 0), count: prev.count + 1 });
  }
  return [...map.entries()]
    .map(([name, v]) => ({ name, amount: Math.round(v.amount), count: v.count }))
    .sort((a, b) => b.amount - a.amount);
}

export function summarizeSales(invoices: Row[]): SalesSummary {
  const revenue = invoices.reduce((s, i) => s + Number(i["total"] ?? 0), 0);
  const discounts = invoices.reduce((s, i) => s + invoiceDiscountTotal(i), 0);
  const tax = invoices.reduce((s, i) => s + Number(i["tax"] ?? 0), 0);
  const count = invoices.length;
  return {
    revenue: Math.round(revenue),
    invoices: count,
    discounts: Math.round(discounts),
    tax: Math.round(tax),
    avgTicket: count ? Math.round(revenue / count) : 0,
  };
}

export type InvoiceItemPart = { name: string; qty: number; lineValue: number };

/** `Hair Ironing x1 @400` or legacy `Hair Ironing x1` (price then comes from commissions or the catalogue). */
export function parseInvoiceItems(items: string): InvoiceItemPart[] {
  return String(items ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const priceMatch = part.match(/@(\d+(?:\.\d+)?)\s*$/);
      const lineValue = priceMatch ? Number(priceMatch[1]) : 0;
      const rest = part.replace(/@(\d+(?:\.\d+)?)\s*$/, "").trim();
      const qtyMatch = rest.match(/x(\d+)\s*$/i);
      const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
      const name = rest.replace(/\s+x\d+\s*$/i, "").trim() || rest || part;
      return { name, qty, lineValue: Number.isFinite(lineValue) ? lineValue : 0 };
    });
}

function lineWeights(inv: Row, parts: InvoiceItemPart[], commissions: Row[], services: Row[]) {
  const invId = String(inv.id);
  return parts.map((part) => {
    if (part.lineValue > 0) return part.lineValue;
    const fromCommission = commissions
      .filter((c) => String(c["invoiceId"]) === invId && String(c["item"] ?? "").trim().toLowerCase() === part.name.toLowerCase())
      .reduce((sum, c) => sum + Number(c["baseAmount"] ?? 0), 0);
    if (fromCommission > 0) return fromCommission;
    const service = services.find((s) => String(s["name"] ?? "").trim().toLowerCase() === part.name.toLowerCase());
    const price = Number(service?.["price"] ?? 0);
    if (price > 0) return price * (part.qty || 1);
    return 0;
  });
}

/** Split an invoice total across lines in proportion to line value. Remainder goes to the largest fractional share. */
export function allocateByLineValue(total: number, weights: number[]) {
  const roundedTotal = Math.round(total);
  if (!weights.length) return [];
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (sum <= 0) {
    const each = roundedTotal / weights.length;
    const floors = weights.map(() => Math.floor(each));
    let remainder = roundedTotal - floors.reduce((s, n) => s + n, 0);
    for (let i = 0; i < floors.length && remainder > 0; i++) {
      floors[i] = (floors[i] ?? 0) + 1;
      remainder -= 1;
    }
    return floors;
  }
  const raw = weights.map((w) => (roundedTotal * Math.max(0, w)) / sum);
  const floors = raw.map((n) => Math.floor(n));
  let remainder = roundedTotal - floors.reduce((s, n) => s + n, 0);
  const order = raw
    .map((n, i) => ({ i, frac: n - Math.floor(n) }))
    .sort((a, b) => b.frac - a.frac);
  for (const slot of order) {
    if (remainder <= 0) break;
    floors[slot.i] = (floors[slot.i] ?? 0) + 1;
    remainder -= 1;
  }
  return floors;
}

/** Parse invoice lines and attribute invoice.total in proportion to each line's value. */
export function revenueByServices(invoices: Row[], commissions: Row[] = [], services: Row[] = []): RevenueRow[] {
  const map = new Map<string, { revenue: number; count: number }>();
  for (const inv of invoices) {
    const share = Number(inv["total"] ?? 0);
    const parts = parseInvoiceItems(String(inv["items"] ?? ""));
    if (!parts.length) {
      const key = "Other";
      const prev = map.get(key) ?? { revenue: 0, count: 0 };
      map.set(key, { revenue: prev.revenue + share, count: prev.count + 1 });
      continue;
    }
    const weights = lineWeights(inv, parts, commissions, services);
    const amounts = allocateByLineValue(share, weights);
    parts.forEach((part, i) => {
      const prev = map.get(part.name) ?? { revenue: 0, count: 0 };
      map.set(part.name, { revenue: prev.revenue + (amounts[i] ?? 0), count: prev.count + (part.qty || 1) });
    });
  }
  return [...map.entries()]
    .map(([name, v]) => ({ name, revenue: Math.round(v.revenue), count: v.count }))
    .sort((a, b) => b.revenue - a.revenue);
}

export function revenueByStylists(commissions: Row[], invoices: Row[], range: PeriodRange, staff: Row[]) {
  const invIds = new Set(invoices.map((i) => String(i.id)));
  const map = new Map<string, { revenue: number; count: number }>();
  for (const cm of commissions) {
    if (!invIds.has(String(cm["invoiceId"]))) continue;
    if (!inPeriod(String(cm["date"] ?? ""), range)) continue;
    const staffId = String(cm["staffId"] ?? "");
    const person = staff.find((s) => String(s.id) === staffId);
    const name = String(person?.["name"] ?? cm["staff"] ?? (staffId || "Unassigned"));
    const base = Number(cm["baseAmount"] ?? 0);
    const prev = map.get(name) ?? { revenue: 0, count: 0 };
    map.set(name, { revenue: prev.revenue + base, count: prev.count + 1 });
  }
  return [...map.entries()]
    .map(([name, v]) => ({ name, revenue: Math.round(v.revenue), count: v.count }))
    .sort((a, b) => b.revenue - a.revenue);
}

export const PERIOD_OPTIONS: { value: ReportPeriod; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "half", label: "Half year" },
  { value: "year", label: "Year" },
];
