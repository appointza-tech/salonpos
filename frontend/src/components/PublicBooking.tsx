import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { MapPin, Clock, Scissors, CalendarCheck, ExternalLink, CreditCard, Gift, TicketPercent, Layers, Sparkles, Check } from "lucide-react";
import { salonLogoUrl } from "@/brand";
import { ServiceThumb } from "@/components/ServiceThumb";
import { OfferCard } from "@/components/OfferCard";
import { ScratchCard } from "@/components/ScratchCard";
import { listOffersForPublicGuest, QR_OFFERS } from "@/pages/Offers/offer-redemption-service";
import { toRow } from "@/entity-row";
import { customerService, mergePosLookup } from "@/services/customer.service";
import { qrOfferService } from "@/services/qrOffer.service";
import { getCustomerRewardOptions, rewardCustomerIds } from "@/pages/Loyalty/rewards/reward-quote";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDataOptional, type Db, type Row } from "@/store";
import { resolvePublicGuestCustomer } from "@/pages/Book/public-guest";
import { publicSlug, useTenant } from "@/tenant";
import { usePublicSalonBootstrap } from "@/hooks/usePublicSalonBootstrap";
import { publicSalonService } from "@/services/public-salon.service";
import { authTokenStore } from "@/utils/auth-token.util";
import { dbWithRow, isBookableStaff, isPublishedService, isRowActive, isSlotFree, openingWindow, rowsAtLocation, serviceDurationMinutes, servicesAtOutlet, slotTimestamp, slotsInWindow, staffLeaveOnDate } from "@/pages/Book/booking";
import { resolveLocationQuery } from "@/pages/Book/location-resolve";
import { validateAppointmentBooking } from "@/pages/Pos/business/appointment-service";
import { addCalendarMonths } from "@/pages/Memberships/membership";
import { SpinWheel } from "@/components/SpinWheel";
import { uniquePrizeCatalog } from "@/pages/PrizeWheel/prize-help";
import { normalizePhone, referralCodeFor, SCRATCH_PRIZES, WHEEL_SEGMENTS } from "@/pages/LoyaltyQr/qr-loyalty";
import { readBookingRules, bookingDateMax, localToday } from "@/pages/Book/booking-rules";
import { findCustomerByPhoneInOrg } from "@/pages/Customers/customer-lookup";
import { upsertCustomerByPhone, isValidPhone } from "@/pages/Customers/customer-store";
import { appointmentServiceLabel, buildAppointmentRow } from "@/pages/Appointments/appointment-resolve";
import { customerSpunToday, getTodayWheelSpin, processWheelSpinResult } from "@/pages/PrizeWheel/wheel-service";
import {
  customerScratchedToday,
  getTodayScratchPlay,
  processScratchResult,
  selectScratchPrize,
} from "@/pages/ScratchCard/scratch-service";
import { guestRewardGamesForOrgRow, publicBookingSettingsForOrg } from "@/pages/Book/public-booking-settings";
import { parseStaffWorkingHours, staffOffersService } from "@/pages/Staff/staff-hours";
import { readServiceDisplaySettings } from "@/pages/Services/service-display-settings";
import { ServicePriceDisplay } from "@/components/ServicePriceDisplay";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";
import { ReferralShareCard } from "@/components/ReferralShareCard";
import { ensureCustomerReferralCode, applyReferralOnFirstService, validateWalkInCode, type WalkInCodeResult } from "@/pages/Loyalty/referral-service";
import {
  offerAvailWithinMessage,
  readRewardDistribution,
  rewardsEligibleForGuestTier,
} from "@/pages/PrizeWheel/reward-distribution";
import { readReferralRules } from "@/pages/Loyalty/referral-settings";
import { getCustomerLoyaltyBalance } from "@/pages/Loyalty/loyalty-service";
import type { EntityId } from "@/ids";
import { idNum, idStr } from "@/ids";

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const ANY_STYLIST = "Any available stylist";

function normalizeBookTime(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const m = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  return trimmed;
}

function publicMembershipPlanOk(plan: Row) {
  const name = String(plan["name"] ?? "").trim();
  const price = Number(plan["price"] ?? 0);
  const months = Number(plan["months"] ?? plan["duration"] ?? 0);
  if (!name || price <= 0) return false;
  if (String(plan["active"] ?? "Yes") === "No") return false;
  if (months < 0) return false;
  return true;
}

const BOOKING_DRAFT_KEY = "krios-public-booking-draft";

export function PublicBooking({
  showSwitcher = true,
  initialLocationId,
  bookingOrgId,
  publicOrgSlug,
  initialReferralCode,
}: {
  showSwitcher?: boolean;
  initialLocationId?: EntityId;
  /** When set (public slug page), always scope data to this org. */
  bookingOrgId?: EntityId;
  /** Slug from `/$orgSlug` — enables bootstrap before tenant list resolves. */
  publicOrgSlug?: string;
  initialReferralCode?: string;
}) {
  const { tenants, org, setOrgId } = useTenant();
  const adminCtx = useDataOptional();
  const adminRows = adminCtx?.allRows ?? {};
  const create = adminCtx?.create ?? (async () => undefined);
  const update = adminCtx?.update ?? (async () => undefined);
  const adminApplyCache = adminCtx?.applyCache;

  const activeOrg = useMemo(
    () => tenants.find((t) => String(t.orgId) === String(bookingOrgId)) ?? org,
    [tenants, bookingOrgId, org],
  );
  const navigate = useNavigate();
  const onPublicSalonRoute = Boolean(publicOrgSlug?.trim());
  const isPublicGuest = !authTokenStore.getAccessToken() && Boolean(onPublicSalonRoute || bookingOrgId);
  const usePublicSalonData = onPublicSalonRoute || isPublicGuest;
  const salonSlug = publicOrgSlug?.trim() || publicSlug(activeOrg);
  const usePublicSalonApi = onPublicSalonRoute && Boolean(salonSlug);
  const {
    db: bootDb,
    loading: bootLoading,
    error: bootError,
    reload: reloadBootstrap,
  } = usePublicSalonBootstrap(
    usePublicSalonData && salonSlug ? salonSlug : undefined,
    Number(initialLocationId) || 0,
  );
  const bootOrgId = bootDb?.organizations?.[0]?.["orgId"];
  const activeOrgId = (bookingOrgId ?? bootOrgId ?? activeOrg.orgId) as EntityId;
  const [guestRows, setGuestRows] = useState<Db>({});
  useEffect(() => {
    if (bootDb) setGuestRows(bootDb);
  }, [bootDb]);
  const applyCache = useCallback((updater: (prev: Db) => Db) => {
    setGuestRows((prev) => updater(prev));
  }, []);
  const allRows = usePublicSalonData ? guestRows : adminRows;

  useEffect(() => {
    if (onPublicSalonRoute) return;
    const oid = Number(bookingOrgId || bootOrgId);
    if (oid > 0 && String(oid) !== String(org.orgId)) setOrgId(oid);
  }, [bookingOrgId, bootOrgId, org.orgId, setOrgId, onPublicSalonRoute]);

  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((o) => String(o["orgId"]) === String(activeOrgId)),
    [allRows, activeOrgId],
  );

  useEffect(() => {
    if (!onPublicSalonRoute) return;
    const name = String(orgRow?.["name"] ?? activeOrg.name ?? "").trim();
    if (!name) return;
    document.title = `${name} — Book online`;
  }, [onPublicSalonRoute, orgRow, activeOrg.name]);
  const bookingFeatures = useMemo(
    () => publicBookingSettingsForOrg(allRows, activeOrgId),
    [allRows, activeOrgId],
  );
  const rewardDist = useMemo(() => readRewardDistribution(orgRow), [orgRow]);
  const serviceDisplay = useMemo(() => readServiceDisplaySettings(orgRow, activeOrgId), [orgRow, activeOrgId]);

  const outletChoices = useMemo(() => {
    if (usePublicSalonData && (allRows["locations"] ?? []).length) {
      return (allRows["locations"] ?? [])
        .map((l) => ({
          ...l,
          orgId: l["orgId"] ?? activeOrgId,
          status: l["status"] ?? "Active",
        }))
        .filter(
          (l) =>
            String(l["orgId"]) === String(activeOrgId) &&
            String(l["status"] ?? "Active").toLowerCase() !== "inactive",
        );
    }
    return activeOrg.locations.map((l) => ({
      id: l.locationId,
      locationId: l.locationId,
      orgId: activeOrgId,
      name: l.name,
      lat: l.lat,
      lng: l.lng,
      city: l.city,
      address: l.address,
    })) as Row[];
  }, [usePublicSalonData, allRows, activeOrgId, activeOrg.locations]);

  const [locationId, setLocationId] = useState<EntityId>("");
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [staffName, setStaffName] = useState(ANY_STYLIST);
  const [date, setDate] = useState(localToday());
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  useEffect(() => {
    if (!outletChoices.length) return;
    const fromUrl = resolveLocationQuery(outletChoices, activeOrgId, initialLocationId);
    const next = fromUrl || String(outletChoices[0]["locationId"] ?? outletChoices[0].id ?? "");
    setLocationId((prev) => (prev && outletChoices.some((l) => String(l["locationId"] ?? l.id) === String(prev)) ? prev : next));
  }, [outletChoices, activeOrgId, initialLocationId]);

  useEffect(() => {
    if (!isPublicGuest || !salonSlug) return;
    try {
      const raw = sessionStorage.getItem(`${BOOKING_DRAFT_KEY}:${salonSlug}`);
      if (!raw) return;
      const draft = JSON.parse(raw) as { name?: string; phone?: string };
      if (draft.name && !name) setName(draft.name);
      if (draft.phone && !phone) setPhone(draft.phone);
    } catch {
      /* ignore */
    }
  }, [isPublicGuest, salonSlug]);

  useEffect(() => {
    if (!isPublicGuest || !salonSlug) return;
    try {
      sessionStorage.setItem(`${BOOKING_DRAFT_KEY}:${salonSlug}`, JSON.stringify({ name, phone }));
    } catch {
      /* ignore */
    }
  }, [isPublicGuest, salonSlug, name, phone]);
  const [referredBy, setReferredBy] = useState(() => String(initialReferralCode ?? "").trim().toUpperCase());
  const [codeCheck, setCodeCheck] = useState<WalkInCodeResult | null>(null);
  const [codeChecking, setCodeChecking] = useState(false);
  const [booked, setBooked] = useState<Row | null>(null);
  const [planId, setPlanId] = useState("");
  const [payment, setPayment] = useState("UPI");
  const [saving, setSaving] = useState(false);
  const [purchased, setPurchased] = useState<Row | null>(null);
  const [wheelPrize, setWheelPrize] = useState("");
  const [scratchPrize, setScratchPrize] = useState("");

  const locationRow = outletChoices.find(
    (l) => String(l["locationId"] ?? l.id) === String(locationId),
  ) ?? outletChoices[0] ?? null;
  const location = locationRow
    ? {
        locationId: String(locationRow["locationId"] ?? locationRow.id) as EntityId,
        name: String(locationRow["name"] ?? ""),
        lat: Number(locationRow["lat"] ?? 0),
        lng: Number(locationRow["lng"] ?? 0),
        city: String(locationRow["city"] ?? ""),
        address: String(locationRow["address"] ?? ""),
      }
    : activeOrg.locations.find((l) => String(l.locationId) === String(locationId)) ?? activeOrg.locations[0] ?? null;

  const services = useMemo(
    () =>
      servicesAtOutlet(allRows["services"] ?? [], activeOrgId, location?.locationId ?? "").filter(isPublishedService),
    [allRows, activeOrgId, location?.locationId],
  );
  const staff = useMemo(
    () => rowsAtLocation(allRows["staff"] ?? [], activeOrgId, location?.locationId ?? "").filter(isBookableStaff),
    [allRows, activeOrgId, location?.locationId],
  );
  const staffForBooking = useMemo(() => {
    if (!serviceIds.length) return staff;
    return staff.filter((s) => serviceIds.some((id) => staffOffersService(s, id)));
  }, [staff, serviceIds]);
  const membershipPlans = useMemo(
    () =>
      (allRows["membershipPlans"] ?? []).filter(
        (p) =>
          String(p["orgId"]) === String(activeOrgId) &&
          String(p["status"] ?? "Active") === "Active" &&
          publicMembershipPlanOk(p),
      ),
    [allRows, activeOrgId],
  );
  const appointments = useMemo(() => {
    const rows = allRows["appointments"] ?? [];
    const loc = location?.locationId ?? "";
    if (isPublicGuest) {
      return rows.filter((a) => !loc || String(a["locationId"] ?? "") === String(loc));
    }
    return rows.filter((a) => String(a["orgId"]) === String(activeOrgId));
  }, [allRows, activeOrgId, isPublicGuest, location?.locationId]);

  const matchedCustomer = useMemo(
    () =>
      findCustomerByPhoneInOrg(
        allRows["customers"] ?? [],
        phone,
        activeOrgId,
        location?.locationId,
        location?.name,
      ),
    [allRows, activeOrgId, phone, location?.locationId, location?.name],
  );
  const guestTier = String(matchedCustomer?.["tier"] ?? "Bronze");
  const { scratch: showScratchGame, wheel: showWheelGame } = guestRewardGamesForOrgRow(
    allRows,
    activeOrgId,
    guestTier,
  );
  const guestRewardBlurb = useMemo(() => {
    const parts = ["Book a service"];
    if (showScratchGame) parts.push("scratch a daily reward card");
    if (showWheelGame) parts.push("spin the prize wheel");
    parts.push("buy a membership");
    return parts.join(", ").replace(/, ([^,]*)$/, ", or $1") + ". All of it syncs to the salon workspace.";
  }, [showScratchGame, showWheelGame]);
  useEffect(() => {
    const known = String(matchedCustomer?.["name"] ?? "").trim();
    if (known) setName(known);
  }, [matchedCustomer]);
  const phoneReady = isValidPhone(phone);
  const shareCode = matchedCustomer
    ? ensureCustomerReferralCode(matchedCustomer)
    : phoneReady && name.trim()
      ? referralCodeFor(name, phone)
      : "";

  useEffect(() => {
    const oid = Number(activeOrgId);
    if (!oid || onPublicSalonRoute) return;
    let cancelled = false;
    void qrOfferService
      .select({ orgId: oid })
      .then((items) => {
        if (cancelled) return;
        const merge = (prev: Db) => ({
          ...prev,
          qrOffers: [
            ...(prev["qrOffers"] ?? []).filter((r) => String(r["orgId"]) !== String(oid)),
            ...items.map((item) => toRow(item as unknown as Record<string, unknown>)),
          ],
        });
        if (adminApplyCache) adminApplyCache(merge);
        else applyCache(merge);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeOrgId, applyCache, onPublicSalonRoute]);

  useEffect(() => {
    if (!phoneReady || !Number(activeOrgId)) return;
    let cancelled = false;
    const lookup = usePublicSalonApi
      ? publicSalonService.lookupCustomer(salonSlug, {
          locationId: Number(location?.locationId) || 0,
          phone: normalizePhone(phone),
        })
      : customerService.lookupAtPos({
          orgId: Number(activeOrgId),
          locationId: Number(location?.locationId) || 0,
          phone: normalizePhone(phone),
        });
    void lookup
      .then((res) => {
        if (cancelled || !res?.customer) return;
        applyCache((prev) => mergePosLookup(prev, res));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [phoneReady, phone, activeOrgId, location?.locationId, applyCache, usePublicSalonApi, salonSlug]);

  useEffect(() => {
    const code = referredBy.trim();
    if (!code) {
      setCodeCheck(null);
      setCodeChecking(false);
      return;
    }
    let cancelled = false;
    setCodeChecking(true);
    const timer = window.setTimeout(() => {
      void validateWalkInCode(allRows, activeOrgId, code, phone, true, {
        locationId: location?.locationId,
        hasService: serviceIds.length > 0,
        publicSalonSlug: usePublicSalonApi ? salonSlug : undefined,
      })
        .then((res) => {
          if (cancelled) return;
          setCodeCheck(res);
        })
        .finally(() => {
          if (!cancelled) setCodeChecking(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referredBy, phone, activeOrgId, location?.locationId, serviceIds.length]);

  const rewardOptions = useMemo(
    () =>
      matchedCustomer
        ? getCustomerRewardOptions(allRows, String(matchedCustomer.id), rewardCustomerIds(allRows, matchedCustomer))
        : { wheelSpins: [], scratchPlays: [], offers: [], partners: [] },
    [matchedCustomer, allRows],
  );

  const eligibleOffers = useMemo(() => {
    const refHint = Boolean((initialReferralCode ?? "").trim() || referredBy.trim());
    if (!location) return [];
    if (!phoneReady && !refHint) return [];
    const guestIsNew =
      !matchedCustomer ||
      Number(matchedCustomer["totalVisits"] ?? matchedCustomer["visits"] ?? 0) <= 0;
    const pool = listOffersForPublicGuest(allRows, {
      orgId: activeOrgId,
      locationId: location.locationId,
      customer: matchedCustomer,
      treatAsNewGuest:
        guestIsNew ||
        Boolean(referredBy.trim() && codeCheck?.applies !== false) ||
        (refHint && !matchedCustomer),
    });
    const previewTitle = String(codeCheck?.guestOfferTitle ?? "").trim();
    if (previewTitle && !pool.some((o) => String(o["title"]) === previewTitle)) {
      return [
        {
          id: "guest-offer-preview",
          orgId: activeOrgId,
          locationId: location.locationId,
          title: previewTitle,
          description: "Available for new guests when you complete your first booking.",
          offerType: "Promotion",
          eligibleSegment: codeCheck?.guestOfferSegment ?? "New customer",
          status: "Active",
        } as Row,
        ...pool,
      ];
    }
    if (guestIsNew && pool.length === 0) {
      const rules = readReferralRules(orgRow);
      const pct = rules.rewardValue || 10;
      const title = rules.rewardNewGuest
        ? `Welcome — ${pct}% off your first visit (referral)`
        : "Welcome — new guest offer";
      return [
        {
          id: "welcome-default-preview",
          orgId: activeOrgId,
          locationId: location.locationId,
          title,
          description: "Show this when you book or pay at the salon.",
          offerType: "Percentage discount",
          eligibleSegment: "New customer",
          status: "Active",
          value: pct,
        } as Row,
      ];
    }
    return pool;
  }, [
    allRows,
    activeOrgId,
    location,
    phoneReady,
    matchedCustomer,
    referredBy,
    initialReferralCode,
    codeCheck?.applies,
    codeCheck?.guestOfferTitle,
    codeCheck?.guestOfferSegment,
    orgRow,
  ]);
  const locationOfferCount = useMemo(() => {
    if (!location) return 0;
    return listOffersForPublicGuest(allRows, {
      orgId: activeOrgId,
      locationId: location.locationId,
      treatAsNewGuest: true,
    }).length;
  }, [allRows, activeOrgId, location]);
  const wheelSegments = useMemo(() => {
    const loc = location?.locationId ?? "";
    const all = (allRows[WHEEL_SEGMENTS] ?? []).filter((s) => String(s["orgId"]) === String(activeOrgId));
    const here = all.filter(
      (s) => !s["locationId"] || String(s["locationId"]) === loc || String(s["locationId"]) === "0",
    );
    const base = uniquePrizeCatalog(here.length ? here : all);
    return rewardsEligibleForGuestTier(base, guestTier);
  }, [allRows, activeOrgId, location?.locationId, guestTier]);
  const scratchPrizes = useMemo(() => {
    const loc = location?.locationId ?? "";
    const all = (allRows[SCRATCH_PRIZES] ?? []).filter((s) => String(s["orgId"]) === String(activeOrgId));
    const here = all.filter(
      (s) => !s["locationId"] || String(s["locationId"]) === loc || String(s["locationId"]) === "0",
    );
    const base = uniquePrizeCatalog((here.length ? here : all).filter(isRowActive));
    return rewardsEligibleForGuestTier(base, guestTier);
  }, [allRows, activeOrgId, location?.locationId, guestTier]);
  const alreadyScratchedToday = useMemo(() => {
    if (!matchedCustomer) return "";
    if (customerScratchedToday(allRows, String(matchedCustomer.id))) {
      const play = getTodayScratchPlay(allRows, String(matchedCustomer.id));
      return String(play?.["label"] ?? matchedCustomer["lastScratchPrize"] ?? "today");
    }
    return "";
  }, [allRows, matchedCustomer]);
  const alreadySpunToday = useMemo(() => {
    if (!matchedCustomer) return "";
    if (customerSpunToday(allRows, String(matchedCustomer.id))) {
      const spin = getTodayWheelSpin(allRows, String(matchedCustomer.id));
      return String(spin?.["label"] ?? matchedCustomer["lastWheelPrize"] ?? "today");
    }
    return "";
  }, [allRows, matchedCustomer]);
  const selectedServices = useMemo(
    () => services.filter((s) => serviceIds.includes(String(s.id))),
    [services, serviceIds],
  );
  const service = selectedServices[0] ?? null;
  const serviceNames = selectedServices.map((s) => String(s["name"] ?? "")).filter(Boolean);
  const serviceLabel = serviceNames.join(" + ");
  const serviceTotalPrice = selectedServices.reduce((sum, s) => sum + Number(s["price"] ?? 0), 0);
  const plan = membershipPlans.find((p) => String(p.id) === planId) ?? null;
  const gstRate = 18;
  const planPrice = Number(plan?.["price"] ?? 0);
  const planTax = Math.round(planPrice * (gstRate / 100));
  const planTotal = planPrice + planTax;

  function upsertCustomer(guestName = name.trim() || String(matchedCustomer?.["name"] ?? "").trim()) {
    return upsertCustomerByPhone(
      { db: allRows, create, update },
      {
        orgId: activeOrgId,
        name: guestName,
        phone,
        locationId: location?.locationId ?? "",
        outlet: location?.name ?? "",
        lastVisit: localToday(),
      },
    );
  }

  const bookingRules = useMemo(() => {
    const orgRow = (allRows["organizations"] ?? []).find((o) => String(o["orgId"]) === String(activeOrgId));
    return readBookingRules(orgRow, activeOrgId);
  }, [allRows, activeOrgId]);
  const duration = selectedServices.reduce(
    (sum, s) => sum + serviceDurationMinutes(s["duration"], Number(bookingRules.duration) || 60),
    0,
  );
  const stylist =
    staffName === ANY_STYLIST ? null : (staffForBooking.find((s) => String(s["name"]) === staffName) ?? null);
  const bookingStaff =
    staffName === ANY_STYLIST ? staffForBooking : stylist ? [stylist] : [];
  const staffOff = useMemo(() => {
    const orgShifts = (allRows["shifts"] ?? []).filter((s) => String(s["orgId"]) === String(activeOrgId));
    const orgLeaves = (allRows["leaves"] ?? []).filter((s) => String(s["orgId"]) === String(activeOrgId));
    const pool = staffName === ANY_STYLIST ? staffForBooking : stylist ? [stylist] : [];
    if (!pool.length) return null;
    if (staffName === ANY_STYLIST) {
      return pool.some((s) => !staffLeaveOnDate(orgLeaves, orgShifts, s.id, date, s)) ? null : { kind: "leave" as const };
    }
    if (!stylist) return null;
    return staffLeaveOnDate(orgLeaves, orgShifts, stylist.id, date, stylist);
  }, [allRows, activeOrgId, stylist, staffName, date, staffForBooking]);
  const slotWindow = useMemo(() => {
    const orgShifts = (allRows["shifts"] ?? []).filter((s) =>
      isPublicGuest ? true : String(s["orgId"]) === String(activeOrgId),
    );
    const stylistHours = stylist ? parseStaffWorkingHours(stylist) : undefined;
    return openingWindow(orgShifts, date, stylist?.id, stylistHours ?? bookingRules.hours);
  }, [allRows, activeOrgId, isPublicGuest, stylist, date, bookingRules.hours]);
  const slots = useMemo(() => {
    if (!service || !staffName || !location || !bookingRules.onlineBooking) return [];
    if (staffOff || slotWindow.closed || !bookingStaff.length) return [];
    const step = Math.max(5, Number(bookingRules.duration) || 30);
    const noticeMs = Math.max(0, Number(bookingRules.minNotice) || 0) * 60 * 60 * 1000;
    const soonest = Date.now() + noticeMs;
    return slotsInWindow(slotWindow.open, slotWindow.close, duration, step).map((t) => {
      const at = slotTimestamp(date, t);
      const tooSoon = Number.isFinite(at) && at < soonest;
      const taken = !bookingStaff.some((s) =>
        isSlotFree(appointments, {
          staff: String(s["name"]),
          staffId: s.id,
          date,
          time: t,
          duration,
          locationId: location.locationId,
        }),
      );
      return { time: t, free: !tooSoon && !taken, tooSoon, taken };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointments, staffName, date, duration, service, location?.locationId, bookingStaff, slotWindow, bookingRules, staffOff]);

  async function book() {
    if (saving) return;
    const guestName = name.trim() || String(matchedCustomer?.["name"] ?? "").trim();
    if (!selectedServices.length || !staffName || !time || !guestName || !phone || !location)
      return void toast.error("Pick at least one service and fill every field to confirm");
    const bookTime = normalizeBookTime(time);
    let resolvedStaffName = staffName;
    let staffRow = staff.find((s) => String(s["name"]) === staffName) ?? null;
    if (staffName === ANY_STYLIST) {
      staffRow =
        bookingStaff.find((s) =>
          isSlotFree(appointments, {
            staff: String(s["name"]),
            staffId: s.id,
            date,
            time: bookTime,
            duration,
            locationId: location.locationId,
          }),
        ) ?? bookingStaff[0] ?? null;
      resolvedStaffName = staffRow ? String(staffRow["name"]) : ANY_STYLIST;
    }
    const availability = validateAppointmentBooking(allRows, {
      orgId: activeOrgId,
      locationId: location.locationId,
      staffName: resolvedStaffName,
      date,
      time: bookTime,
      duration,
      serviceId: String(service?.id ?? ""),
    });
    if (!availability.ok) return void toast.error(availability.error);

    let offerKind = codeCheck?.kind;
    let offerApplies = codeCheck?.applies !== false;
    if (referredBy.trim()) {
      const offerCode = await validateWalkInCode(allRows, activeOrgId, referredBy, phone, true, {
        locationId: location.locationId,
        hasService: selectedServices.length > 0,
        publicSalonSlug: usePublicSalonApi ? salonSlug : undefined,
      });
      setCodeCheck(offerCode);
      if (!offerCode.ok) return void toast.error(offerCode.reason ?? "Invalid coupon or referral code");
      offerKind = offerCode.kind;
      offerApplies = offerCode.applies !== false;
    }

    setSaving(true);
    if (!onPublicSalonRoute) setOrgId(activeOrgId);
    try {
    let customer: Row;
    let savedAppt: Row | void;
    if (onPublicSalonRoute && salonSlug) {
      const res = await publicSalonService.bookAppointment(salonSlug, {
        locationId: Number(location.locationId),
        name: guestName,
        phone,
        email: String(matchedCustomer?.["email"] ?? "").trim(),
        staffId: Number(staffRow?.id) || 0,
        staff: resolvedStaffName,
        serviceIds: selectedServices.map((s) => String(s.id)).join(","),
        service: serviceLabel,
        date,
        time: bookTime,
        duration,
        notes: `Online booking · ${phone}`,
        referredBy: referredBy.trim(),
      });
      customer = toRow(res.customer as Record<string, unknown>);
      savedAppt = toRow(res.appointment as Record<string, unknown>);
      if (referredBy.trim() && String(customer["referredBy"] ?? "").trim()) {
        toast.success("Referral applied", { description: "Rewards will appear in referral history." });
      }
      setGuestRows((prev) => ({
        ...prev,
        customers: [customer, ...(prev.customers ?? [])],
        appointments: [savedAppt as Row, ...(prev.appointments ?? [])],
      }));
      if (referredBy.trim()) {
        try {
          const lookup = await publicSalonService.lookupCustomer(salonSlug, {
            locationId: Number(location.locationId) || 0,
            phone: normalizePhone(phone),
          });
          setGuestRows((prev) => mergePosLookup(prev, lookup));
        } catch {
          /* lookup optional */
        }
        void reloadBootstrap();
      }
    } else {
      customer = await upsertCustomerByPhone(
        { db: allRows, create, update },
        {
          orgId: activeOrgId,
          name: guestName,
          phone,
          locationId: location.locationId,
          outlet: location.name,
          lastVisit: date,
        },
      );
      const appt = buildAppointmentRow({
        customer,
        service: service!,
        serviceIds: selectedServices.map((s) => s.id),
        serviceNames: serviceNames,
        staffName: resolvedStaffName,
        staff: staffRow,
        locationId: location.locationId,
        outlet: location.name,
        date,
        time,
        duration,
        status: "Pending",
        source: "Website",
        notes: `Online booking · ${phone}`,
      });
      savedAppt = await create("appointments", appt);
    }
    if (offerKind === "referral" && referredBy.trim() && !onPublicSalonRoute) {
      const claimed = applyReferralOnFirstService(
        { db: dbWithRow(allRows, "customers", customer), create, update },
        {
          newCustomer: customer,
          orgId: activeOrgId,
          locationId: location.locationId,
          referredByCode: referredBy,
          hasService: selectedServices.length > 0,
          excludeAppointmentId: savedAppt && typeof savedAppt === "object" ? savedAppt.id : undefined,
        },
      );
      if (claimed.ok) {
        toast.success("Referral applied", { description: "First service booking at this salon — one time only." });
      } else if (offerApplies === false || claimed.reason) {
        toast.info(claimed.reason ?? "Referral was not applied");
      }
    }
    setBooked(savedAppt as Row);
    setTime("");
    toast.success("Appointment confirmed", { description: `${date} ${time} · ${resolvedStaffName}` });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not book that time");
    } finally {
      setSaving(false);
    }
  }

  async function ensureGuest(): Promise<Row | null> {
    if (!isValidPhone(phone)) {
      toast.error("Enter your mobile so the wheel is saved against your account");
      return null;
    }
    const guestName = name.trim() || String(matchedCustomer?.["name"] ?? "");
    if (!guestName) {
      toast.error("Enter your name to spin");
      return null;
    }
    if (!location) return null;
    if (!onPublicSalonRoute) setOrgId(activeOrgId);
    try {
      if (usePublicSalonApi && salonSlug) {
        const guest = await resolvePublicGuestCustomer({
          slug: salonSlug,
          orgId: activeOrgId,
          locationId: location.locationId,
          name: guestName,
          phone,
          db: allRows,
          matched: matchedCustomer,
        });
        setGuestRows((prev) => ({
          ...prev,
          customers: [
            guest,
            ...(prev.customers ?? []).filter((c) => String(c.id) !== String(guest.id)),
          ],
        }));
        return guest;
      }
      if (!adminCtx) {
        toast.error("Salon data is still loading — try again in a moment");
        return null;
      }
      return await upsertCustomerByPhone(
        { db: allRows, create, update },
        {
          orgId: activeOrgId,
          name: guestName,
          phone,
          locationId: location.locationId,
          outlet: location.name,
          lastVisit: localToday(),
        },
      );
    } catch {
      return null;
    }
  }

  async function buyMembership() {
    if (saving) return;
    const guestName = name.trim() || String(matchedCustomer?.["name"] ?? "").trim();
    if (!plan || !guestName || !phone.trim() || !location)
      return void toast.error("Enter your name and mobile, then pick a membership");
    if (phone.replace(/\D/g, "").length < 10) return void toast.error("Enter a valid 10-digit mobile number");
    const already = (allRows["memberships"] ?? []).some(
      (m) =>
        String(m["status"] ?? "Active") === "Active" &&
        String(m["planId"] ?? m["plan"]) === String(plan.id) &&
        (String(m["customerId"]) === String(matchedCustomer?.id ?? "") ||
          String(m["customer"] ?? "").trim().toLowerCase() === guestName.toLowerCase()),
    );
    if (already) return void toast.error("This membership is already active for this customer");

    setSaving(true);
    if (!onPublicSalonRoute) setOrgId(activeOrgId);
    try {
    const start = localToday();
    const months = Math.max(1, Number(plan["validityMonths"] ?? 12));
    const customer = await upsertCustomer(guestName);
    const enrollment: Row = {
      id: 0,
      planId: String(plan.id),
      plan: String(plan["name"]),
      customerId: String(customer.id),
      startDate: start,
      endDate: addCalendarMonths(start, months),
      used: 0,
      status: "Active",
      locationId: location.locationId,
    };
    const savedEnrollment = await create("memberships", enrollment);
    if (savedEnrollment) {
      await update("customers", String(customer.id), {
        ...customer,
        membershipId: String(savedEnrollment.id),
      });
    }
    await create("invoices", {
      id: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      customerId: String(customer.id),
      customer: String(customer["name"]),
      customerPhone: String(customer["phone"] ?? phone),
      outlet: location.name,
      date: start,
      items: `Membership · ${String(plan["name"])}`,
      subtotal: planPrice,
      discount: 0,
      gstRate,
      tax: planTax,
      total: planTotal,
      payment,
      status: "Paid",
      locationId: location.locationId,
    });
    setPurchased(savedEnrollment ?? enrollment);
    toast.success("Membership purchased", {
      description: `${String(plan["name"])} · ${money(planTotal)} · ${payment}`,
    });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not take payment");
    } finally {
      setSaving(false);
    }
  }

  if (onPublicSalonRoute && bootError && !bootLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-foreground">Salon not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            We couldn&apos;t load this booking page. Check the link or pick another salon.
          </p>
          <Button asChild className="mt-6">
            <Link to="/">Go home</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (onPublicSalonRoute && bootLoading && !bootDb) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <p className="text-sm text-muted-foreground">Loading salon…</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4 sm:py-4">
          <div className="flex items-center gap-3">
            <img src={salonLogoUrl(activeOrg.logo || String(orgRow?.["logo"] ?? ""))} alt={activeOrg.name} width={40} height={40} className="size-10 shrink-0 object-contain" />
            <div>
              <p className="font-display text-lg leading-tight font-semibold">{activeOrg.name}</p>
              <p className="text-xs text-muted-foreground">{activeOrg.domain} · Powered by Krios</p>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <LanguageSwitcher compact />
            {showSwitcher && (
            <Select value={activeOrgId} onValueChange={(v) => setOrgId(v)}>
              <SelectTrigger className="w-full max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tenants.map((t) => (
                  <SelectItem key={t.orgId} value={t.orgId}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            )}
            <Button variant="outline" asChild>
              <Link to="/login">Salon login</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-3 py-6 sm:px-4 sm:py-8">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-8">
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">Book your next appointment</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {activeOrg.businessType} · {guestRewardBlurb}
          </p>
        </section>

        <section>
          <h2 className="font-display text-xl">Our locations</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {outletChoices.map((l) => {
              const locKey = String(l["locationId"] ?? l.id);
              const lat = Number(l["lat"] ?? 0);
              const lng = Number(l["lng"] ?? 0);
              const mapQuery =
                lat && lng
                  ? `${lat},${lng}`
                  : encodeURIComponent([String(l["address"] ?? ""), String(l["city"] ?? ""), String(l["name"] ?? "")].filter(Boolean).join(", "));
              return (
              <button
                key={locKey}
                type="button"
                data-testid="public-outlet"
                data-outlet-name={String(l["name"] ?? "")}
                onClick={() => {
                  setLocationId(locKey);
                  setServiceIds([]);
                  setStaffName(ANY_STYLIST);
                  if (onPublicSalonRoute && publicOrgSlug) {
                    void navigate({
                      to: "/$orgSlug",
                      params: { orgSlug: publicOrgSlug },
                      search: (prev) => {
                        const lid = Number(l["locationId"] ?? l.id ?? 0);
                        return {
                          ...prev,
                          loc: lid > 0 ? lid : undefined,
                          ref: prev.ref,
                        };
                      },
                      replace: true,
                    });
                  }
                }}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  locKey === String(location?.locationId ?? "") ? "border-primary bg-primary/5" : "border-border bg-card"
                }`}
              >
                <p className="flex items-center gap-2 font-medium">
                  <MapPin className="size-4 text-primary" /> {String(l["name"] ?? "")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{String(l["address"] ?? "")}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {String(l["phone"] ?? "")}
                  {lat && lng ? ` · ${lat.toFixed(4)}, ${lng.toFixed(4)}` : ""}
                </p>
                <a
                  className="mt-2 inline-flex items-center gap-1 text-xs text-primary"
                  href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  View on map <ExternalLink className="size-3" />
                </a>
              </button>
            );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <h2 className="font-display text-xl">Your details</h2>
          {referredBy.trim() ? (
            <p className="mt-1 text-sm text-primary">
              Booking with code <span className="font-mono font-semibold">{referredBy}</span>
              {phoneReady && codeChecking
                ? " — checking referral…"
                : codeCheck?.timedOut
                  ? " — referral on file (verification timed out; you can still book)."
                : phoneReady && serviceIds.length === 0
                  ? " — referral saved; pick a service to confirm it applies on this booking."
                : phoneReady && codeCheck?.applies === false
                  ? " — it will not apply (first service booking at this salon only, once per guest)."
                  : phoneReady && codeCheck?.applies
                    ? " — it applies on this first service booking only, once."
                    : " — referral saved; pick a service to confirm it applies on this booking."}
            </p>
          ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Enter your mobile. If we already know you, your name fills in. This name and mobile are used for
            {showWheelGame || showScratchGame
              ? ` ${[
                  showScratchGame ? "scratch card" : "",
                  showWheelGame ? "prize wheel" : "",
                ]
                  .filter(Boolean)
                  .join(" and ")},`
              : ""}{" "}
            booking and membership.
          </p>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="guest-phone" className="mb-1.5">
                Mobile number
              </Label>
              <Input
                id="guest-phone"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98765 43210"
              />
            </div>
            <div>
              <Label htmlFor="guest-name" className="mb-1.5">
                Your name
              </Label>
              <Input id="guest-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Fills in when we know this number" />
            </div>
          </div>
          {!matchedCustomer || !String(matchedCustomer["referredBy"] ?? "").trim() ? (
            <div className="mt-3 max-w-sm">
              <Label htmlFor="guest-referral" className="mb-1.5">
                Referral or coupon code (optional)
              </Label>
              <Input
                id="guest-referral"
                value={referredBy}
                onChange={(e) => setReferredBy(e.target.value.toUpperCase())}
                placeholder="MUTH5400"
                aria-invalid={!!referredBy.trim() && codeCheck?.ok === false}
              />
              {codeChecking ? (
                <p className="mt-1 text-xs text-muted-foreground">Checking code…</p>
              ) : codeCheck?.ok && referredBy.trim() ? (
                <p className="mt-1 text-xs text-emerald-700">{codeCheck.label}</p>
              ) : codeCheck && !codeCheck.ok ? (
                <p className="mt-1 text-xs text-destructive">{codeCheck.reason}</p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  Friend’s referral applies once on a first service booking at this salon.
                </p>
              )}
            </div>
          ) : null}
          {shareCode ? (
            <ReferralShareCard
              className="mt-3 max-w-sm"
              code={shareCode}
              salonName={activeOrg.name}
              orgSlug={publicSlug(activeOrg)}
              locationId={location?.locationId}
            />
          ) : null}
          {matchedCustomer ? (
            <p className="mt-3 text-sm">
              Recognised as <strong>{String(matchedCustomer["name"])}</strong>
              {" · "}
              {String(matchedCustomer["tier"] ?? "Silver")} · {getCustomerLoyaltyBalance(allRows, String(matchedCustomer.id))} pts
            </p>
          ) : phoneReady ? (
            <p className="mt-3 text-sm text-muted-foreground">New guest — we&apos;ll show welcome offers for this outlet.</p>
          ) : null}
        </section>

        {phoneReady && location ? (
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl flex items-center gap-2">
                  <TicketPercent className="size-5 text-primary" />
                  Offers for you
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  At <strong>{location.name}</strong>
                  {matchedCustomer ? ` · personalised for ${String(matchedCustomer["name"])}` : " · welcome deals for new guests"}
                </p>
              </div>
              {eligibleOffers.length > 0 ? (
                <Badge variant="secondary" className="font-normal">
                  {eligibleOffers.length} active
                </Badge>
              ) : null}
            </div>

            {matchedCustomer &&
            (rewardOptions.offers.length > 0 ||
              rewardOptions.wheelSpins.length > 0 ||
              rewardOptions.scratchPlays.length > 0 ||
              rewardOptions.partners.length > 0) ? (
              <div className="mt-4 space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Unused — apply at POS</p>
                <p className="text-xs text-muted-foreground">
                  Same list the salon sees on POS for {String(matchedCustomer["name"])}. Show this when you pay.
                </p>
                {rewardOptions.offers.map((redemption) => (
                  <p key={String(redemption.id)} className="text-sm">
                    Offer · {String(redemption["offerTitle"] ?? redemption.id)}
                  </p>
                ))}
                {rewardOptions.wheelSpins.map((spin) => (
                  <p key={String(spin.id)} className="text-sm">
                    Wheel · {String(spin["label"])}
                    {spin["rewardType"] ? ` · ${String(spin["rewardType"])}` : ""}
                    {Number(spin["rewardValue"] ?? 0) > 0 ? ` ${String(spin["rewardValue"])}` : ""}
                  </p>
                ))}
                {rewardOptions.scratchPlays.map((play) => (
                  <p key={String(play.id)} className="text-sm">
                    Scratch · {String(play["label"])}
                    {play["rewardType"] ? ` · ${String(play["rewardType"])}` : ""}
                    {Number(play["rewardValue"] ?? 0) > 0 ? ` ${String(play["rewardValue"])}` : ""}
                  </p>
                ))}
                {rewardOptions.partners.map((coupon) => (
                  <p key={String(coupon.id)} className="text-sm">
                    Partner · {String(coupon["couponCode"])} — {String(coupon["offer"] ?? "").slice(0, 40)}
                  </p>
                ))}
              </div>
            ) : null}

            {eligibleOffers.length > 0 ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {eligibleOffers.map((offer) => (
                  <OfferCard
                    key={String(offer.id)}
                    offer={offer}
                    outletName={location.name}
                    services={allRows["services"] ?? []}
                    readOnly
                  />
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                {matchedCustomer &&
                (rewardOptions.offers.length > 0 ||
                  rewardOptions.wheelSpins.length > 0 ||
                  rewardOptions.scratchPlays.length > 0 ||
                  rewardOptions.partners.length > 0)
                  ? "Your unused rewards are listed above. Live outlet deals appear here when they match your profile."
                  : locationOfferCount > 0
                    ? "No offers match your profile at this outlet right now. Try another location or visit during your birthday week."
                    : "No live offers at this outlet yet. Check back soon or pick another location."}
              </p>
            )}
          </section>
        ) : null}

        {showScratchGame && phoneReady && location && scratchPrizes.length > 0 ? (
          <section className="overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-b from-card via-card to-amber-500/5 p-5 shadow-sm">
            <h2 className="font-display text-xl flex items-center gap-2">
              <Layers className="size-5 text-amber-500" />
              Scratch & win
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One scratch card per mobile per day at <strong>{location.name}</strong>. Rub the silver foil to reveal your prize.
            </p>
            {matchedCustomer && alreadyScratchedToday ? (
              <p className="mt-3 text-sm text-muted-foreground">You already scratched today.</p>
            ) : null}
            <div className="mt-5">
              {alreadyScratchedToday || scratchPrize ? (
                <div className="space-y-4">
                  <ScratchCard
                    prizeLabel={scratchPrize || alreadyScratchedToday}
                    brandName={activeOrg.name}
                    completed
                    availWithinDays={rewardDist.offerValidityDays}
                    onBegin={() => scratchPrize || alreadyScratchedToday}
                  />
                  <p className="text-center text-sm text-muted-foreground">
                    Today&apos;s prize for {name || String(matchedCustomer?.["name"] ?? "you")}:{" "}
                    <strong>{scratchPrize || alreadyScratchedToday}</strong>
                  </p>
                  {offerAvailWithinMessage(rewardDist.offerValidityDays, scratchPrize || alreadyScratchedToday) ? (
                    <p className="text-center text-sm font-medium">
                      {offerAvailWithinMessage(rewardDist.offerValidityDays, scratchPrize || alreadyScratchedToday)}
                    </p>
                  ) : null}
                </div>
              ) : (
                <ScratchCard
                  prizeLabel={scratchPrize}
                  brandName={activeOrg.name}
                  availWithinDays={rewardDist.offerValidityDays}
                  disabled={!phoneReady || (!name.trim() && !matchedCustomer) || scratchPrizes.length === 0}
                  onBegin={() => {
                    const guestPromise = ensureGuest();
                    return guestPromise.then(async (guest) => {
                    if (!guest || !location) return null;
                    const prize = selectScratchPrize(scratchPrizes, rewardDist.scratch, guestTier);
                    if (!prize) {
                      toast.error("No scratch prizes configured");
                      return null;
                    }
                    if (usePublicSalonApi) {
                      const api = await publicSalonService.recordScratchPlay(salonSlug, {
                        locationId: Number(location.locationId) || 0,
                        customerId: idNum(guest.id),
                        prizeId: idNum(prize.id),
                      });
                      if (api.duplicate) {
                        toast.message("You already scratched today", { description: api.label });
                        setScratchPrize(api.label);
                        return api.label;
                      }
                      if (!api.ok) {
                        toast.error(api.error ?? "Could not save scratch card");
                        return null;
                      }
                      setScratchPrize(api.label);
                      toast.success(`Prize saved to ${guest["name"]}`, {
                        description: [api.label, offerAvailWithinMessage(rewardDist.offerValidityDays, api.label)]
                          .filter(Boolean)
                          .join(" · "),
                      });
                      return api.label;
                    }
                    const store = { db: dbWithRow(allRows, "customers", guest), create, update };
                    const result = processScratchResult(store, {
                      customerId: String(guest.id),
                      prize,
                      locationId: location.locationId,
                      orgId: activeOrgId,
                      source: "public",
                    });
                    if (result.duplicate) {
                      toast.message("You already scratched today", { description: result.label });
                      setScratchPrize(result.label);
                      return result.label;
                    }
                    if (!result.ok) {
                      toast.error(result.error ?? "Could not save scratch card");
                      return null;
                    }
                    setScratchPrize(result.label);
                    toast.success(`Prize saved to ${guest["name"]}`, {
                      description: [result.label, offerAvailWithinMessage(rewardDist.offerValidityDays, result.label)]
                        .filter(Boolean)
                        .join(" · "),
                    });
                    return result.label;
                    });
                  }}
                  onRevealed={(label) => setScratchPrize(label)}
                />
              )}
            </div>
          </section>
        ) : null}

        {showWheelGame ? (
        <section className="overflow-hidden rounded-2xl bg-card p-5">
          <h2 className="font-display text-xl flex items-center gap-2">
            <Sparkles className="size-5 text-violet-500" />
            Prize wheel
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            One spin per person per day, saved on the mobile number above.
          </p>
          {matchedCustomer && alreadySpunToday ? (
            <p className="mt-3 text-sm text-muted-foreground">Already won {alreadySpunToday} today.</p>
          ) : null}
          <div className="mt-4">
            {alreadySpunToday || wheelPrize ? (
              <div className="mx-auto max-w-md rounded-2xl bg-gradient-to-br from-amber-500/10 via-card to-violet-500/10 p-6 text-center">
                <p className="text-xs font-semibold tracking-[0.2em] text-amber-600 uppercase">Today&apos;s prize</p>
                <p className="mt-2 font-display text-2xl font-semibold text-foreground">{wheelPrize || alreadySpunToday}</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  For {name || String(matchedCustomer?.["name"] ?? "you")} · show at checkout
                </p>
                {offerAvailWithinMessage(rewardDist.offerValidityDays, wheelPrize || alreadySpunToday) ? (
                  <p className="mt-2 text-sm font-medium">
                    {offerAvailWithinMessage(rewardDist.offerValidityDays, wheelPrize || alreadySpunToday)}
                  </p>
                ) : null}
              </div>
            ) : (
              <SpinWheel
                segments={wheelSegments}
                tierWeights={rewardDist.wheel}
                guestMaxTier={guestTier}
                availWithinDays={rewardDist.offerValidityDays}
                disabled={normalizePhone(phone).length < 10 || (!name.trim() && !matchedCustomer)}
                onResult={(seg) => {
                  void (async () => {
                    const guest = await ensureGuest();
                    if (!guest || !location) return;
                    if (usePublicSalonApi) {
                      const api = await publicSalonService.recordWheelSpin(salonSlug, {
                        locationId: Number(location.locationId) || 0,
                        customerId: idNum(guest.id),
                        segmentId: idNum(seg.id),
                      });
                      if (api.duplicate) {
                        toast.message("You already spun today", { description: api.label });
                        setWheelPrize(api.label);
                        return;
                      }
                      if (!api.ok) {
                        toast.error(api.error ?? "Could not save spin");
                        return;
                      }
                      setWheelPrize(api.label);
                    } else {
                      const store = { db: dbWithRow(allRows, "customers", guest), create, update };
                      const result = processWheelSpinResult(store, {
                        customerId: String(guest.id),
                        segment: seg,
                        locationId: location.locationId,
                        orgId: activeOrgId,
                        source: "public",
                      });
                      if (result.duplicate) {
                        toast.message("You already spun today", { description: result.label });
                        setWheelPrize(result.label);
                        return;
                      }
                      if (!result.ok) {
                        toast.error(result.error ?? "Could not save spin");
                        return;
                      }
                      setWheelPrize(result.label);
                    }
                    toast.success(`Prize saved to ${guest["name"]}`, {
                      description: [result.label, offerAvailWithinMessage(rewardDist.offerValidityDays, result.label)]
                        .filter(Boolean)
                        .join(" · "),
                    });
                  })();
                }}
              />
            )}
          </div>
        </section>
        ) : null}

        {membershipPlans.length > 0 && (
          <section>
            <h2 className="font-display text-xl">Buy a membership</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Pick a plan and pay. It is linked to the name and mobile you entered above.
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {membershipPlans.map((m) => (
                <button
                  key={String(m.id)}
                  type="button"
                  onClick={() => setPlanId(String(m.id))}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    String(m.id) === planId ? "border-primary bg-primary/5" : "border-border bg-card"
                  }`}
                >
                  <p className="flex items-center gap-2 font-medium">
                    <Gift className="size-4 text-primary" /> {String(m["name"])}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{String(m["benefits"])}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {Number(m["validityMonths"] ?? 0)} months
                    {Number(m["includedLimit"] ?? 0) <= 0
                      ? " · Unlimited included visits"
                      : ` · ${Number(m["includedLimit"])} included visits`}
                  </p>
                  <p className="mt-2 text-sm font-semibold text-primary">{money(Number(m["price"] ?? 0))}</p>
                </button>
              ))}
            </div>
            {plan && (
              <div className="mt-4 grid gap-3 rounded-xl border border-border bg-card p-5 shadow-sm sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5">Payment</Label>
                  <Select value={payment} onValueChange={setPayment}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Card">Card</SelectItem>
                      <SelectItem value="Cash">Pay at salon</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col justify-end">
                  <Button className="w-full" disabled={saving} onClick={() => void buyMembership()}>
                    <CreditCard /> {saving ? "Paying…" : `Pay ${money(planTotal)}`}
                  </Button>
                  <p className="mt-1 text-center text-[11px] text-muted-foreground">
                    {money(planPrice)} + {gstRate}% GST · {name || "Name"} · {phone || "mobile"}
                  </p>
                </div>
              </div>
            )}
            {purchased && (
              <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                Membership <span className="font-medium">{String(purchased["plan"])}</span> is active until{" "}
                {String(purchased["endDate"])}. Ref <span className="font-mono">{String(purchased.id)}</span>.
                <Badge variant="secondary" className="ml-2">
                  Linked to your number
                </Badge>
              </div>
            )}
          </section>
        )}

        <section className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="font-display text-xl">Services at {location?.name ?? "—"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Tap to add more than one service. Time needed is added up.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {services.length === 0 ? (
                <p className="text-sm text-muted-foreground">No services published for this location yet.</p>
              ) : (
                services.map((s) => {
                  const selected = serviceIds.includes(String(s.id));
                  return (
                  <button
                    key={String(s.id)}
                    type="button"
                    data-testid="public-service"
                    data-item-name={String(s["name"] ?? "")}
                    aria-pressed={selected}
                    onClick={() => {
                      const id = String(s.id);
                      setServiceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
                      setTime("");
                    }}
                    className={`rounded-lg border p-3 text-left ${
                      selected ? "border-primary bg-primary/5" : "border-border"
                    }`}
                  >
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <ServiceThumb imageId={s["imageId"]} name={String(s["name"])} size={36} />
                      {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                      {String(s["name"])}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {String(s["category"])} · {Number(s["duration"] ?? 0)} min
                    </p>
                    <p className="mt-1">
                      <ServicePriceDisplay price={Number(s["price"] ?? 0)} settings={serviceDisplay} />
                    </p>
                  </button>
                  );
                })
              )}
            </div>
            {selectedServices.length > 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                {selectedServices.length} selected · {duration} min
                {serviceTotalPrice > 0 ? ` · ${money(serviceTotalPrice)}` : ""}
                {serviceNames.length ? ` · ${serviceLabel}` : ""}
              </p>
            ) : null}
          </div>

          <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="font-display text-xl">Choose date & time</h2>
            <div>
              <Label className="mb-1.5">Stylist</Label>
              <Select value={staffName} onValueChange={setStaffName}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Any available stylist" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_STYLIST}>{ANY_STYLIST}</SelectItem>
                  {staffForBooking.map((s) => (
                    <SelectItem key={String(s.id)} value={String(s["name"])}>
                      {String(s["name"])} · {String(s["role"])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="bk-date" className="mb-1.5">
                Date
              </Label>
              <Input
                id="bk-date"
                type="date"
                value={date}
                min={localToday()}
                max={bookingDateMax(bookingRules.advanceDays)}
                onChange={(e) => setDate(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {Number(bookingRules.advanceDays) > 0
                  ? `You can book up to ${bookingRules.advanceDays} days ahead.`
                  : "You can book any future day."}
              </p>
            </div>
            <div>
              <Label className="mb-1.5 flex items-center gap-2">
                <Clock className="size-4" /> Available slots
              </Label>
              {staffOff ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  <p className="font-medium">This day is leave</p>
                  <p className="mt-0.5 text-xs text-amber-900/80">
                    {staffName} is on {staffOff.kind === "leave" ? "approved leave" : "weekly off"} on this date. Pick
                    another day or another stylist.
                  </p>
                </div>
              ) : slots.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {!service
                    ? "Pick one or more services to see open slots."
                    : !staffName
                      ? "Pick a stylist to see open slots."
                    : !bookingRules.onlineBooking
                      ? "Online booking is turned off in Settings."
                      : slotWindow.closed
                        ? "This day is leave. Pick another day."
                        : "No times fit this service on this date. Try another day or a shorter service."}
                </p>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {slots.map((s) => (
                    <button
                      key={s.time}
                      type="button"
                      data-testid={`booking-slot-${s.time}`}
                      data-slot-state={s.taken ? "taken" : s.tooSoon ? "past" : "free"}
                      disabled={!s.free}
                      onClick={() => setTime(s.time)}
                      title={s.taken ? "Already booked" : s.tooSoon ? "That time has passed or is inside the minimum notice" : undefined}
                      className={`rounded-md border px-2 py-1.5 text-xs ${
                        time === s.time
                          ? "border-primary bg-primary text-primary-foreground"
                          : s.free
                            ? "border-border hover:border-primary"
                            : s.taken
                              ? "cursor-not-allowed border-border bg-muted text-muted-foreground"
                              : "cursor-not-allowed border-dashed border-border text-muted-foreground line-through"
                      }`}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Booking as {name.trim() || "—"} · {phone.trim() || "add mobile above"}
            </p>
            <Button className="w-full" disabled={saving || !time || selectedServices.length === 0} onClick={() => void book()}>
              <CalendarCheck /> {saving ? "Booking…" : selectedServices.length > 1 ? `Confirm ${selectedServices.length} services` : "Confirm booking"}
            </Button>
            {booked && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                Booked <span className="font-mono">{String(booked.id)}</span> — {serviceLabel || appointmentServiceLabel(booked, services)} with{" "}
                {String(booked["staff"])} on {String(booked["date"])} at {String(booked["time"])}.
                <Badge variant="secondary" className="ml-2">
                  Synced to POS
                </Badge>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
