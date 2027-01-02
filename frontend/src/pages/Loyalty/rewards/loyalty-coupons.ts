import type { EntityId } from "@/ids";
import { sameId } from "@/ids";
import type { Db, Row } from "@/store";
import { customerDisplayName } from "@/pages/Customers/customer-lookup";
import { type BillSettings } from "@/pages/Settings/bill-settings";
import { invoiceNumberById } from "@/pages/Invoices/invoice-number";
import { getRewardById } from "@/pages/Loyalty/loyalty-account";
import { CUSTOMER_REWARDS } from "@/pages/Loyalty/rewards/customer-reward-service";
import { resolvePoolCodeStatus } from "@/pages/Coupons/coupon-code-pool";
import { VOUCHERS } from "@/pages/Coupons/voucher-local";

import { salonToday } from "@/pages/Book/salon-time";
export type LoyaltyCouponStatus = "Pending" | "Active" | "Redeemed" | "Expired";

export type LoyaltyCoupon = {
  id: string;
  code: string;
  customerId: EntityId;
  customerName: string;
  type: "Offer" | "Partner" | "Wheel" | "Scratch" | "Stamp" | "Coupon";
  title: string;
  detail: string;
  status: LoyaltyCouponStatus;
  issuedAt: string;
  redeemedAt: string;
  redeemedInvoiceId: string;
  expiresAt: string;
  orgId: EntityId;
  locationId: EntityId;
  refCollection: string;
};

function today() {
  return salonToday();
}

function invoiceRefFromRow(row: Row) {
  for (const key of ["referenceId", "invoiceId", "billId"] as const) {
    const ref = String(row[key] ?? "").trim();
    if (ref && /^\d+$/.test(ref) && Number(ref) > 0) return ref;
  }
  const raw = String(row["redeemedAt"] ?? "").trim().replace(/^Invoice\s+/i, "");
  if (raw && /^\d+$/.test(raw) && Number(raw) > 0) return raw;
  return "";
}

function redeemedInvoiceRef(row: Row, billSettings?: BillSettings, db?: Db) {
  const ref = invoiceRefFromRow(row);
  if (ref) return invoiceNumberById(db?.["invoices"], ref, billSettings?.invoicePrefix);
  const raw = String(row["redeemedAt"] ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return "";
  const fromLabel = raw.replace(/^Invoice\s+/i, "").trim();
  return fromLabel && !/^\d{4}-\d{2}-\d{2}/.test(fromLabel) ? fromLabel : "";
}

function redeemedInvoiceId(row: Row) {
  return invoiceRefFromRow(row);
}

function mapRedeemedAt(row: Row, billSettings?: BillSettings, db?: Db) {
  if (String(row["status"] ?? "") !== "Redeemed" && String(row["status"] ?? "") !== "Used") {
    return { text: String(row["redeemedAt"] ?? ""), invoiceId: "" };
  }
  const inv = redeemedInvoiceRef(row, billSettings, db);
  const raw = redeemedInvoiceId(row);
  return {
    text: inv ? `Invoice ${inv}` : "",
    invoiceId: raw,
  };
}

function normalizeStatus(raw: string, expiresAt: string): LoyaltyCouponStatus {
  if (raw === "Redeemed" || raw === "Used") return "Redeemed";
  if (expiresAt && expiresAt < today()) return "Expired";
  if (raw === "Pending") return "Pending";
  if (raw === "Issued" || raw === "Available" || raw === "Completed" || raw === "Active") return "Active";
  return "Active";
}

function mapSchemeVoucher(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon | null {
  const poolStatus = resolvePoolCodeStatus(row);
  if (poolStatus === "Available" || poolStatus === "Cancelled") return null;
  const rawIssue = String(row["issueTo"] ?? "").trim();
  const customerId = String(row["customerId"] || rawIssue || "");
  if (!customerId || customerId === "0") {
    if (poolStatus !== "Used" && poolStatus !== "Expired") return null;
  }
  const name =
    customerId && customerId !== "0"
      ? customerDisplayName(db, customerId) || "Customer"
      : "Walk-in";
  const status: LoyaltyCouponStatus =
    poolStatus === "Used" ? "Redeemed" : poolStatus === "Expired" ? "Expired" : "Active";
  const redeemed = mapRedeemedAt({ ...row, status }, billSettings, db);
  return {
    id: String(row.id),
    code: String(row["code"] ?? row.id),
    customerId,
    customerName: name,
    type: "Coupon",
    title: String(row["schemeTitle"] ?? "Coupon"),
    detail: String(row["schemeCode"] ?? "Scheme"),
    status,
    issuedAt: String(row["issuedAt"] ?? ""),
    redeemedAt: redeemed.text,
    redeemedInvoiceId: redeemed.invoiceId,
    expiresAt: "",
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: VOUCHERS,
  };
}

function mapOffer(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon {
  const customerId = String(row["customerId"] ?? "");
  const redeemed = mapRedeemedAt(row, billSettings, db);
  return {
    id: String(row.id),
    code: String(row["couponCode"] ?? row.id),
    customerId,
    customerName: customerDisplayName(db, customerId),
    type: "Offer",
    title: String(row["offerTitle"] ?? row["offerId"] ?? "QR offer"),
    detail: String(row["offerType"] ?? "Promotion"),
    status: normalizeStatus(String(row["status"] ?? "Issued"), ""),
    issuedAt: String(row["issuedAt"] ?? ""),
    redeemedAt: redeemed.text,
    redeemedInvoiceId: redeemed.invoiceId,
    expiresAt: "",
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: "qrOfferRedemptions",
  };
}

function mapPartner(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon {
  const customerId = String(row["customerId"] ?? "");
  const redeemed = mapRedeemedAt(row, billSettings, db);
  return {
    id: String(row.id),
    code: String(row["couponCode"] ?? row.id),
    customerId,
    customerName: customerDisplayName(db, customerId),
    type: "Partner",
    title: String(row["offer"] ?? "Partner coupon"),
    detail: String(row["direction"] ?? "Partner"),
    status: normalizeStatus(String(row["status"] ?? "Issued"), ""),
    issuedAt: String(row["issuedAt"] ?? ""),
    redeemedAt: redeemed.text,
    redeemedInvoiceId: redeemed.invoiceId,
    expiresAt: String(row["expiresAt"] ?? ""),
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: "partnerCoupons",
  };
}

function mapWheel(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon | null {
  const prizeType = String(row["rewardType"] ?? "");
  if (prizeType === "Bonus points" || prizeType === "No prize") return null;
  const customerId = String(row["customerId"] ?? "");
  const master = row["rewardId"] ? getRewardById(db, String(row["rewardId"])) : null;
  const redeemed = mapRedeemedAt(row, billSettings, db);
  return {
    id: String(row.id),
    code: String(row["label"] ?? "").trim() || `Wheel #${row.id}`,
    customerId,
    customerName: customerDisplayName(db, customerId),
    type: "Wheel",
    title: String(master?.["name"] ?? row["label"] ?? "Wheel prize"),
    detail: [prizeType, String(row["source"] ?? "").trim(), String(row["spunAt"] ?? row["createdAt"] ?? "").slice(0, 10)]
      .filter(Boolean)
      .join(" · "),
    status: normalizeStatus(String(row["status"] ?? "Pending"), String(row["expiresAt"] ?? "")),
    issuedAt: String(row["spunAt"] ?? row["createdAt"] ?? ""),
    redeemedAt: redeemed.text,
    redeemedInvoiceId: redeemed.invoiceId,
    expiresAt: String(row["expiresAt"] ?? ""),
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: "wheelSpins",
  };
}

function mapScratch(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon | null {
  const prizeType = String(row["rewardType"] ?? "");
  if (prizeType === "Bonus points" || prizeType === "No prize") return null;
  const customerId = String(row["customerId"] ?? "");
  const master = row["rewardId"] ? getRewardById(db, String(row["rewardId"])) : null;
  const redeemed = mapRedeemedAt(row, billSettings, db);
  return {
    id: String(row.id),
    code: String(row["label"] ?? "").trim() || `Scratch #${row.id}`,
    customerId,
    customerName: customerDisplayName(db, customerId),
    type: "Scratch",
    title: String(master?.["name"] ?? row["label"] ?? "Scratch prize"),
    detail: [prizeType, String(row["source"] ?? "").trim(), String(row["createdAt"] ?? "").slice(0, 10)]
      .filter(Boolean)
      .join(" · "),
    status: normalizeStatus(String(row["status"] ?? "Pending"), String(row["expiresAt"] ?? "")),
    issuedAt: String(row["createdAt"] ?? ""),
    redeemedAt: redeemed.text,
    redeemedInvoiceId: redeemed.invoiceId,
    expiresAt: String(row["expiresAt"] ?? ""),
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: "scratchPlays",
  };
}

function mapStamp(db: Db, row: Row, billSettings?: BillSettings): LoyaltyCoupon {
  const customerId = String(row["customerId"] ?? "");
  const master = row["rewardId"] ? getRewardById(db, String(row["rewardId"])) : null;
  return {
    id: String(row.id),
    code: String(row.id),
    customerId,
    customerName: customerDisplayName(db, customerId),
    type: "Stamp",
    title: String(master?.["name"] ?? row["title"] ?? "Stamp reward"),
    detail: String(master?.["description"] ?? row["description"] ?? "Stamp card"),
    status: normalizeStatus(String(row["status"] ?? "Available"), String(row["expiresAt"] ?? "")),
    issuedAt: String(row["issuedAt"] ?? ""),
    redeemedAt: String(row["redeemedAt"] ?? ""),
    redeemedInvoiceId: "",
    expiresAt: String(row["expiresAt"] ?? ""),
    orgId: String(row["orgId"] ?? ""),
    locationId: String(row["locationId"] ?? ""),
    refCollection: CUSTOMER_REWARDS,
  };
}

export function parseIssuedInvoiceId(redeemedAt: string) {
  const m = redeemedAt.match(/^Invoice\s+(.+)$/i);
  return m?.[1]?.trim() ?? "";
}

export function listLoyaltyCoupons(
  db: Db,
  scope?: { orgId?: EntityId; locationId?: EntityId; billSettings?: BillSettings },
): LoyaltyCoupon[] {
  const billSettings = scope?.billSettings;
  const inScope = (row: Row) => {
    if (scope?.orgId && row["orgId"] && !sameId(row["orgId"], scope.orgId)) return false;
    if (scope?.locationId && scope.locationId !== "all" && row["locationId"]) {
      if (Number(row["locationId"]) > 0 && !sameId(row["locationId"], scope.locationId)) return false;
    }
    return true;
  };

  const rows: LoyaltyCoupon[] = [];
  for (const r of db[VOUCHERS] ?? []) {
    if (!inScope(r)) continue;
    const mapped = mapSchemeVoucher(db, r, billSettings);
    if (mapped) rows.push(mapped);
  }
  for (const r of db["qrOfferRedemptions"] ?? []) {
    if (inScope(r)) rows.push(mapOffer(db, r, billSettings));
  }
  for (const r of db["partnerCoupons"] ?? []) {
    if (!inScope(r)) continue;
    if (scope?.orgId && r["orgId"] && !sameId(r["orgId"], scope.orgId)) continue;
    const mapped = mapPartner(db, r, billSettings);
    if (mapped.orgId && scope?.orgId && !sameId(mapped.orgId, scope.orgId)) continue;
    rows.push(mapped);
  }
  for (const r of db["wheelSpins"] ?? []) {
    if (!inScope(r)) continue;
    const mapped = mapWheel(db, r, billSettings);
    if (mapped) rows.push(mapped);
  }
  for (const r of db["scratchPlays"] ?? []) {
    if (!inScope(r)) continue;
    const mapped = mapScratch(db, r, billSettings);
    if (mapped) rows.push(mapped);
  }
  for (const r of db[CUSTOMER_REWARDS] ?? []) {
    if (inScope(r)) rows.push(mapStamp(db, r, billSettings));
  }

  return rows.sort((a, b) =>
    (b.issuedAt || b.redeemedAt).localeCompare(a.issuedAt || a.redeemedAt),
  );
}
