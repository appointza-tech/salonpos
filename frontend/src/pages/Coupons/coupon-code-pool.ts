import type { EntityId } from "@/ids";
import { sameId } from "@/ids";
import type { Db, Row } from "@/store";
import type { CouponRule } from "@/pages/Coupons/coupon-schema";
import { VOUCHERS } from "@/pages/Coupons/voucher-local";
import { salonToday } from "@/pages/Book/salon-time";

export type CouponCodeStatus = "Available" | "Issued" | "Used" | "Expired" | "Cancelled";

export type CouponPoolCode = {
  id: string;
  code: string;
  status: CouponCodeStatus;
  poolIndex: number;
  customerId: EntityId;
  customerName: string;
  customerPhone: string;
  issuedAt: string;
  redeemedAt: string;
  invoiceId: EntityId;
  discountAmount: number;
  locationId: EntityId;
  locationName: string;
};

export type CouponPoolStats = {
  total: number;
  used: number;
  unused: number;
  available: number;
  issued: number;
  expired: number;
  cancelled: number;
  remaining: number;
};

function str(row: Row, key: string, fallback = "") {
  return String(row[key] ?? fallback);
}

export function couponQuantity(coupon: Row) {
  const qty = Number(coupon["couponQuantity"] ?? coupon["totalUsageLimit"] ?? 0);
  return Math.max(0, Math.floor(qty));
}

export function buildPoolCode(coupon: Row, sequenceIndex: number) {
  const prefix = str(coupon, "codePrefix", str(coupon, "code", "CPN"))
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase() || "CPN";
  const suffix = str(coupon, "codeSuffix").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const start = Math.max(1, Math.floor(Number(coupon["codeStartNumber"] ?? 1)));
  const length = Math.max(3, Math.floor(Number(coupon["codeLength"] ?? 4)));
  const num = start + sequenceIndex - 1;
  const core = `${prefix}${String(num).padStart(length, "0")}`;
  return suffix ? `${core}-${suffix}` : core;
}

export function previewPoolCodes(coupon: Row, count = 3) {
  const limit = Math.min(count, couponQuantity(coupon));
  return Array.from({ length: limit }, (_, i) => buildPoolCode(coupon, i + 1));
}

function isSchemeExpired(coupon: CouponRule | Row, at = new Date()) {
  const end = str(coupon, "validityEnd");
  if (!end) return false;
  return end < salonToday(at);
}

export function resolvePoolCodeStatus(voucher: Row, scheme?: CouponRule | Row): CouponCodeStatus {
  if (str(voucher, "status") === "Cancelled") return "Cancelled";
  const billed = (() => {
    const bill = voucher["billId"];
    const inv = voucher["invoiceId"];
    const has = (v: unknown) => v !== undefined && v !== null && v !== "" && v !== 0 && v !== "0";
    return has(bill) || has(inv);
  })();
  if (str(voucher, "status") === "Redeemed" || billed) return "Used";
  const customerId = str(voucher, "issueTo") || str(voucher, "customerId");
  if (scheme && isSchemeExpired(scheme) && str(voucher, "poolGenerated") === "Yes") return "Expired";
  if (customerId && customerId !== "0") return "Issued";
  return "Available";
}

export function poolCodesForCoupon(db: Db, couponId: EntityId): Row[] {
  return (db[VOUCHERS] ?? []).filter((v) => sameId(v["couponId"], couponId));
}

export function shouldGenerateCodePool(coupon: Row) {
  if (String(coupon["autoGenerateCodes"] ?? "Yes") === "No") return false;
  return couponQuantity(coupon) > 0;
}

export function hasCodePoolConfigured(coupon: Row) {
  return shouldGenerateCodePool(coupon);
}

export function couponPoolStats(db: Db, couponId: EntityId, scheme?: CouponRule | Row): CouponPoolStats {
  const row = scheme as Row | undefined;
  if (row && Number(row.poolTotal) > 0) {
    const total = Number(row.poolTotal);
    const used = Number(row.poolUsed ?? 0);
    const available = Number(row.poolAvailable ?? 0);
    const expired = Number(row.poolExpired ?? 0);
    const cancelled = Number(row.poolCancelled ?? 0);
    return {
      total,
      used,
      unused: available + Math.max(0, total - used - available - expired - cancelled),
      available,
      issued: Math.max(0, total - used - available - expired - cancelled),
      expired,
      cancelled,
      remaining: available,
    };
  }
  const rows = poolCodesForCoupon(db, couponId);
  const expected = scheme ? couponQuantity(scheme as Row) : rows.length;
  let used = 0;
  let available = 0;
  let issued = 0;
  let expired = 0;
  let cancelled = 0;

  for (const v of rows) {
    const status = resolvePoolCodeStatus(v, scheme);
    if (status === "Used") used += 1;
    else if (status === "Available") available += 1;
    else if (status === "Issued") issued += 1;
    else if (status === "Expired") expired += 1;
    else if (status === "Cancelled") cancelled += 1;
  }

  const total = Math.max(expected, rows.length);
  const unused = available + issued;
  const remaining = available;

  return { total, used, unused, available, issued, expired, cancelled, remaining };
}

export function listCouponPoolCodes(
  db: Db,
  couponId: EntityId,
  scheme?: CouponRule | Row,
  locations?: { locationId: EntityId; name: string }[],
): CouponPoolCode[] {
  const customers = db["customers"] ?? [];
  const customerById = new Map(customers.map((c) => [String(c.id), c]));
  const locName = (id: string) => locations?.find((l) => l.locationId === id)?.name ?? id;

  return poolCodesForCoupon(db, couponId)
    .map((v) => {
      const customerIdRaw = str(v, "issueTo") || str(v, "customerId");
      const customerId = customerIdRaw === "0" ? "" : customerIdRaw;
      const customer = customerId ? customerById.get(customerId) : undefined;
      const status = resolvePoolCodeStatus(v, scheme);
      const locId = str(v, "redeemedLocationId", str(v, "locationId"));
      return {
        id: String(v.id),
        code: str(v, "code"),
        status,
        poolIndex: Number(v["poolIndex"] ?? 0),
        customerId,
        customerName: customer ? str(customer, "name", "Guest") : "—",
        customerPhone: customer ? str(customer, "phone") : "",
        issuedAt: str(v, "issuedAt"),
        redeemedAt: str(v, "redeemedAt"),
        invoiceId: str(v, "invoiceId") || str(v, "billId"),
        discountAmount: Number(v["discountAmount"] ?? 0),
        locationId: locId,
        locationName: locId ? locName(locId) : "—",
      };
    })
    .sort((a, b) => a.poolIndex - b.poolIndex || a.code.localeCompare(b.code));
}

/** Pool codes for auto-generated schemes are created only on the server (Voucher/Save). */
export function serverGeneratesCodePool(coupon: Row) {
  return shouldGenerateCodePool(coupon) && String(coupon["autoGenerateCodes"] ?? "Yes") !== "No";
}

export async function syncCouponCodePool(
  store: { db: Db; create: (collection: string, row: Row) => Promise<Row | void> | Row | void },
  coupon: Row,
): Promise<{ generated: number; total: number }> {
  if (serverGeneratesCodePool(coupon)) {
    return { generated: 0, total: poolCodesForCoupon(store.db, coupon.id).length };
  }
  if (!shouldGenerateCodePool(coupon)) return { generated: 0, total: 0 };

  const couponId = coupon.id;
  const limit = Math.min(couponQuantity(coupon), 500);
  if (!limit) return { generated: 0, total: 0 };

  const existing = poolCodesForCoupon(store.db, couponId);
  const byIndex = new Map<number, Row>();
  const usedCodes = new Set<string>();

  for (const row of store.db[VOUCHERS] ?? []) {
    usedCodes.add(str(row, "code").toLowerCase());
  }

  for (const v of existing) {
    const idx = Number(v["poolIndex"] ?? 0);
    if (idx > 0) byIndex.set(idx, v);
  }

  let generated = 0;

  for (let i = 1; i <= limit; i++) {
    if (byIndex.has(i)) continue;

    let code = buildPoolCode(coupon, i);
    let attempt = 0;
    while (usedCodes.has(code.toLowerCase()) && attempt < 8) {
      code = `${buildPoolCode(coupon, i)}${attempt + 1}`;
      attempt += 1;
    }
    if (usedCodes.has(code.toLowerCase())) continue;

    const voucher: Row = {
      id: 0,
      orgId: Number(coupon["orgId"]) || 0,
      locationId: Number(coupon["locationId"]) || 0,
      couponId: Number(couponId) || 0,
      code,
      voucherType: "Coupon",
      amount: 0,
      issueTo: "",
      customerId: 0,
      billId: 0,
      invoiceId: 0,
      status: "Available",
      unlimited: "No",
      issuedAt: "",
      redeemedAt: "",
      schemeCode: str(coupon, "codePrefix", str(coupon, "code")),
      schemeTitle: String(coupon["title"] ?? ""),
      poolIndex: i,
      poolGenerated: "Yes",
    };

    try {
      await store.create(VOUCHERS, voucher);
      usedCodes.add(code.toLowerCase());
      generated += 1;
    } catch {
      break;
    }
  }

  return { generated, total: limit };
}

export function couponHasCodePool(db: Db, couponId: EntityId) {
  return poolCodesForCoupon(db, couponId).some((v) => str(v, "poolGenerated") === "Yes");
}

/** Scheme reference codes stay valid at POS even when a unique-code pool also exists. */
export function isMasterSchemeCodeRedeemable(_db: Db, _coupon: Row) {
  return true;
}

export function discountTypeLabel(type: string) {
  if (type === "percentage") return "Percentage";
  if (type === "fixed_amount") return "Flat Amount";
  if (type === "slab_based") return "Slab-Based";
  if (type === "flat_price") return "Flat Price";
  if (type === "buy_x_get_y") return "Buy X Get Y";
  if (type === "free_service") return "Free Service";
  if (type === "free_addon") return "Free Add-on";
  return type.replace(/_/g, " ");
}
