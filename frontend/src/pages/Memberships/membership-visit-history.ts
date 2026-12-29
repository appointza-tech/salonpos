import type { Row } from "@/store";
import { planForEnrollment } from "@/pages/Memberships/membership";

export type MembershipVisitRow = {
  key: string;
  date: string;
  customerId: string;
  customerName: string;
  membershipId: string;
  planName: string;
  invoiceId: string;
  invoiceNo: string;
  services: string;
  type: "Included" | "Discount";
  benefitAmount: number;
  locationId: string;
};

export function isMembershipSaleInvoice(inv: Row): boolean {
  return String(inv["items"] ?? "").trimStart().startsWith("Membership ·");
}

function planNameOf(membershipId: string, memberships: Row[], plans: Row[], planId?: unknown): string {
  const mem = memberships.find((m) => String(m.id) === membershipId);
  if (mem) return String(planForEnrollment(mem, plans)?.["name"] ?? mem["plan"] ?? "—");
  const plan = plans.find((p) => String(p.id) === String(planId ?? ""));
  return plan ? String(plan["name"] ?? "—") : "—";
}

/**
 * Membership visit history: recorded usage rows (free services + membership discounts),
 * plus past bills with a membership benefit that were never recorded (before usage recording existed).
 */
export function buildMembershipVisitHistory(input: {
  usage: Row[];
  invoices: Row[];
  memberships: Row[];
  plans: Row[];
  customers: Row[];
}): MembershipVisitRow[] {
  const { usage, invoices, memberships, plans, customers } = input;
  const invoiceById = new Map(invoices.map((i) => [String(i.id), i]));
  const customerName = (id: unknown, fallback?: unknown) => {
    const c = customers.find((x) => String(x.id) === String(id ?? ""));
    return c ? String(c["name"] ?? "") : String(fallback ?? "") || "—";
  };
  const invoiceNo = (id: unknown) => {
    const inv = invoiceById.get(String(id ?? ""));
    const stored = String(inv?.["invoiceNo"] ?? "").trim();
    if (stored) return stored;
    return Number(id) > 0 ? `INV-${id}` : "—";
  };

  const rows: MembershipVisitRow[] = [];
  const recordedInvoices = new Set<string>();
  for (const u of usage) {
    if (String(u["status"] ?? "") === "Inactive") continue;
    const invoiceId = String(u["invoiceId"] ?? "");
    if (invoiceId && invoiceId !== "0") recordedInvoices.add(invoiceId);
    const type = String(u["type"] ?? "") === "Discount" ? "Discount" : "Included";
    const qty = Number(u["quantity"] ?? 1) || 1;
    rows.push({
      key: `u-${u.id}`,
      date: String(u["usedOn"] ?? u["createdon"] ?? "").slice(0, 10),
      customerId: String(u["customerId"] ?? ""),
      customerName: customerName(u["customerId"]),
      membershipId: String(u["membershipId"] ?? ""),
      planName: planNameOf(String(u["membershipId"] ?? ""), memberships, plans, u["planId"]),
      invoiceId: invoiceId && invoiceId !== "0" ? invoiceId : "",
      invoiceNo: invoiceNo(invoiceId),
      services: `${qty}× ${String(u["serviceName"] ?? "Service")}`,
      type,
      benefitAmount: Number(u["benefitAmount"] ?? 0) || 0,
      locationId: String(u["locationId"] ?? ""),
    });
  }

  for (const inv of invoices) {
    const benefit = Number(inv["membershipDiscount"] ?? 0) || 0;
    if (benefit <= 0) continue;
    const status = String(inv["status"] ?? "");
    if (status === "Inactive" || status === "Refunded") continue;
    if (recordedInvoices.has(String(inv.id))) continue;
    if (isMembershipSaleInvoice(inv)) continue;
    let membershipId = String(inv["membershipId"] ?? "");
    if (!membershipId || membershipId === "0") {
      const m = memberships.find((x) => String(x["customerId"]) === String(inv["customerId"] ?? ""));
      membershipId = m ? String(m.id) : "";
    }
    rows.push({
      key: `i-${inv.id}`,
      date: String(inv["date"] ?? "").slice(0, 10),
      customerId: String(inv["customerId"] ?? ""),
      customerName: customerName(inv["customerId"], inv["customer"]),
      membershipId,
      planName: planNameOf(membershipId, memberships, plans),
      invoiceId: String(inv.id),
      invoiceNo: invoiceNo(inv.id),
      services: String(inv["items"] ?? ""),
      type: "Discount",
      benefitAmount: benefit,
      locationId: String(inv["locationId"] ?? ""),
    });
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
}

/** Benefit label for a plan: free visits, discount, or both. Null when the plan has no free services and no discount. */
export function membershipPlanBenefitLabel(plan: Row | null | undefined, isLive = true): string | null {
  if (!plan) return null;
  const included = String(plan["includedMatch"] ?? "").trim();
  const limit = Number(plan["includedLimit"] ?? 0) || 0;
  const extraPct = Number(plan["extraDiscountPct"] ?? 0) || 0;
  const retailPct = Number(plan["retailDiscountPct"] ?? 0) || 0;
  const parts: string[] = [];
  if (included) parts.push(limit > 0 ? `${limit} free visits` : "Unlimited free services");
  if (extraPct > 0) parts.push(`${extraPct}% off selected services`);
  if (retailPct > 0) parts.push(`${retailPct}% off products`);
  if (parts.length === 0) return null;
  const label = parts.join(" · ");
  return isLive ? label : `${label} (inactive)`;
}
