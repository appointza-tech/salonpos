import { useCallback, useEffect, useRef, useState } from "react";
import { useData, type Row } from "@/store";
import { useTenant } from "@/tenant";
import type { LoyaltyRule } from "@/pages/Loyalty/loyalty-rules";
import type { RewardRefs } from "@/pages/Loyalty/rewards/reward-quote";
import type { MembershipBenefit } from "@/pages/Memberships/membership";
import type { AppliedCouponLine } from "@/pages/Coupons/coupon-pos";
import { useStockService } from "@/pages/Inventory/stock";
import { quoteUnifiedSale } from "@/pages/Pos/business/discount-engine";
import { registerBusinessHandlers } from "@/pages/Pos/business/handlers";
import { invoiceService } from "@/services/invoice.service";
import type { InvoiceBillLine, InvoiceCompleteSaleReq, InvoiceQuoteReq } from "@/model/invoices";
import type { EntityId } from "@/ids";
import { idNum } from "@/ids";
import { mergeFranchiseGstin, readBillSettingsForOutlet } from "@/pages/Settings/bill-settings";

export type BillLine = {
  id: string;
  kind: "service" | "product";
  name: string;
  price: number;
  gstRate: number;
  qty: number;
  commission: number;
  staff: string;
  staffId: EntityId;
};

export type SaleInput = {
  customer: Row;
  lines: BillLine[];
  discount: number;
  pointsRedeemed: number;
  payment: string;
  appointmentId?: string;
  rewards?: RewardRefs;
  couponCodes?: string[];
  clientRequestId?: string;
};

export type CartQuote = {
  subtotal: number;
  membershipDiscount: number;
  rewardDiscount: number;
  rewardLines: { label: string; amount: number }[];
  couponDiscount: number;
  couponLines: AppliedCouponLine[];
  otherDiscount: number;
  loyaltyValue: number;
  taxable: number;
  tax: number;
  total: number;
  pointsToEarn: number;
  membership: Row | null;
  plan: Row | null;
  benefit: MembershipBenefit;
  rule: LoyaltyRule;
};

export function toApiId(v: EntityId | undefined | null): number {
  return idNum(v);
}

function toApiLines(lines: BillLine[]): InvoiceBillLine[] {
  return lines.map((l) => ({
    id: toApiId(l.id),
    kind: l.kind,
    name: l.name,
    price: l.price,
    gstRate: l.gstRate,
    qty: l.qty,
    commission: l.commission,
    staff: l.staff,
    staffId: toApiId(l.staffId),
  }));
}

function toQuoteReq(
  input: {
    customer: Row;
    lines: BillLine[];
    discount: number;
    pointsRedeemed: number;
    payment: string;
    rewards?: RewardRefs;
    couponCodes?: string[];
    appointmentId?: string;
    clientRequestId?: string;
  },
  ctx: {
    orgId: EntityId;
    locationId: EntityId | "all";
    outletName: string;
    pricesIncludeGst?: boolean;
    defaultGstRate?: number;
  },
): InvoiceCompleteSaleReq {
  return {
    orgId: toApiId(ctx.orgId),
    locationId: toApiId(ctx.locationId),
    customerId: toApiId(input.customer.id),
    lines: toApiLines(input.lines),
    discount: input.discount,
    pointsRedeemed: input.pointsRedeemed,
    payment: input.payment,
      rewards: {
        wheelSpinId: toApiId(input.rewards?.wheelSpinId),
        scratchPlayId: toApiId(input.rewards?.scratchPlayId),
        offerRedemptionId: toApiId(input.rewards?.offerRedemptionId),
        partnerCouponId: toApiId(input.rewards?.partnerCouponId),
      },
    couponCodes: input.couponCodes ?? [],
    outletName: ctx.outletName,
    appointmentId: toApiId(input.appointmentId),
    clientRequestId: input.clientRequestId ?? "",
    pricesIncludeGst: Boolean(ctx.pricesIncludeGst),
    defaultGstRate: Number(ctx.defaultGstRate) || 0,
  };
}

function mergeQuote(api: Awaited<ReturnType<typeof invoiceService.quote>>, local: CartQuote): CartQuote {
  if (api.errorMessage) return local;
  if ((Number(api.rewardDiscount) || 0) === 0 && local.rewardDiscount > 0) return local;

  const apiCoupon = Number(api.couponDiscount) || 0;
  const localCoupon = Number(local.couponDiscount) || 0;
  const couponDiscount = apiCoupon > 0 ? apiCoupon : localCoupon;
  const couponLines =
    apiCoupon > 0 && (local.couponLines?.length ?? 0) > 0
      ? local.couponLines
      : local.couponLines ?? [];
  const couponsTrustLocal = localCoupon > 0 && apiCoupon === 0;

  if (couponsTrustLocal) {
    return {
      ...local,
      subtotal: api.subtotal,
      membershipDiscount: api.membershipDiscount,
      rewardDiscount: api.rewardDiscount,
      rewardLines: api.rewardLines ?? local.rewardLines,
      couponDiscount: localCoupon,
      couponLines,
      otherDiscount: api.otherDiscount,
      loyaltyValue: api.loyaltyValue,
      pointsToEarn: api.pointsToEarn,
      rule: {
        ...local.rule,
        rupeesPerPoint: api.rupeesPerPoint > 0 ? api.rupeesPerPoint : local.rule.rupeesPerPoint,
      },
    };
  }

  const apiTax = Number(api.tax) || 0;
  const keepLocalGst = apiTax === 0 && local.tax > 0;
  return {
    ...local,
    subtotal: api.subtotal,
    membershipDiscount: api.membershipDiscount,
    rewardDiscount: api.rewardDiscount,
    rewardLines: api.rewardLines ?? [],
    couponDiscount,
    couponLines,
    otherDiscount: api.otherDiscount,
    loyaltyValue: api.loyaltyValue,
    taxable: keepLocalGst ? local.taxable : api.taxable,
    tax: keepLocalGst ? local.tax : apiTax,
    total: keepLocalGst ? local.total : api.total,
    pointsToEarn: api.pointsToEarn,
    rule: {
      ...local.rule,
      rupeesPerPoint: api.rupeesPerPoint > 0 ? api.rupeesPerPoint : local.rule.rupeesPerPoint,
    },
  };
}

function lineGstRate(line: BillLine, fallback: number) {
  const n = Number(line.gstRate);
  if (Number.isFinite(n) && n > 0) return n;
  const f = Number(fallback) || 0;
  return f > 0 ? f : 0;
}

export function billTotals(
  lines: BillLine[],
  discount: number,
  membershipDiscount: number,
  rewardDiscount: number,
  pointsValue: number,
  opts?: { pricesIncludeGst?: boolean; defaultGstRate?: number },
) {
  const fallback = Number(opts?.defaultGstRate) || 0;
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const deductions = Math.min(discount + membershipDiscount + rewardDiscount + pointsValue, subtotal);
  const after = Math.max(subtotal - deductions, 0);
  if (opts?.pricesIncludeGst) {
    const tax = lines.reduce((s, l) => {
      const share = subtotal ? (l.price * l.qty) / subtotal : 0;
      const lineTotal = after * share;
      const rate = lineGstRate(l, fallback);
      if (rate <= 0) return s;
      const taxable = lineTotal / (1 + rate / 100);
      return s + (lineTotal - taxable);
    }, 0);
    return { subtotal, deductions, taxable: after - tax, tax, total: after };
  }
  const tax = lines.reduce((s, l) => {
    const share = subtotal ? (l.price * l.qty) / subtotal : 0;
    return s + after * share * (lineGstRate(l, fallback) / 100);
  }, 0);
  return { subtotal, deductions, taxable: after, tax, total: after + tax };
}

export function quoteSale(
  input: {
    customer: Row | null;
    lines: BillLine[];
    discount: number;
    pointsRedeemed: number;
    rewards?: RewardRefs;
    couponCodes?: string[];
    paymentMethod?: string;
    staffId?: string;
  },
  db: Record<string, Row[]>,
  ctx: { orgId: EntityId; locationId: EntityId | "all"; pricesIncludeGst?: boolean; defaultGstRate?: number },
): CartQuote {
  return quoteUnifiedSale(
    {
      customer: input.customer,
      lines: input.lines,
      discount: input.discount,
      pointsRedeemed: input.pointsRedeemed,
      rewards: input.rewards,
      couponCodes: input.couponCodes,
      paymentMethod: input.paymentMethod,
      staffId: input.staffId,
    },
    db,
    {
      orgId: ctx.orgId,
      locationId: ctx.locationId === "all" ? ("" as EntityId) : ctx.locationId,
      pricesIncludeGst: ctx.pricesIncludeGst,
      defaultGstRate: ctx.defaultGstRate,
    },
  );
}

export function useSaleQuote(
  input: {
    customer: Row | null;
    lines: BillLine[];
    discount: number;
    pointsRedeemed: number;
    rewards?: RewardRefs;
    couponCodes?: string[];
    paymentMethod?: string;
    staffId?: string;
  },
  db: Record<string, Row[]>,
  ctx: { orgId: EntityId; locationId: EntityId | "all"; pricesIncludeGst?: boolean; defaultGstRate?: number },
) {
  const localQuote = quoteSale(input, db, ctx);
  const [quote, setQuote] = useState<CartQuote>(localQuote);
  const [loading, setLoading] = useState(false);
  const quoteSeqRef = useRef(0);

  const linesKey = JSON.stringify(input.lines);
  const rewardsKey = JSON.stringify(input.rewards ?? {});
  const couponsKey = JSON.stringify(input.couponCodes ?? []);

  useEffect(() => {
    const local = quoteSale(input, db, ctx);
    if (!input.customer || input.lines.length === 0) {
      setQuote(local);
      setLoading(false);
      return;
    }

    setLoading(true);
    const seq = ++quoteSeqRef.current;

    const req: InvoiceQuoteReq = {
      orgId: toApiId(ctx.orgId),
      locationId: toApiId(ctx.locationId),
      customerId: toApiId(input.customer.id),
      lines: toApiLines(input.lines),
      discount: input.discount,
      pointsRedeemed: input.pointsRedeemed,
      payment: input.paymentMethod ?? "",
      rewards: {
        wheelSpinId: toApiId(input.rewards?.wheelSpinId),
        scratchPlayId: toApiId(input.rewards?.scratchPlayId),
        offerRedemptionId: toApiId(input.rewards?.offerRedemptionId),
        partnerCouponId: toApiId(input.rewards?.partnerCouponId),
      },
      couponCodes: input.couponCodes ?? [],
      outletName: "",
      pricesIncludeGst: Boolean(ctx.pricesIncludeGst),
      defaultGstRate: Number(ctx.defaultGstRate) || 0,
    };

    const timer = window.setTimeout(async () => {
      try {
        const apiQuote = await invoiceService.quote(req);
        if (seq !== quoteSeqRef.current) return;
        setQuote(mergeQuote(apiQuote, local));
      } catch {
        if (seq !== quoteSeqRef.current) return;
        setQuote(local);
      } finally {
        if (seq === quoteSeqRef.current) setLoading(false);
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [
    input.customer?.id,
    linesKey,
    input.discount,
    input.pointsRedeemed,
    rewardsKey,
    couponsKey,
    input.paymentMethod,
    input.staffId,
    ctx.orgId,
    ctx.locationId,
    ctx.pricesIncludeGst,
    ctx.defaultGstRate,
    db,
  ]);

  return { quote, loading };
}

export const AUDIT = "auditLog";
export const MEMBERSHIP_USAGE = "membershipUsage";

export function usePostSale() {
  const { allRows, create, update, applyCache, orgId, reload } = useData();
  const { org, location, locationId } = useTenant();
  const stock = useStockService();

  useEffect(() => {
    registerBusinessHandlers();
  }, []);

  return useCallback(
    async (input: SaleInput) => {
      const orgRow = (allRows["organizations"] ?? []).find((o) => String(o["orgId"]) === String(org.orgId));
      const billLoc =
        locationId === "all"
          ? String(input.customer["locationId"] ?? location?.locationId ?? "0")
          : String(locationId);
      const bill = mergeFranchiseGstin(
        readBillSettingsForOutlet(orgRow, org.orgId, billLoc),
        allRows["franchises"],
        billLoc,
      );
      const tenant = {
        orgId: org.orgId,
        locationId,
        outletName: location?.name ?? String(input.customer["outlet"] ?? "All"),
        pricesIncludeGst: Number(bill.defaultGstRate) > 0 && Boolean(bill.pricesIncludeGst),
        defaultGstRate: Number(bill.defaultGstRate) || 0,
      };

      const stockErr = await stock.assertCanIssue(input.lines);
      if (stockErr) {
        const quote = quoteSale(input, allRows, tenant);
        return {
          invoice: null,
          quote,
          earned: 0,
          pointsAfter: Number(input.customer["points"] ?? 0),
          error: stockErr,
        };
      }

      try {
        const res = await invoiceService.completeSale(toQuoteReq(input, tenant));
        if (res.errorMessage) {
          const quote = quoteSale(input, allRows, tenant);
          return {
            invoice: null,
            quote,
            earned: 0,
            pointsAfter: Number(input.customer["points"] ?? 0),
            error: res.errorMessage,
          };
        }

        const quote = mergeQuote(res.quote, quoteSale(input, allRows, tenant));
        const invoice: Row = {
          id: String(res.invoice.id),
          orgId: String(res.invoice.orgId || orgId),
          customerId: String(res.invoice.customerId),
          customer: res.invoice.customer,
          membershipId: String(res.invoice.membershipId ?? ""),
          outlet: res.invoice.outlet,
          date: res.invoice.date,
          items: res.invoice.items,
          subtotal: res.invoice.subtotal,
          discount: res.invoice.discount,
          membershipDiscount: res.invoice.membershipDiscount ?? quote.membershipDiscount,
          couponDiscount: res.invoice.couponDiscount ?? quote.couponDiscount,
          rewardDiscount: res.invoice.rewardDiscount ?? quote.rewardDiscount,
          pointsValue: res.invoice.pointsValue ?? quote.loyaltyValue,
          gstRate: res.invoice.gstRate,
          tax: res.invoice.tax,
          total: res.invoice.total,
          payment: res.invoice.payment,
          status: res.invoice.status,
          locationId: String(res.invoice.locationId),
          pointsEarned: res.pointsEarned,
          pointsRedeemed: quote.loyaltyValue > 0 ? input.pointsRedeemed : 0,
        };

        const customerId = String(input.customer.id);
        const visitDate = String(res.invoice.date ?? "").slice(0, 10);
        applyCache((prev) => ({
          ...prev,
          invoices: [invoice, ...(prev["invoices"] ?? [])],
          customers: (prev["customers"] ?? []).map((c) =>
            String(c.id) === customerId
              ? {
                  ...c,
                  points: res.pointsAfter,
                  lastVisit: visitDate || c["lastVisit"],
                  totalVisits: Number(c["totalVisits"] ?? 0) + 1,
                }
              : c,
          ),
        }));
        await stock.refreshRemaining();
        await reload();

        return {
          invoice,
          quote,
          earned: res.pointsEarned,
          pointsAfter: res.pointsAfter,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Checkout failed";
        const quote = quoteSale(input, allRows, tenant);
        return {
          invoice: null,
          quote,
          earned: 0,
          pointsAfter: Number(input.customer["points"] ?? 0),
          error: msg,
        };
      }
    },
    [allRows, create, update, applyCache, orgId, org.orgId, location, locationId, stock, reload],
  );
}

/** Refund a paid invoice — reverses loyalty and marks invoice refunded. */
export async function postInvoiceRefund(
  store: { db: Record<string, Row[]>; create: (c: string, r: Row, o?: string) => void; update: (c: string, id: string, r: Row) => void },
  input: { invoiceId: EntityId; orgId: EntityId; reason?: string },
) {
  try {
    const res = await invoiceService.refund({
      id: toApiId(input.invoiceId),
      orgId: toApiId(input.orgId),
      reason: input.reason ?? "",
    });
    if (res.success) return { ok: true };
    if (res.errorMessage) return { ok: false, error: res.errorMessage };
  } catch {
    /* fall through to local store */
  }

  const invoice = (store.db["invoices"] ?? []).find((i) => String(i.id) === input.invoiceId);
  if (!invoice) return { ok: false, error: "Invoice not found" };
  if (String(invoice["status"]) === "Refunded") return { ok: false, duplicate: true, error: "Already refunded" };

  store.update("invoices", input.invoiceId, { ...invoice, status: "Refunded" });
  store.create(AUDIT, {
    id: `AU-${Date.now()}`,
    at: new Date().toISOString().slice(0, 16).replace("T", " "),
    entity: "Invoice",
    reference: input.invoiceId,
    action: "Refunded",
    detail: input.reason ?? "Invoice refunded",
    locationId: String(invoice["locationId"] ?? ""),
  });

  return { ok: true };
}
