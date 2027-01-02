import { reprintInvoiceNumber, resolveInvoiceNumber } from "@/pages/Invoices/invoice-number";
import { membershipPlanBenefitLabel } from "@/pages/Memberships/membership-visit-history";
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, UserCheck, Plus, Minus, Trash2, Receipt, Send, X, CalendarCheck, CreditCard, Printer, Pin } from "lucide-react";
import { toast } from "sonner";
import { ServiceThumb } from "@/components/ServiceThumb";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/auth";
import { useCollection, useData, type Row } from "@/store";
import { useTenant } from "@/tenant";
import { customersByPhonePrefix, findCustomerByPhoneInOrg, normalizePhone } from "@/pages/Customers/customer-lookup";
import { isValidPhone } from "@/pages/Customers/customer-store";
import { rowToEntity, toRow } from "@/entity-row";
import type { CustomerPosLookupRes, CustomerRes } from "@/model/customers";
import { customerService, mergePosLookup } from "@/services/customer.service";
import { getOrgLoyaltyBalance } from "@/pages/Loyalty/loyalty-service";
import { useWhatsAppSender } from "@/pages/Campaigns/whatsapp";
import { usePostSale, useSaleQuote, type BillLine } from "@/pages/Pos/sale";
import type { RewardRefs } from "@/pages/Loyalty/rewards/reward-quote";
import { describePendingReward } from "@/pages/Loyalty/rewards/pending-reward-label";
import { getCustomerRewardOptions, rewardCustomerIds } from "@/pages/Loyalty/rewards/reward-quote";
import { resolveCustomerRow, resolveAppointmentServiceRows } from "@/pages/Appointments/appointment-resolve";
import { includedVisitProgress } from "@/pages/Memberships/membership";
import { useStockService } from "@/pages/Inventory/stock";
import { recipesForService } from "@/pages/Services/service-recipe";
import { staffIdFromName } from "@/pages/Attendance/hr";
import { PosCouponInput } from "@/components/PosCouponInput";
import { hydrateScratchPrize, hydrateWheelPrize, resolvePrizeService, type PrizeClaim } from "@/pages/PrizeWheel/prize-discount";
import { formatPrizeValue, prizeTypeLabel } from "@/pages/PrizeWheel/prize-help";
import { useT } from "@/i18n/LanguageContext";
import {
  effectiveOutletGstRate,
  invoiceDisplayId,
  mergeFranchiseGstin,
  outletPricesIncludeGst,
  readBillSettingsForOutlet,
  resolveBillSettingsOutletId,
} from "@/pages/Settings/bill-settings";
import { withOutletContactFallback } from "@/pages/Settings/bill-contact";
import { customerSharingOf } from "@/pages/Customers/customer-sharing";
import {
  beginPrintJob,
  cancelPrintJob,
  finishPrintJob,
  formatBillDate,
  printSalonBill,
  printStoredInvoice,
  checkoutDiscountLines,
  type PrintBillInput,
} from "@/pages/Bill/print-bill";
import { rowsAtLocation, servicesAtOutlet } from "@/pages/Book/booking";
import { serviceService } from "@/services/service.service";
import { isExpenseOwnerOrAdmin } from "@/pages/Expenses/expense-approval";

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

type LastPosBill = {
  customerName: string;
  invoiceId: string;
  billNo: string;
  total: number;
  printPayload: PrintBillInput;
};

function lastBillStorageKey(orgId: string | number) {
  return `krios.pos.lastBill.${orgId}`;
}

function readLastPosBill(orgId: string | number): LastPosBill | null {
  try {
    const raw = sessionStorage.getItem(lastBillStorageKey(orgId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastPosBill;
    if (!parsed?.billNo || !parsed.printPayload) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLastPosBill(orgId: string | number, bill: LastPosBill) {
  try {
    sessionStorage.setItem(lastBillStorageKey(orgId), JSON.stringify(bill));
  } catch {
    /* quota / private mode */
  }
}

function billLinesFromAppointment(prefill: Row, catalog: Row[], staffRows: Row[], defaultGst = 5): BillLine[] {
  const lines = resolveAppointmentServiceRows(prefill, catalog);
  const staffName = String(prefill["staff"] ?? "");
  const staffId = String(prefill["staffId"] || staffIdFromName(staffRows, staffName) || "");
  return lines.map((s) => ({
    id: String(s.id),
    kind: "service" as const,
    name: String(s["name"]),
    price: Number(s["price"] ?? 0),
    gstRate: defaultGst,
    qty: 1,
    commission: Number(s["commission"] ?? 10),
    staff: staffName,
    staffId,
  }));
}

function phoneFromAppointment(prefill: Row | null, customers: Row[]) {
  if (!prefill) return "";
  const fromCustomer = resolveCustomerRow(prefill, customers);
  const fromRow = normalizePhone(String(fromCustomer?.["phone"] ?? ""));
  if (fromRow.length >= 10) return fromRow;
  const notes = `${prefill["notes"] ?? ""} ${prefill["customer"] ?? ""}`;
  const digits = notes.replace(/\D/g, "");
  const last10 = digits.slice(-10);
  return last10.length === 10 ? last10 : "";
}

export function PosTerminal({ prefill, onBilled }: { prefill?: Row | null; onBilled?: () => void }) {
  const { user } = useAuth();
  const { org, location, locationId, scopeLabel, setLocationId } = useTenant();
  const { allRows, applyCache } = useData();
  const needsOutlet = locationId === "all";
  const [outletPick, setOutletPick] = useState("");
  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(org.orgId)),
    [allRows, org.orgId],
  );
  const { rows: customers } = useCollection("customers", { autoload: false });
  const { rows: services } = useCollection("services");
  const { rows: products } = useCollection("inventory");
  const { rows: staff } = useCollection("staff", { autoload: false });
  useCollection("franchises");
  useCollection("wheelSegments");
  useCollection("scratchPrizes");
  useCollection("vouchers");
  useCollection("coupons");
  useCollection("wheelSpins");
  useCollection("scratchPlays");
  const postSale = usePostSale();
  const stock = useStockService();
  const { send, isConfigured } = useWhatsAppSender();
  const t = useT();

  const [phone, setPhone] = useState("");
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "found" | "missing" | "choices">("idle");
  const [phoneCandidates, setPhoneCandidates] = useState<Row[]>([]);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerWhatsapp, setNewCustomerWhatsapp] = useState(false);
  const [newCustomerOutletId, setNewCustomerOutletId] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [pointsSummary, setPointsSummary] = useState<{
    before: number;
    earned: number;
    redeemed: number;
    after: number;
  } | null>(null);
  const orgCustomers = (allRows["customers"] ?? []).filter((c) => String(c["orgId"]) === String(org.orgId));
  const orgServices = (allRows["services"] ?? []).filter((s) => String(s["orgId"]) === String(org.orgId));
  const catalog = orgServices.length ? orgServices : services;
  const prefillCustomer = prefill ? resolveCustomerRow(prefill, orgCustomers.length ? orgCustomers : customers) : null;
  const prefillStaffId = prefill
    ? String(prefill["staffId"] || staffIdFromName(staff, String(prefill["staff"] ?? "")) || "")
    : "";
  const [customer, setCustomer] = useState<Row | null>(prefillCustomer ?? null);
  const posBillOutletId = useMemo(
    () =>
      resolveBillSettingsOutletId(locationId, {
        customerLocationId: customer?.["locationId"],
        prefillLocationId: prefill?.["locationId"],
        fallbackLocationId: org.locations[0]?.locationId,
      }),
    [locationId, customer, prefill, org.locations],
  );
  const billSettings = useMemo(() => {
    const base = readBillSettingsForOutlet(orgRow, org.orgId, posBillOutletId);
    return withOutletContactFallback(mergeFranchiseGstin(base, allRows["franchises"], posBillOutletId), {
      franchises: allRows["franchises"],
      locations: allRows["locations"],
      locationId: posBillOutletId,
    });
  }, [orgRow, org.orgId, posBillOutletId, allRows]);
  const outletGstRate = effectiveOutletGstRate(billSettings);
  const pricesIncludeGst = outletPricesIncludeGst(billSettings);
  const [stylist, setStylist] = useState(prefillStaffId);
  const [serviceQuery, setServiceQuery] = useState("");
  const [tab, setTab] = useState<"services" | "products">("services");
  const [frequent, setFrequent] = useState<Array<{ serviceId: number; name: string; count: number; pinned: boolean }>>([]);
  const canPinFrequent = isExpenseOwnerOrAdmin(user?.roleName, user?.role);
  const [cart, setCart] = useState<BillLine[]>(() =>
    prefill ? billLinesFromAppointment(prefill, catalog, staff, billSettings.defaultGstRate) : [],
  );
  const [discount, setDiscount] = useState(0);
  const [redeem, setRedeem] = useState(0);
  const [rewards, setRewards] = useState<RewardRefs>({});
  const [couponCodes, setCouponCodes] = useState<string[]>([]);
  const [payment, setPayment] = useState("UPI");
  const [splitCash, setSplitCash] = useState(0);
  const [splitUpi, setSplitUpi] = useState(0);
  const [bill, setBill] = useState<Row | null>(null);
  const [lastBill, setLastBill] = useState<LastPosBill | null>(() => readLastPosBill(org.orgId));
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const saleRequestIdRef = useRef("");
  const lastPrintRef = useRef<PrintBillInput | null>(null);
  const [waOpen, setWaOpen] = useState(false);
  const [waNumber, setWaNumber] = useState("");

  function applyLookup(res: CustomerPosLookupRes) {
    if (res.errorMessage || !res.customer) return false;
    applyCache((prev) => mergePosLookup(prev, res));
    setCustomer(toRow(res.customer as unknown as Record<string, unknown>));
    setPhone(String(res.customer.phone ?? ""));
    setLookupStatus("found");
    return true;
  }

  function pickPhoneCandidate(c: Row) {
    setLookupStatus("loading");
    setPhoneCandidates([]);
    void customerService
      .lookupAtPos({
        orgId: Number(org.orgId),
        locationId: locationId === "all" ? 0 : Number(locationId) || 0,
        customerId: Number(c.id) || 0,
        phone: normalizePhone(String(c["phone"] ?? "")),
      })
      .then((res) => {
        if (!applyLookup(res)) {
          setCustomer(c);
          setPhone(normalizePhone(String(c["phone"] ?? "")));
          setLookupStatus("found");
        }
      })
      .catch(() => {
        setCustomer(c);
        setPhone(normalizePhone(String(c["phone"] ?? "")));
        setLookupStatus("found");
      });
  }

  useEffect(() => {
    if (!prefill) return;
    const oid = Number(org.orgId);
    if (!oid) return;
    const customerId = Number(prefill["customerId"] ?? 0);
    const cached = resolveCustomerRow(prefill, orgCustomers.length ? orgCustomers : customers);
    const phoneHint = phoneFromAppointment(prefill, orgCustomers.length ? orgCustomers : customers);
    if (cached && !customerId && phoneHint.length < 10) {
      setCustomer(cached);
      setPhone(String(cached["phone"] ?? ""));
    }
    if (customerId <= 0 && phoneHint.length < 10) return;
    let cancelled = false;
    setLookupStatus("loading");
    void customerService
      .lookupAtPos({
        orgId: oid,
        locationId: locationId === "all" ? Number(prefill["locationId"] ?? 0) || 0 : Number(locationId) || 0,
        customerId: customerId > 0 ? customerId : 0,
        phone: phoneHint,
      })
      .then((res) => {
        if (cancelled) return;
        if (!applyLookup(res)) {
          if (cached) {
            setCustomer(cached);
            setPhone(String(cached["phone"] ?? phoneHint));
            setLookupStatus("found");
            return;
          }
          setLookupStatus("missing");
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (cached) {
          setCustomer(cached);
          setPhone(String(cached["phone"] ?? phoneHint));
          setLookupStatus("found");
        } else setLookupStatus("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [prefill, org.orgId, locationId]);

  useEffect(() => {
    if (!prefill || cart.length > 0) return;
    const next = billLinesFromAppointment(prefill, catalog, staff, billSettings.defaultGstRate);
    if (!next.length) return;
    setCart(next);
  }, [prefill, catalog, staff, cart.length]);

  useEffect(() => {
    if (prefill) return;
    if (customer) return;
    const digits = normalizePhone(phone);
    if (digits.length < 3) {
      setLookupStatus("idle");
      setPhoneCandidates([]);
      return;
    }
    const oid = Number(org.orgId);
    if (!oid) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLookupStatus("loading");
      const localHits = customersByPhonePrefix(
        allRows["customers"] ?? [],
        digits,
        oid,
        20,
        locationId === "all" ? undefined : locationId,
        customerSharingOf(orgRow),
      );
      void customerService
        .lookupAtPos({
          orgId: oid,
          locationId: 0,
          phone: digits,
        })
        .then((res) => {
          if (cancelled) return;
          const apiChoices = (res.candidates ?? []).map((c) => toRow(c as unknown as Record<string, unknown>));
          const byId = new Map<string, Row>();
          for (const row of [...localHits, ...apiChoices]) byId.set(String(row.id), row);
          const choices = [...byId.values()];
          // Partial number: never auto-select the first match — cashier picks from the dropdown.
          if (digits.length < 10) {
            setPhoneCandidates(choices);
            setLookupStatus(choices.length > 0 ? "choices" : "idle");
            return;
          }
          if (res.customer && (!res.errorMessage || choices.length <= 1)) {
            setPhoneCandidates([]);
            applyCache((prev) => mergePosLookup(prev, res));
            setCustomer(toRow(res.customer as unknown as Record<string, unknown>));
            setPhone(String(res.customer.phone ?? digits));
            setLookupStatus("found");
            return;
          }
          if (choices.length > 1) {
            setPhoneCandidates(choices);
            setLookupStatus("choices");
            return;
          }
          if (choices.length === 1) {
            const only = choices[0];
            setPhoneCandidates([]);
            setCustomer(only);
            setPhone(normalizePhone(String(only["phone"] ?? digits)));
            setLookupStatus("found");
            void customerService
              .lookupAtPos({
                orgId: oid,
                locationId: 0,
                customerId: Number(only.id) || 0,
                phone: normalizePhone(String(only["phone"] ?? digits)),
              })
              .then((full) => {
                if (cancelled) return;
                if (full.customer) applyLookup(full);
              })
              .catch(() => undefined);
            return;
          }
          setPhoneCandidates([]);
          setLookupStatus("missing");
        })
        .catch(() => {
          if (cancelled) return;
          if (digits.length < 10) {
            setPhoneCandidates(localHits);
            setLookupStatus(localHits.length > 0 ? "choices" : "idle");
            return;
          }
          if (localHits.length === 1) {
            setCustomer(localHits[0]);
            setPhone(normalizePhone(String(localHits[0]["phone"] ?? digits)));
            setLookupStatus("found");
            return;
          }
          if (localHits.length > 1) {
            setPhoneCandidates(localHits);
            setLookupStatus("choices");
            return;
          }
          setLookupStatus("missing");
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [phone, customer, org.orgId, locationId, applyCache, prefill]);

  const catalogue = useMemo(() => {
    const q = serviceQuery.trim().toLowerCase();
    const serviceLoc = posBillOutletId && posBillOutletId !== "0" ? posBillOutletId : locationId;
    const servicePool = servicesAtOutlet(
      orgServices.length ? orgServices : services,
      org.orgId,
      serviceLoc === "all" ? "" : serviceLoc,
    );
    const productPool =
      locationId === "all" ? products : rowsAtLocation(products, org.orgId, locationId);
    if (tab === "services") {
      return servicePool
        .filter((s) => String(s["active"] ?? "Yes") !== "No")
        .filter((s) => !q || `${s["name"]} ${s["category"]}`.toLowerCase().includes(q));
    }
    return productPool.filter((p) => !q || `${p["name"]} ${p["brand"]}`.toLowerCase().includes(q));
  }, [services, products, serviceQuery, tab, locationId, org.orgId, orgServices, posBillOutletId]);

  const frequentOutletId = Number(posBillOutletId && posBillOutletId !== "0" ? posBillOutletId : locationId) || 0;
  useEffect(() => {
    if (!org.orgId || frequentOutletId <= 0) {
      setFrequent([]);
      return;
    }
    let cancelled = false;
    void serviceService
      .frequent({ orgId: Number(org.orgId) || 0, locationId: frequentOutletId, limit: 8 })
      .then((res) => {
        if (!cancelled) setFrequent(res.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setFrequent([]);
      });
    return () => {
      cancelled = true;
    };
  }, [org.orgId, frequentOutletId, catalog.length]);

  const frequentRows = useMemo(() => {
    const pool = orgServices.length ? orgServices : services;
    return frequent
      .map((item) => pool.find((s) => String(s.id) === String(item.serviceId)))
      .filter((row): row is Row => Boolean(row));
  }, [frequent, orgServices, services]);

  const { quote, loading: quoteLoading } = useSaleQuote(
    {
      customer,
      lines: cart,
      discount,
      pointsRedeemed: redeem,
      rewards,
      couponCodes,
      paymentMethod: payment,
      staffId: stylist,
    },
    allRows,
    {
      orgId: org.orgId,
      locationId,
      pricesIncludeGst,
      defaultGstRate: outletGstRate,
    },
  );

  useEffect(() => {
    if (!customer || couponCodes.length === 0) return;
    const effLoc = locationId === "all" ? (customer["locationId"] ?? "") : locationId;
    const stillValid = couponCodes.filter((code) => {
      try {
        const status = validateCouponCodeAtPos({
          db: allRows,
          customer,
          lines: cart,
          orgId: org.orgId,
          locationId: effLoc,
          paymentMethod: payment,
          otherDiscount: discount,
          membershipDiscount: quote.membershipDiscount,
          staffId: stylist,
          code,
          alreadyAppliedCodes: couponCodes.filter((c) => c !== code),
          at: new Date(),
        });
        return status.ok;
      } catch {
        return true;
      }
    });
    if (stillValid.length !== couponCodes.length) {
      setCouponCodes(stillValid);
      toast.message("Coupon removed — cart or payment no longer qualifies");
    }
  }, [cart, discount, payment, stylist, customer, allRows, org.orgId, locationId, quote.membershipDiscount, couponCodes.join("|")]);
  const rewardOptions = useMemo(
    () =>
      customer
        ? getCustomerRewardOptions(allRows, String(customer.id), rewardCustomerIds(allRows, customer))
        : { wheelSpins: [], scratchPlays: [], offers: [], partners: [] },
    [customer, allRows],
  );
  const selectedPrize =
    (rewards.wheelSpinId
      ? rewardOptions.wheelSpins.find((s) => String(s.id) === rewards.wheelSpinId)
      : undefined) ??
    (rewards.scratchPlayId
      ? rewardOptions.scratchPlays.find((s) => String(s.id) === rewards.scratchPlayId)
      : undefined);
  const selectedClaim: PrizeClaim | null = selectedPrize
    ? rewards.wheelSpinId
      ? hydrateWheelPrize(allRows, selectedPrize)
      : hydrateScratchPrize(allRows, selectedPrize)
    : null;
  const selectedFreeService =
    selectedClaim?.prizeType === "Free service" || selectedClaim?.prizeType === "Free item";
  const membership = quote.membership;
  const membershipPlan = quote.plan;
  const membershipBenefit = quote.benefit;
  const membershipDiscount = quote.membershipDiscount;
  const loyalty = quote.rule;
  const visitProgress = membership
    ? includedVisitProgress(membership, allRows["membershipPlans"] ?? [], allRows["membershipUsage"] ?? [])
    : null;

  useEffect(() => {
    if (locationId !== "all") return;
    if (org.locations.length === 1) {
      setLocationId(org.locations[0]!.locationId);
    }
  }, [locationId, org.locations, setLocationId]);

  function addLine(item: Row, kind: "service" | "product") {
    if (locationId === "all") {
      return void toast.error("Select an outlet first", {
        description: "POS needs one location — choose it in the top bar or below.",
      });
    }
    const id = String(item.id);
    if (kind === "product" && stock.remaining(id) <= 0) return void toast.error("Out of stock");
    const inCart = cart.find((l) => l.id === id)?.qty ?? 0;
    if (kind === "product" && inCart + 1 > stock.remaining(id)) {
      const have = stock.remaining(id);
      return void toast.error(`Only ${have} units available. You cannot sell ${inCart + 1} units.`);
    }
    const person = staff.find((s) => String(s.id) === stylist);
    const rate = Number(person?.["commissionRate"] ?? item["commission"] ?? (kind === "product" ? 5 : 10));
    setCart((prev) => {
      const found = prev.find((l) => l.id === id);
      if (found) return prev.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l));
      return [
        ...prev,
        {
          id,
          kind,
          name: String(item["name"] ?? "Item"),
          price: Number(kind === "service" ? (item["price"] ?? 0) : (item["sellPrice"] ?? 0)),
          gstRate: outletGstRate,
          qty: 1,
          commission: rate,
          staff: String(person?.["name"] ?? ""),
          staffId: stylist,
        },
      ];
    });
  }

  useEffect(() => {
    setCart((prev) => {
      if (!prev.length) return prev;
      return prev.map((l) => (l.gstRate === outletGstRate ? l : { ...l, gstRate: outletGstRate }));
    });
  }, [outletGstRate]);

  function claimPrizeOnBill(prize: PrizeClaim) {
    if (prize.prizeType === "No prize") {
      toast.message("This slice is not a gift");
      return;
    }
    if (prize.prizeType === "Bonus points") {
      toast.message("Bonus points were already added when they spun. Nothing to take off this bill.");
      return;
    }
    if (prize.prizeType === "Partner offer") {
      toast.message(`Partner gift: ${prize.label}. This does not change the salon bill.`);
      return;
    }
    const service = resolvePrizeService(prize, services);
    if (prize.prizeType === "Free service" || prize.prizeType === "Free item") {
      if (!service) {
        toast.message("This prize has no service id. Open Prize wheel, pick the service, and save again.");
        return;
      }
      if (cart.some((l) => l.id === String(service.id))) return;
      addLine(service, "service");
      return;
    }
    if ((prize.prizeType === "Percentage discount" || prize.prizeType === "Flat discount") && service) {
      if (!cart.some((l) => l.id === String(service.id))) addLine(service, "service");
    }
  }

  const effLocationId = locationId === "all" ? "" : String(locationId);

  useEffect(() => {
    if (locationId !== "all") return;
    if (newCustomerOutletId) return;
    const fromPrefill = String(prefill?.["locationId"] ?? "").trim();
    if (fromPrefill && fromPrefill !== "0") {
      setNewCustomerOutletId(fromPrefill);
      return;
    }
    const userLoc = user?.locationId ? String(user.locationId) : "";
    if (userLoc && userLoc !== "0" && org.locations.some((l) => String(l.locationId) === userLoc)) {
      setNewCustomerOutletId(userLoc);
      return;
    }
    if (org.locations.length === 1) {
      setNewCustomerOutletId(String(org.locations[0].locationId));
    }
  }, [locationId, newCustomerOutletId, prefill, user?.locationId, org.locations]);

  function resolveCustomerCreateOutlet(): { locationId: string; outletName: string } | null {
    if (locationId !== "all") {
      return { locationId: String(locationId), outletName: location?.name ?? scopeLabel };
    }
    const pick =
      newCustomerOutletId ||
      String(prefill?.["locationId"] ?? "").trim() ||
      (org.locations.length === 1 ? String(org.locations[0].locationId) : "");
    if (!pick || pick === "0") return null;
    const loc = org.locations.find((l) => String(l.locationId) === pick);
    return loc ? { locationId: pick, outletName: loc.name } : null;
  }

  const createOutlet = resolveCustomerCreateOutlet();
  const needsCreateOutletPick = locationId === "all" && org.locations.length > 1;

  useEffect(() => {
    setLastBill(readLastPosBill(org.orgId));
  }, [org.orgId]);

  function lastBillNumber(snapshot: LastPosBill) {
    return reprintInvoiceNumber(
      snapshot.invoiceId,
      snapshot.billNo,
      allRows["invoices"],
      snapshot.printPayload.settings?.invoicePrefix ?? billSettings.invoicePrefix,
    );
  }

  function reprintBill(snapshot: LastPosBill) {
    const row = (allRows["invoices"] ?? []).find((i) => String(i.id) === snapshot.invoiceId);
    const billNo = lastBillNumber(snapshot);
    const ok = printSalonBill({
      ...snapshot.printPayload,
      billNo,
      invoiceId: snapshot.invoiceId,
      invoiceNo: String(row?.["invoiceNo"] || snapshot.printPayload.invoiceNo || ""),
    });
    if (ok) {
      toast.message("Print dialog opened", { description: billNo });
      return;
    }
    if (row) {
      const fromStore = printStoredInvoice(row, {
        orgRow,
        orgId: org.orgId,
        salonName: org.name,
        logo: org.logo,
        db: allRows,
      });
      if (fromStore) {
        toast.message("Print dialog opened", { description: billNo });
        return;
      }
    }
    toast.error("Could not open the print dialog");
  }
  const availablePts = customer
    ? getOrgLoyaltyBalance(allRows, org.orgId, String(customer["phone"] ?? phone))
    : 0;
  const pointsRedeemed = Math.max(
    0,
    Math.min(
      redeem,
      availablePts,
      loyalty.rupeesPerPoint > 0
        ? Math.floor(
            Math.max(
              quote.subtotal - discount - membershipDiscount - quote.rewardDiscount - quote.couponDiscount,
              0,
            ) / loyalty.rupeesPerPoint,
          )
        : 0,
    ),
  );
  const projectedPts = Math.max(0, availablePts - pointsRedeemed + quote.pointsToEarn);
  const pointsValue = quote.loyaltyValue;
  const maxRedeem =
    loyalty.rupeesPerPoint > 0
      ? Math.min(
          availablePts,
          Math.floor(
            Math.max(
              quote.subtotal - discount - membershipDiscount - quote.rewardDiscount - quote.couponDiscount,
              0,
            ) / loyalty.rupeesPerPoint,
          ),
        )
      : 0;
  // GST mode comes from the outlet: Exclude adds tax on top; Include treats line prices as tax-in.
  const totals = {
    subtotal: quote.subtotal,
    taxable: quote.taxable,
    tax: quote.tax,
    total: quote.total,
  };
  const gstBillLabel =
    outletGstRate <= 0
      ? ""
      : pricesIncludeGst
        ? ` (${outletGstRate}% included)`
        : ` (${outletGstRate}% on taxable)`;

  function partnerGiftReceiptLine() {
    if (!rewards.partnerCouponId) return "";
    const pc = (allRows["partnerCoupons"] ?? []).find((c) => String(c.id) === rewards.partnerCouponId);
    if (!pc) return "";
    return `Partner gift to hand over: ${String(pc["offer"] ?? "Gift")} · Code ${String(pc["couponCode"] ?? pc.id)}`;
  }

  function receiptText(inv: Row) {
    const lines = cart.map((l) => `• ${l.name} x${l.qty} — ${money(l.price * l.qty)}`).join("\n");
  const partnerLine = partnerGiftReceiptLine();
    return [
      billSettings.legalName ? `*${billSettings.legalName}* — ${location?.name ?? scopeLabel}` : location?.name ?? scopeLabel,
      billSettings.tagline || "",
      billSettings.gstin ? `GSTIN ${billSettings.gstin}` : "",
      billSettings.address || "",
      billSettings.landmark || "",
      [billSettings.city, billSettings.pincode].filter(Boolean).join("-"),
      `Receipt ${resolveInvoiceNumber(inv, allRows["invoices"], billSettings.invoicePrefix)}`,
      "",
      lines,
      "",
      `Subtotal: ${money(totals.subtotal)}`,
      discount ? `Discount: -${money(discount)}` : "",
      membershipDiscount ? `Membership benefit: -${money(membershipDiscount)}` : "",
      ...(quote.couponLines ?? []).map((l) => `Coupon ${l.code}: -${money(l.amount)}`),
      ...quote.rewardLines.map((l) => `${l.label}: -${money(l.amount)}`),
      pointsRedeemed ? `Points redeemed: ${pointsRedeemed} pts (−${money(pointsValue)})` : "",
      partnerLine,
      `Taxable: ${money(totals.taxable)}`,
      `GST${gstBillLabel}: ${money(totals.tax)}`,
      `*Total: ${money(totals.total)}*`,
      `Paid via ${payment}`,
      "",
      billSettings.footer || "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  async function createCustomer() {
    const outletCtx = resolveCustomerCreateOutlet();
    if (!outletCtx) {
      return void toast.error(
        needsCreateOutletPick ? "Choose which outlet this customer belongs to" : "No outlet available — add one under Outlets first",
      );
    }
    if (!isValidPhone(phone)) return void toast.error("Enter a valid 10-digit mobile number");
    const name = newCustomerName.trim();
    if (!name) return void toast.error("Enter customer name");

    const existing = findCustomerByPhoneInOrg(
      allRows["customers"] ?? [],
      phone,
      org.orgId,
      locationId === "all" ? undefined : locationId,
      undefined,
      customerSharingOf(orgRow),
    );
    if (existing) {
      setCustomer(existing);
      setPhone(String(existing["phone"] ?? phone));
      toast.info("Customer already exists — selected. Add the service they took.");
      return;
    }

    setCreatingCustomer(true);
    try {
      const payload = rowToEntity({
        id: "0",
        orgId: org.orgId,
        locationId: outletCtx.locationId,
        name,
        phone: normalizePhone(phone),
        isWhatsapp: newCustomerWhatsapp ? "Yes" : "No",
        tier: "Bronze",
        points: 0,
        walletBalance: 0,
        membershipId: "",
        outlet: outletCtx.outletName,
        lastVisit: "",
        totalVisits: 0,
        stampsCurrent: 0,
      });
      const saved = await customerService.save(payload as CustomerRes);
      const row = toRow(saved as unknown as Record<string, unknown>);
      applyCache((prev) => ({ ...prev, customers: [row, ...(prev["customers"] ?? [])] }));
      setCustomer(row);
      setPhone(String(row["phone"] ?? phone));
      setNewCustomerName("");
      setNewCustomerWhatsapp(false);
      toast.success("Customer created", { description: `${name} · ${row.id}` });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create customer");
    } finally {
      setCreatingCustomer(false);
    }
  }

  async function generateBill() {
    if (postingRef.current) return;
    if (locationId === "all") {
      return void toast.error("Select an outlet first", {
        description: "Choose a location in the top bar — All locations is not allowed for POS bills.",
      });
    }
    if (!customer) return void toast.error("Select a customer first");
    if (cart.length === 0) return void toast.error("Add at least one service or product");
    let paymentLabel = payment;
    if (payment === "Split") {
      const sum = splitCash + splitUpi;
      if (Math.abs(sum - totals.total) > 1) {
        return void toast.error(`Split amounts must equal ${money(totals.total)} (currently ${money(sum)})`);
      }
      paymentLabel = `Split|Cash:${splitCash}|UPI:${splitUpi}`;
    }
    // Open print frame on the same click so the OS print dialog still works after the async sale.
    const printJob = beginPrintJob();
    postingRef.current = true;
    setPosting(true);
    if (!saleRequestIdRef.current) {
      saleRequestIdRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `sale-${Date.now()}`;
    }
    const person = staff.find((s) => String(s.id) === stylist);
    try {
      const result = await postSale({
        customer,
        clientRequestId: saleRequestIdRef.current,
        lines: cart.map((l) => ({
          ...l,
          gstRate: outletGstRate,
          staffId: l.staffId || stylist,
          staff: String(person?.["name"] ?? l.staff),
        })),
        discount,
        pointsRedeemed,
        payment: paymentLabel,
        rewards,
        couponCodes,
        ...(prefill ? { appointmentId: String(prefill.id) } : {}),
      });
      if (result.error || !result.invoice) {
        cancelPrintJob(printJob);
        return void toast.error(result.error ?? "Checkout blocked");
      }
      const { invoice, earned, pointsAfter } = result;
      const partnerLine = partnerGiftReceiptLine();
      const discountLines = checkoutDiscountLines(quote, invoice, discount);
      const payload: PrintBillInput = {
        settings: billSettings,
        salonName: org.name,
        logo: org.logo,
        billNo: resolveInvoiceNumber(invoice, allRows["invoices"], billSettings.invoicePrefix),
        invoiceId: invoice.id,
        invoiceNo: String(invoice["invoiceNo"] ?? ""),
        date: formatBillDate(String(invoice["date"] ?? "")),
        // Line amounts follow outlet GST mode (exclude = before tax; include = tax-in).
        lines: cart.map((l) => ({
          name: l.name,
          qty: l.qty,
          gstRate: outletGstRate,
          amount: l.price * l.qty,
        })),
        payment,
        cashReceived: totals.total,
        discountLines,
        gstRate: outletGstRate,
        pricesIncludeGst,
        ...(partnerLine ? { footerNotes: [partnerLine] } : {}),
      };
      lastPrintRef.current = payload;
      const lastSnapshot: LastPosBill = {
        customerName: String(customer["name"] ?? "Guest"),
        invoiceId: String(invoice.id),
        billNo: payload.billNo,
        total: totals.total,
        printPayload: payload,
      };
      setLastBill(lastSnapshot);
      writeLastPosBill(org.orgId, lastSnapshot);
      onBilled?.();
      setBill(invoice);
      setWaNumber(normalizePhone(String(customer["phone"] ?? phone)));
      setPointsSummary({
        before: Math.max(0, pointsAfter - earned + pointsRedeemed),
        earned,
        redeemed: pointsRedeemed,
        after: pointsAfter,
      });
      saleRequestIdRef.current = "";
      const printed = printJob ? finishPrintJob(printJob, payload) : printSalonBill(payload);
      toast.success("Bill generated", {
        description: printed
          ? `${payload.billNo} · ${money(totals.total)} · +${earned} pts · printing…`
          : `${payload.billNo} · ${money(totals.total)} · +${earned} pts · use Print bill if needed`,
      });
    } catch (e) {
      cancelPrintJob(printJob);
      toast.error(e instanceof Error ? e.message : "Could not generate bill");
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  }

  function sendWhatsApp() {
    if (!bill) return;
    send({
      to: waNumber,
      recipient: String(customer?.["name"] ?? ""),
      body: receiptText(bill),
      kind: "Receipt",
      reference: String(bill.id),
    });
    setWaOpen(false);
    toast.success(isConfigured ? "Receipt sent on WhatsApp" : "Receipt queued — configure Meta API in Settings", {
      description: waNumber,
    });
  }

  function newSale() {
    lastPrintRef.current = null;
    setBill(null);
    setCart([]);
    setCustomer(null);
    setLookupStatus("idle");
    setPhone("");
    setNewCustomerName("");
    setPointsSummary(null);
    setDiscount(0);
    setRedeem(0);
    setRewards({});
    setCouponCodes([]);
  }

  useEffect(() => {
    if (!needsOutlet) setOutletPick("");
  }, [needsOutlet]);

  return (
    <div className="grid min-w-0 gap-3 lg:h-[calc(100dvh-5.25rem)] lg:grid-cols-[minmax(0,1.75fr)_minmax(18rem,0.95fr)] lg:overflow-hidden">
      <Dialog
        open={needsOutlet}
        onOpenChange={(open) => {
          if (!open && needsOutlet) return;
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          data-testid="pos-outlet-required"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Select an outlet</DialogTitle>
            <DialogDescription>
              POS needs one location — All locations is not allowed. GST, services, and the bill belong to that outlet.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="pos-outlet-select">Outlet</Label>
            <Select value={outletPick || undefined} onValueChange={setOutletPick}>
              <SelectTrigger id="pos-outlet-select" className="w-full" data-testid="pos-outlet-select">
                <SelectValue placeholder="Choose outlet…" />
              </SelectTrigger>
              <SelectContent>
                {org.locations.map((l) => (
                  <SelectItem key={String(l.locationId)} value={String(l.locationId)}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={!outletPick}
              data-testid="pos-outlet-continue"
              onClick={() => {
                if (!outletPick || outletPick === "all") return;
                setLocationId(Number(outletPick) || outletPick);
              }}
            >
              Continue to POS
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="scrollbar-none min-w-0 space-y-3 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
        <section className="rounded-xl border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-2.5">
            <div className="flex gap-1 rounded-lg bg-muted p-1">
              {(["services", "products"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-testid={`pos-tab-${k}`}
                  onClick={() => setTab(k)}
                  className={`rounded-md px-3 py-1.5 text-sm capitalize ${tab === k ? "bg-card shadow-sm" : "text-muted-foreground"}`}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder={`Search ${tab}…`}
                className="pl-9"
              />
            </div>
          </div>
          {tab === "services" && frequentRows.length > 0 && !serviceQuery.trim() ? (
            <div className="border-b border-border p-2.5">
              <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Frequent</p>
              <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible xl:grid-cols-4">
                {frequentRows.map((s) => {
                  const meta = frequent.find((item) => String(item.serviceId) === String(s.id));
                  return (
                    <div key={`freq-${String(s.id)}`} className="flex min-w-[9.5rem] items-stretch gap-1 sm:min-w-0">
                      <button
                        type="button"
                        data-testid="pos-frequent-item"
                        data-item-name={String(s["name"] ?? "")}
                        onClick={() => addLine(s, "service")}
                        className="min-w-0 flex-1 rounded-lg border border-primary/30 bg-primary/5 p-2 text-left"
                      >
                        <p className="truncate text-sm font-medium">{String(s["name"])}</p>
                        <p className="text-xs text-muted-foreground">
                          {meta?.pinned ? "Pinned" : meta?.count ? `${meta.count} sold` : "Shortcut"}
                          {" · "}
                          {money(Number(s["price"] ?? 0))}
                        </p>
                      </button>
                      {canPinFrequent ? (
                        <button
                          type="button"
                          aria-label={meta?.pinned ? `Unpin ${String(s["name"])}` : `Pin ${String(s["name"])}`}
                          className="rounded-lg border border-border px-2 text-muted-foreground hover:text-primary"
                          onClick={() => {
                            if (frequentOutletId <= 0) return;
                            void serviceService
                              .pinFrequent({
                                orgId: Number(org.orgId) || 0,
                                locationId: frequentOutletId,
                                serviceId: Number(s.id) || 0,
                                pinned: !meta?.pinned,
                              })
                              .then((res) => setFrequent(res.items ?? []))
                              .catch((err) => toast.error(err instanceof Error ? err.message : "Could not update pin"));
                          }}
                        >
                          <Pin className={`size-3.5 ${meta?.pinned ? "fill-current text-primary" : ""}`} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="grid gap-2 p-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {catalogue.length === 0 ? (
              <div className="sm:col-span-2 xl:col-span-3 2xl:col-span-4 py-6 text-center">
                {serviceQuery.trim() ? (
                  <p className="text-sm text-muted-foreground">No matches — try a different search.</p>
                ) : needsOutlet || !posBillOutletId || posBillOutletId === "0" ? (
                  <>
                    <p className="text-sm font-medium text-foreground">Waiting for outlet</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Choose a location in the popup to load this outlet’s services and GST.
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No services for this outlet yet. Create them under Services and assign this location.
                  </p>
                )}
              </div>
            ) : (
              catalogue.map((s) => (
                <div key={String(s.id)} className="relative">
                <button
                  type="button"
                  data-testid="pos-catalogue-item"
                  data-item-name={String(s["name"] ?? "")}
                  onClick={() => addLine(s, tab === "services" ? "service" : "product")}
                  className="w-full rounded-lg border border-border p-2 text-left transition-colors hover:border-primary hover:bg-accent"
                >
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {tab === "services" ? <ServiceThumb imageId={s["imageId"]} name={String(s["name"])} size={28} /> : null}
                    {String(s["name"])}
                    {tab === "services" && String(s["type"]) === "Combo" ? (
                      <span className="ml-2 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        Combo
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tab === "services"
                      ? `${String(s["category"])} · ${Number(s["duration"] ?? 0)} min`
                      : `${String(s["brand"] ?? "")} · ${stock.remaining(String(s.id))} remaining`}
                  </p>
                  {tab === "services" &&
                    recipesForService(String(s.id), stock.services, stock.recipes).map((n) => {
                      const have = stock.remaining(n.skuId);
                      const name = String(stock.skus.find((x) => String(x.id) === n.skuId)?.["name"] ?? n.skuId);
                      const short = have < n.quantity;
                      return (
                        <p key={n.skuId} className={`mt-1 text-[11px] ${short ? "text-destructive" : "text-muted-foreground"}`}>
                          {short ? "Missing: " : "Needs: "}
                          {name} ×{n.quantity}
                          {short ? ` (have ${have})` : ""}
                        </p>
                      );
                    })}
                  <p className="mt-1 text-sm font-semibold text-primary">
                    {tab === "products" && Number(s["sellPrice"] ?? 0) === 0
                      ? "Use on customer"
                      : money(Number(tab === "services" ? (s["price"] ?? 0) : (s["sellPrice"] ?? 0)))}
                    {outletGstRate > 0
                      ? pricesIncludeGst
                        ? ` · incl. ${outletGstRate}%`
                        : ` · +${outletGstRate}% GST`
                      : ""}
                  </p>
                </button>
                {tab === "services" && canPinFrequent ? (
                  <button
                    type="button"
                    aria-label={`Pin ${String(s["name"] ?? "service")}`}
                    className="absolute top-1.5 right-1.5 rounded-md p-1 text-muted-foreground hover:text-primary"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (frequentOutletId <= 0) return;
                      const pinned = frequent.some((item) => String(item.serviceId) === String(s.id) && item.pinned);
                      void serviceService
                        .pinFrequent({
                          orgId: Number(org.orgId) || 0,
                          locationId: frequentOutletId,
                          serviceId: Number(s.id) || 0,
                          pinned: !pinned,
                        })
                        .then((res) => setFrequent(res.items ?? []))
                        .catch((err) => toast.error(err instanceof Error ? err.message : "Could not update pin"));
                    }}
                  >
                    <Pin
                      className={`size-3.5 ${
                        frequent.some((item) => String(item.serviceId) === String(s.id) && item.pinned)
                          ? "fill-current text-primary"
                          : ""
                      }`}
                    />
                  </button>
                ) : null}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <aside className="flex min-h-0 min-w-0 max-h-[70dvh] flex-col overflow-hidden rounded-xl border border-border bg-card p-3 shadow-sm lg:max-h-full">
        {lastBill && (!bill || String(bill.id) !== lastBill.invoiceId) ? (
          <section
            className="mb-2 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/25 px-2.5 py-1.5"
            data-testid="pos-last-bill"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-medium">{lastBill.customerName}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                {lastBillNumber(lastBill)} · {money(lastBill.total)}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 shrink-0 gap-1 px-2"
              onClick={() => reprintBill(lastBill)}
            >
              <Printer className="size-3.5" />
              Reprint
            </Button>
          </section>
        ) : null}
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="font-display text-base">Current bill</h2>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {outletGstRate > 0 ? (
              <Badge
                variant="outline"
                className="font-normal"
                data-testid="pos-gst-mode"
              >
                {pricesIncludeGst ? `Incl. GST ${outletGstRate}%` : `Excl. GST ${outletGstRate}%`}
              </Badge>
            ) : null}
            <Badge variant="secondary" className="font-normal">
              {location?.name ?? scopeLabel}
            </Badge>
          </div>
        </div>
        {prefill && (
          <p className="mt-2 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2 text-xs">
            <CalendarCheck className="size-4 text-primary" /> Billing appointment {String(prefill.id)}
          </p>
        )}

        <div className="scrollbar-none mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
        <section className="space-y-1.5">
          <Label className="block text-[11px] tracking-wide uppercase">{t("1 · Find customer by phone")}</Label>
          {prefill && lookupStatus === "loading" && !customer ? (
            <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
              Loading customer, membership and offers for this appointment…
            </p>
          ) : customer ? (
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-muted/40 p-2">
              <div className="flex min-w-0 items-start gap-2">
                <UserCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {String(customer["name"])}{" "}
                    <span className="font-mono text-xs font-normal text-muted-foreground">{String(customer.id)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {String(customer["phone"])} · {String(customer["tier"] ?? "—")}
                    {membership ? ` · ${String(membershipPlan?.["name"] ?? membership["plan"])} member` : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span className="tabular-nums">{availablePts.toLocaleString("en-IN")} pts</span>
                    {pointsRedeemed > 0 ? (
                      <span className="tabular-nums text-amber-700 dark:text-amber-400">
                        −{pointsRedeemed.toLocaleString("en-IN")}
                      </span>
                    ) : null}
                    <span className="tabular-nums text-primary">+{quote.pointsToEarn.toLocaleString("en-IN")}</span>
                    <span className="font-medium tabular-nums">= {projectedPts.toLocaleString("en-IN")}</span>
                    {availablePts > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={maxRedeem <= 0}
                        onClick={() => {
                          if (cart.length === 0) {
                            toast.error("Add a service or product first, then claim previous points");
                            return;
                          }
                          if (maxRedeem <= 0) {
                            toast.error(
                              loyalty.rupeesPerPoint <= 0
                                ? "Set ₹ value of 1 point in Settings → Loyalty points"
                                : "This bill total is already covered — nothing left for points",
                            );
                            return;
                          }
                          setRedeem(maxRedeem);
                          toast.success(`Claiming ${maxRedeem.toLocaleString("en-IN")} points`, {
                            description: `−${money(maxRedeem * loyalty.rupeesPerPoint)} off this bill`,
                          });
                        }}
                      >
                        Claim points
                      </Button>
                    ) : null}
                    {redeem > 0 ? (
                      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRedeem(0)}>
                        Don&apos;t use points
                      </Button>
                    ) : null}
                    <p className="sr-only" data-testid="pos-points-rule">
                      Settings: {loyalty.pointsPerUnit} pt per ₹{loyalty.earnUnitRupees}
                      {loyalty.minSpend ? ` after ₹${loyalty.minSpend}` : ""}.
                      {cart.length === 0
                        ? " Add a service or product to calculate this bill."
                        : quote.pointsToEarn === 0
                          ? ` Eligible spend ${money(quote.taxable)} — below the earn rule, so this bill adds 0.`
                          : ` Eligible spend ${money(quote.taxable)}.`}
                    </p>
                  </div>
                  {membership && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {String(membershipPlan?.["benefits"] ?? membership["benefits"] ?? "")}
                      {visitProgress && visitProgress.limit > 0
                        ? ` · ${visitProgress.used}/${visitProgress.limit} included visits used (${visitProgress.remaining} left)`
                        : visitProgress &&
                            visitProgress.limit === 0 &&
                            (membershipPlan?.["includedMatch"] || membership["includedMatch"])
                          ? " · unlimited included visits"
                          : ""}
                    </p>
                  )}
                  {membershipBenefit.notes.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[11px] text-primary">
                      {membershipBenefit.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setLookupStatus("idle");
                  setCustomer(null);
                }}
              >
                <X /> Change
              </Button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  data-testid="pos-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="pl-9"
                  inputMode="tel"
                  autoComplete="off"
                  aria-label="Find customer by phone"
                  aria-autocomplete="list"
                  aria-expanded={lookupStatus === "choices" && phoneCandidates.length > 0}
                  role="combobox"
                />
                {lookupStatus === "choices" && phoneCandidates.length > 0 ? (
                  <ul
                    role="listbox"
                    className="absolute top-full right-0 left-0 z-30 mt-1 max-h-56 overflow-auto rounded-md border border-border bg-popover py-1 shadow-md"
                  >
                    {phoneCandidates.map((c) => (
                      <li key={String(c.id)} role="option">
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pickPhoneCandidate(c)}
                        >
                          <span className="font-medium tabular-nums">{String(c["phone"] ?? "")}</span>
                          <span className="truncate text-muted-foreground">{String(c["name"] ?? "Customer")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {phone && lookupStatus !== "choices" && (
                <div className="mt-2 rounded-lg border border-border p-3 text-sm text-muted-foreground">
                  {lookupStatus === "loading"
                    ? "Looking up customer…"
                    : lookupStatus === "idle"
                      ? "Type at least 3 digits — matching numbers appear under this field."
                      : lookupStatus === "found"
                        ? "Customer loaded."
                        : "No customer with this number yet."}
                </div>
              )}
              {lookupStatus === "missing" ? (
              <div className="mt-3 space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-3">
                <p className="text-xs font-medium tracking-wide uppercase text-muted-foreground">Create customer</p>
                <div className="grid gap-3">
                  <div>
                    <Label className="mb-1.5 text-xs">{t("Mobile")}</Label>
                    <Input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile"
                      inputMode="tel"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 text-xs">{t("Name")}</Label>
                    <Input
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      placeholder="Customer name"
                    />
                  </div>
                </div>
                {needsCreateOutletPick ? (
                  <div>
                    <Label className="mb-1.5 text-xs">Outlet for this customer</Label>
                    <Select value={newCustomerOutletId} onValueChange={setNewCustomerOutletId}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select outlet" />
                      </SelectTrigger>
                      <SelectContent>
                        {org.locations.map((l) => (
                          <SelectItem key={String(l.locationId)} value={String(l.locationId)}>
                            {l.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={newCustomerWhatsapp}
                    onCheckedChange={(checked) => setNewCustomerWhatsapp(checked === true)}
                  />
                  This is a WhatsApp number
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={creatingCustomer || !createOutlet}
                  onClick={() => void createCustomer()}
                >
                  <Plus className="size-4" />
                  {creatingCustomer ? "Creating…" : "Create & select customer"}
                </Button>
                {locationId === "all" && createOutlet ? (
                  <p className="text-[11px] text-muted-foreground">
                    New customer will be saved under {createOutlet.outletName}.
                  </p>
                ) : null}
              </div>
              ) : null}
            </>
          )}
        </section>

        <section className="space-y-1.5">
          <Label className="block text-[11px] tracking-wide uppercase">{t("2 · Stylist")}</Label>
          <Select value={stylist} onValueChange={setStylist}>
            <SelectTrigger id="pos-stylist" data-testid="pos-stylist" className="w-full" aria-label="Stylist">
              <SelectValue placeholder="Select stylist for commission" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((s) => (
                <SelectItem key={String(s.id)} value={String(s.id)}>
                  {String(s["name"])} · {String(s["role"])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>

        {cart.length === 0 ? null : (
          <ul className="space-y-1">
            {cart.map((l) => (
              <li key={l.id} data-testid="pos-line" data-line-name={l.name} data-gst-rate={String(l.gstRate)} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2 py-1.5">
                {l.kind === "service" ? (
                  <ServiceThumb
                    imageId={services.find((s) => String(s.id) === l.id)?.["imageId"]}
                    name={l.name}
                    size={28}
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {money(l.price)} · GST {l.gstRate}%{pricesIncludeGst ? " incl." : ""} · {l.kind}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Decrease ${l.name}`}
                    onClick={() =>
                      setCart((p) =>
                        p.flatMap((x) => (x.id === l.id ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])),
                      )
                    }
                  >
                    <Minus className="size-4" />
                  </Button>
                  <span className="w-5 text-center text-sm">{l.qty}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Increase ${l.name}`}
                    onClick={() =>
                      setCart((p) =>
                        p.map((x) => {
                          if (x.id !== l.id) return x;
                          if (x.kind === "product") {
                            const have = stock.remaining(x.id);
                            if (x.qty + 1 > have) {
                              toast.error(`Only ${have} units available. You cannot sell ${x.qty + 1} units.`);
                              return x;
                            }
                          }
                          return { ...x, qty: x.qty + 1 };
                        }),
                      )
                    }
                  >
                    <Plus className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${l.name}`}
                    onClick={() => setCart((p) => p.filter((x) => x.id !== l.id))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {customer && membership ? (
          <div className="space-y-1 rounded-lg border border-primary/20 bg-primary/5 px-2.5 py-2">
            <p className="flex items-center gap-1.5 text-xs font-medium">
              <CreditCard className="size-3.5" />
              {String(membershipPlan?.["name"] ?? membership["plan"] ?? "Active plan")}
              {visitProgress && visitProgress.limit > 0
                ? ` · ${visitProgress.remaining}/${visitProgress.limit} visits left`
                : visitProgress && visitProgress.limit === 0
                  ? ` · ${membershipPlanBenefitLabel(membershipPlan) ?? "unlimited visits"}`
                  : ""}
            </p>
            {membershipBenefit.notes.length > 0 ? (
              <ul className="space-y-0.5 text-xs text-primary">
                {membershipBenefit.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            ) : cart.length > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">No matching plan items on this bill.</p>
            ) : null}
            {membershipDiscount > 0 ? (
              <p className="text-xs font-semibold text-primary">−{money(membershipDiscount)} membership</p>
            ) : null}
          </div>
        ) : null}

        <PosCouponInput
          customer={customer}
          cart={cart}
          orgId={org.orgId}
          locationId={locationId}
          payment={payment}
          staffId={stylist}
          discount={discount}
          membershipDiscount={membershipDiscount}
          allRows={allRows}
          appliedCodes={couponCodes}
          appliedLines={quote.couponLines}
          onChange={setCouponCodes}
        />

        {customer &&
        (rewardOptions.wheelSpins.length > 0 ||
          rewardOptions.scratchPlays.length > 0 ||
          rewardOptions.offers.length > 0 ||
          rewardOptions.partners.length > 0 ||
          (selectedFreeService && quote.rewardDiscount <= 0)) ? (
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            {rewardOptions.wheelSpins.map((spin) => {
              const prize = hydrateWheelPrize(allRows, spin);
              const meta = describePendingReward(allRows, spin, "wheel");
              return (
              <label key={String(spin.id)} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="pos-reward"
                  className="mt-1"
                  checked={rewards.wheelSpinId === String(spin.id)}
                  onChange={() => {
                    setRewards({ wheelSpinId: String(spin.id) });
                    claimPrizeOnBill(prize);
                  }}
                />
                <span className="min-w-0">
                  <span className="block">
                    {meta.title}
                    {prize.prizeType ? ` · ${prizeTypeLabel(prize.prizeType)}` : ""}
                    {prize.prizeType ? ` · ${formatPrizeValue(prize.prizeType, prize.prizeValue)}` : ""}
                  </span>
                  <span className="block text-xs text-muted-foreground">{meta.detail}</span>
                </span>
              </label>
              );
            })}
            {rewardOptions.scratchPlays.map((play) => {
              const prize = hydrateScratchPrize(allRows, play);
              const meta = describePendingReward(allRows, play, "scratch");
              return (
              <label key={String(play.id)} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="pos-reward"
                  className="mt-1"
                  checked={rewards.scratchPlayId === String(play.id)}
                  onChange={() => {
                    setRewards({ scratchPlayId: String(play.id) });
                    claimPrizeOnBill(prize);
                  }}
                />
                <span className="min-w-0">
                  <span className="block">
                    {meta.title}
                    {prize.prizeType ? ` · ${prizeTypeLabel(prize.prizeType)}` : ""}
                    {prize.prizeType ? ` · ${formatPrizeValue(prize.prizeType, prize.prizeValue)}` : ""}
                  </span>
                  <span className="block text-xs text-muted-foreground">{meta.detail}</span>
                </span>
              </label>
              );
            })}
            {rewardOptions.offers.map((offer) => {
              const meta = describePendingReward(allRows, offer, "offer");
              return (
              <label key={String(offer.id)} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="pos-reward"
                  className="mt-1"
                  checked={rewards.offerRedemptionId === String(offer.id)}
                  onChange={() => setRewards({ offerRedemptionId: String(offer.id) })}
                />
                <span className="min-w-0">
                  <span className="block">{meta.title}</span>
                  <span className="block text-xs text-muted-foreground">{meta.detail}</span>
                </span>
              </label>
              );
            })}
            {rewardOptions.partners.map((coupon) => {
              const meta = describePendingReward(allRows, coupon, "partner");
              return (
              <label key={String(coupon.id)} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="pos-reward"
                  className="mt-1"
                  checked={rewards.partnerCouponId === String(coupon.id)}
                  onChange={() => setRewards({ partnerCouponId: String(coupon.id) })}
                />
                <span className="min-w-0">
                  <span className="block">{meta.title}</span>
                  <span className="block text-xs text-muted-foreground">{meta.detail}</span>
                </span>
              </label>
              );
            })}
            {selectedFreeService && quote.rewardDiscount <= 0 ? (
              <p className="text-sm text-amber-700 dark:text-amber-400">
                This prize is claimed by service id. Add that same service to the bill, or re-save the Prize wheel slice
                with a service picked.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="pos-discount" className="mb-1.5">
              Discount
            </Label>
            <Input
              id="pos-discount"
              type="number"
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value))}
            />
          </div>
          <div>
            <Label htmlFor="pos-redeem" className="mb-1.5">
              Claim previous points (max {maxRedeem}
              {loyalty.rupeesPerPoint ? ` · 1 pt = ₹${loyalty.rupeesPerPoint}` : ""})
            </Label>
            <Input
              id="pos-redeem"
              type="number"
              min={0}
              max={maxRedeem}
              value={redeem}
              disabled={!customer || availablePts <= 0}
              onChange={(e) => setRedeem(Number(e.target.value))}
            />
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1.5" htmlFor="pos-payment">{t("Payment")}</Label>
            <Select value={payment} onValueChange={setPayment}>
              <SelectTrigger id="pos-payment" data-testid="pos-payment" className="w-full" aria-label="Payment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["Cash", "Card", "UPI", "Wallet + Card", "Split"].map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {payment === "Split" ? (
            <div className="sm:col-span-2 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="split-cash" className="mb-1.5">
                  Cash amount
                </Label>
                <Input
                  id="split-cash"
                  type="number"
                  min={0}
                  value={splitCash}
                  onChange={(e) => setSplitCash(Number(e.target.value))}
                />
              </div>
              <div>
                <Label htmlFor="split-upi" className="mb-1.5">
                  UPI amount
                </Label>
                <Input
                  id="split-upi"
                  type="number"
                  min={0}
                  value={splitUpi}
                  onChange={(e) => setSplitUpi(Number(e.target.value))}
                />
              </div>
              <p className="sm:col-span-2 text-xs text-muted-foreground">
                Total due {money(totals.total)} · entered {money(splitCash + splitUpi)}
              </p>
            </div>
          ) : null}
        </div>
        </div>

        <div className="mt-2 shrink-0 space-y-2 border-t border-border bg-card pt-2">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>{money(totals.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Manual discount</dt>
            <dd>-{money(discount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Membership benefit</dt>
            <dd>-{money(membershipDiscount)}</dd>
          </div>
          {(quote.couponLines.length > 0
            ? quote.couponLines
            : quote.couponDiscount > 0
              ? (couponCodes.length
                  ? couponCodes.map((code, i, arr) => ({
                      code,
                      amount: Math.round(quote.couponDiscount / arr.length),
                    }))
                  : [{ code: "Applied", amount: quote.couponDiscount }])
              : []
          ).map((line) => (
            <div key={line.code} className="flex justify-between gap-2">
              <dt className="text-muted-foreground truncate">Coupon ({line.code})</dt>
              <dd className="shrink-0">−{money(line.amount)}</dd>
            </div>
          ))}
          {quote.rewardLines.map((line) => (
            <div key={line.label} className="flex justify-between">
              <dt className="text-muted-foreground">{line.label}</dt>
              <dd>-{money(line.amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Points redeemed</dt>
            <dd>−{money(pointsValue)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Taxable</dt>
            <dd data-testid="pos-taxable">{money(totals.taxable)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">
              GST{gstBillLabel}
            </dt>
            <dd data-testid="pos-gst">{money(totals.tax)}</dd>
          </div>
          <div className="flex justify-between pt-1 text-base font-semibold">
            <dt>Total</dt>
            <dd data-testid="pos-total">{money(totals.total)}</dd>
          </div>
          <p className="pt-1 text-[11px] text-muted-foreground" data-testid="pos-earn-note">
            {loyalty.name}: 1 pt / ₹{loyalty.earnUnitRupees}
            {loyalty.minSpend ? ` after ₹${loyalty.minSpend}` : ""} · this bill earns {quote.pointsToEarn} pts
          </p>
        </dl>

        {bill ? (
          <div className="space-y-2">
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
              <p className="font-medium">{String(customer?.["name"] ?? bill["customer"] ?? "Guest")}</p>
              <p className="mt-1">
                Invoice{" "}
                <span className="font-mono">{resolveInvoiceNumber(bill, allRows["invoices"], billSettings.invoicePrefix)}</span>
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{money(Number(bill["total"] ?? totals.total))}</p>
            </div>
            {pointsSummary ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                <p className="mb-2 font-medium">Loyalty points</p>
                <dl className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Previous balance</dt>
                    <dd className="tabular-nums">{pointsSummary.before.toLocaleString("en-IN")} pts</dd>
                  </div>
                  {pointsSummary.redeemed > 0 ? (
                    <div className="flex justify-between text-amber-700 dark:text-amber-400">
                      <dt>Redeemed</dt>
                      <dd className="tabular-nums">−{pointsSummary.redeemed.toLocaleString("en-IN")} pts</dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-primary">
                    <dt>Added this bill</dt>
                    <dd className="tabular-nums">+{pointsSummary.earned.toLocaleString("en-IN")} pts</dd>
                  </div>
                  <div className="flex justify-between border-t border-border/60 pt-1 font-semibold">
                    <dt>New balance</dt>
                    <dd className="tabular-nums">{pointsSummary.after.toLocaleString("en-IN")} pts</dd>
                  </div>
                </dl>
              </div>
            ) : null}
            <Button
              className="w-full"
              variant="outline"
              onClick={() => {
                const payload = lastPrintRef.current;
                const stored = (allRows["invoices"] ?? []).find((i) => String(i.id) === String(bill.id));
                const ok = payload
                  ? printSalonBill({
                      ...payload,
                      billNo: resolveInvoiceNumber(bill, allRows["invoices"], billSettings.invoicePrefix),
                      invoiceId: bill.id,
                      invoiceNo: String(bill["invoiceNo"] || stored?.["invoiceNo"] || ""),
                    })
                  : false;
                if (!ok) toast.error("Could not open the print dialog");
              }}
            >
              <Printer /> Print bill
            </Button>
            <Button className="w-full" onClick={() => setWaOpen(true)}>
              <Send /> Send on WhatsApp
            </Button>
            <Button variant="outline" className="w-full" onClick={newSale}>
              New sale
            </Button>
          </div>
        ) : (
          <div>
          <Button
            className="w-full"
            type="button"
            data-testid="pos-generate-bill"
            disabled={posting || quoteLoading || needsOutlet}
            onClick={() => void generateBill()}
          >
            <Receipt />{" "}
            {needsOutlet
              ? "Select outlet to bill"
              : posting
                ? "Saving bill…"
                : quoteLoading
                  ? "Recalculating…"
                  : "Generate bill"}
          </Button>
          </div>
        )}
        </div>
      </aside>

      <Dialog open={waOpen} onOpenChange={setWaOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Send receipt on WhatsApp</DialogTitle>
            <DialogDescription>
              {isConfigured
                ? "Sent through your connected Meta WhatsApp account."
                : "Meta WhatsApp API is not configured yet — the message will be queued."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="wa-number" className="mb-1.5">
                WhatsApp number
              </Label>
              <Input id="wa-number" value={waNumber} onChange={(e) => setWaNumber(e.target.value)} />
            </div>
            <pre className="max-h-60 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-xs whitespace-pre-wrap">
              {bill ? receiptText(bill) : ""}
            </pre>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWaOpen(false)}>
              Cancel
            </Button>
            <Button onClick={sendWhatsApp}>
              <Send /> Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
