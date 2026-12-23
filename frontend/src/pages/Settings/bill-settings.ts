import { useCallback, useMemo } from "react";
import type { EntityId } from "@/ids";
import type { Db, Row } from "@/store";
import { useData } from "@/store";
import { useTenant } from "@/tenant";

export const GST_RATES = ["0", "5", "12", "18", "28"] as const;

export type BillSettings = {
  legalName: string;
  tagline: string;
  gstin: string;
  pan: string;
  address: string;
  landmark: string;
  city: string;
  pincode: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  defaultGstRate: number;
  /** From Outlets: when GST% > 0, catalog prices already include GST. */
  pricesIncludeGst: boolean;
  footer: string;
  softwareBy: string;
  showLogo: boolean;
  logoSize: number;
  compactHeader: boolean;
  showGstSplit: boolean;
};

/** Persisted org.billSettings JSON: per-outlet map + optional legacy flat fields. */
type BillSettingsStore = {
  byOutlet?: Record<string, Partial<BillSettings>>;
} & Partial<BillSettings>;

export const LOGO_SIZE_MIN = 28;
export const LOGO_SIZE_MAX = 160;
export const LOGO_SIZE_DEFAULT = 56;
export const LOGO_SIZE_OPTIONS = [
  { id: "small", label: "Small", px: 40 },
  { id: "medium", label: "Medium", px: 56 },
  { id: "large", label: "Large", px: 88 },
  { id: "xlarge", label: "Extra large", px: 140 },
] as const;

export function clampLogoSize(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return LOGO_SIZE_DEFAULT;
  return Math.min(LOGO_SIZE_MAX, Math.max(LOGO_SIZE_MIN, Math.round(n)));
}

export type BillPreviewLine = {
  name: string;
  qty: number;
  gstRate: number;
  amount: number;
};

/** POS catalog prices are before GST; tax is added on top. */
export function gstExclusive(amountBeforeTax: number, gstRate: number) {
  const rate = Number(gstRate) || 0;
  const taxable = Math.max(0, Number(amountBeforeTax) || 0);
  const tax = rate <= 0 ? 0 : (taxable * rate) / 100;
  const halfRate = rate / 2;
  const halfTax = tax / 2;
  return {
    taxable,
    tax,
    total: taxable + tax,
    cgstRate: halfRate,
    sgstRate: halfRate,
    cgst: halfTax,
    sgst: halfTax,
  };
}

export function gstInclusive(amount: number, gstRate: number) {
  const rate = Number(gstRate) || 0;
  const total = Math.max(0, Number(amount) || 0);
  const taxable = rate <= 0 ? total : total / (1 + rate / 100);
  const tax = total - taxable;
  const halfRate = rate / 2;
  const halfTax = tax / 2;
  return {
    taxable,
    tax,
    cgstRate: halfRate,
    sgstRate: halfRate,
    cgst: halfTax,
    sgst: halfTax,
  };
}

/** True when outlet GSTIN is present (from Outlets / franchises). */
export function outletChargesGst(settings: BillSettings) {
  return Boolean(String(settings.gstin ?? "").trim());
}

/** GST % for the outlet (from Outlets / franchises, after merge). */
export function effectiveOutletGstRate(settings: BillSettings) {
  const n = Number(settings.defaultGstRate);
  if (!Number.isFinite(n) || n < 0) return 5;
  return n;
}

/** True when outlet GST% > 0 and Outlets mark prices as tax-inclusive. */
export function outletPricesIncludeGst(settings: BillSettings) {
  return effectiveOutletGstRate(settings) > 0 && Boolean(settings.pricesIncludeGst);
}

/** Short label for service/POS price fields from outlet GST mode. */
export function outletGstPriceHint(franchises: Row[] | undefined, locationId: string | number): string {
  const { gstRate, pricesIncludeGst } = franchiseGst(franchises, locationId);
  if (gstRate <= 0) return "No GST";
  return pricesIncludeGst ? `Incl. GST ${gstRate}%` : `Excl. GST ${gstRate}%`;
}

/** Form/table label for catalog price under an outlet. */
export function outletServicePriceLabel(franchises: Row[] | undefined, locationId: string | number): string {
  const { gstRate, pricesIncludeGst } = franchiseGst(franchises, locationId);
  if (gstRate <= 0) return "Price";
  return pricesIncludeGst ? "Price (incl. GST)" : "Price (excl. GST)";
}

/** Franchise row for an outlet locationId. */
export function franchiseForOutlet(franchises: Row[] | undefined, locationId: string | number) {
  const want = String(locationId ?? "").trim();
  if (!want || want === "0" || want === "all") return undefined;
  return (franchises ?? []).find((f) => String(f["locationId"]) === want);
}

function franchisePricesIncludeGst(fr: Row | undefined, gstRate: number): boolean {
  if (gstRate <= 0 || !fr) return false;
  const raw = fr["pricesIncludeGst"];
  return raw === true || raw === 1 || raw === "1" || raw === "true";
}

/** GSTIN + GST % + include/exclude stored only on Outlets (franchises). */
export function franchiseGst(
  franchises: Row[] | undefined,
  locationId: string | number,
): { gstin: string; gstRate: number; pricesIncludeGst: boolean } {
  const fr = franchiseForOutlet(franchises, locationId);
  const gstin = String(fr?.["gstin"] ?? "")
    .trim()
    .toUpperCase();
  const raw = Number(fr?.["gstRate"]);
  const allowed = GST_RATES.map(Number);
  const gstRate = Number.isFinite(raw) && allowed.includes(raw) ? raw : 5;
  return { gstin, gstRate, pricesIncludeGst: franchisePricesIncludeGst(fr, gstRate) };
}

export function resolveBillSettingsOutletId(
  headerLocationId: EntityId | "all" | string | undefined,
  opts?: {
    customerLocationId?: string | number | null;
    prefillLocationId?: string | number | null;
    fallbackLocationId?: string | number | null;
  },
): string {
  if (headerLocationId && headerLocationId !== "all") return String(headerLocationId);
  const fromCustomer = String(opts?.customerLocationId ?? "").trim();
  if (fromCustomer && fromCustomer !== "0") return fromCustomer;
  const fromPrefill = String(opts?.prefillLocationId ?? "").trim();
  if (fromPrefill && fromPrefill !== "0") return fromPrefill;
  const fb = String(opts?.fallbackLocationId ?? "").trim();
  return fb && fb !== "0" ? fb : "0";
}

/** Overlay GSTIN + GST % + include/exclude from Outlets (franchises) — sole source of truth. */
export function mergeFranchiseGstin(
  settings: BillSettings,
  franchises: Row[] | undefined,
  locationId: string | number,
): BillSettings {
  const { gstin, gstRate, pricesIncludeGst } = franchiseGst(franchises, locationId);
  return { ...settings, gstin, defaultGstRate: gstRate, pricesIncludeGst };
}

export function money2(n: number) {
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STORAGE_KEY = "krios-bill-settings-v2";
const LEGACY_STORAGE_KEY = "krios-bill-settings";

export function defaultBillSettings(): BillSettings {
  return {
    legalName: "",
    tagline: "",
    gstin: "",
    pan: "",
    address: "",
    landmark: "",
    city: "",
    pincode: "",
    phone: "",
    email: "",
    invoicePrefix: "INV",
    defaultGstRate: 5,
    pricesIncludeGst: false,
    footer: "Thanks ! *** Have A Nice Day *** Visit again !",
    softwareBy: "",
    showLogo: true,
    logoSize: LOGO_SIZE_DEFAULT,
    compactHeader: true,
    showGstSplit: true,
  };
}

function storageKey(orgId: EntityId | string, locationId: EntityId | string | "all") {
  return `${orgId}:${locationId === "all" || !locationId ? "0" : locationId}`;
}

function readAllStored(): Record<string, BillSettings> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, BillSettings>;
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    /* ignore */
  }
  return {};
}

function writeStored(orgId: EntityId, locationId: EntityId | string | "all", settings: BillSettings) {
  if (typeof window === "undefined") return;
  try {
    const all = readAllStored();
    all[storageKey(orgId, locationId)] = settings;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

function billSettingsJson(raw: unknown): BillSettingsStore | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "object") return raw as BillSettingsStore;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as BillSettingsStore) : null;
  } catch {
    return null;
  }
}

export function normalizeInvoicePrefix(raw: string | undefined): string {
  const cleaned = String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  return cleaned || "INV";
}

export function invoiceDisplayId(id: string | number | undefined, prefix = "INV"): string {
  const raw = String(id ?? "").trim();
  const p = normalizeInvoicePrefix(prefix);
  if (!raw) return `${p}-`;
  if (raw.toUpperCase().startsWith(`${p}-`) || raw.toUpperCase().startsWith(p)) return raw;
  return `${p}-${raw}`;
}

/** Prefer explicit gstRate including 0; only fall back when missing/invalid. */
export function itemGstRate(item: Row | undefined | null, fallback = 5): number {
  if (!item) return fallback;
  const raw = item["gstRate"];
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function normalizeBillSettings(next: Partial<BillSettings> | null | undefined): BillSettings {
  const base = defaultBillSettings();
  const gst = Number(next?.defaultGstRate);
  const allowed = GST_RATES.map(Number);
  return {
    legalName: String(next?.legalName ?? "").trim(),
    tagline: String(next?.tagline ?? "").trim(),
    gstin: String(next?.gstin ?? "")
      .toUpperCase()
      .replace(/\s+/g, "")
      .slice(0, 15),
    pan: String(next?.pan ?? "")
      .toUpperCase()
      .replace(/\s+/g, "")
      .slice(0, 10),
    address: String(next?.address ?? "").trim(),
    landmark: String(next?.landmark ?? "").trim(),
    city: String(next?.city ?? "").trim(),
    pincode: String(next?.pincode ?? "").trim(),
    phone: String(next?.phone ?? "").trim(),
    email: String(next?.email ?? "").trim(),
    invoicePrefix: normalizeInvoicePrefix(next?.invoicePrefix),
    defaultGstRate: allowed.includes(gst) ? gst : base.defaultGstRate,
    pricesIncludeGst: Boolean(next?.pricesIncludeGst),
    footer: next?.footer == null ? base.footer : String(next.footer).trim(),
    softwareBy: String(next?.softwareBy ?? "").trim(),
    showLogo: next?.showLogo !== false,
    logoSize: clampLogoSize(next?.logoSize ?? base.logoSize),
    compactHeader: next?.compactHeader !== false,
    showGstSplit: next?.showGstSplit !== false,
  };
}

export function parseBillSettings(raw: unknown): BillSettings | null {
  const data = billSettingsJson(raw);
  if (!data) return null;
  if (data.byOutlet && typeof data.byOutlet === "object") {
    return null;
  }
  return normalizeBillSettings(data);
}

function parseStore(raw: unknown): BillSettingsStore | null {
  return billSettingsJson(raw);
}

export function readBillSettingsForOutlet(
  orgRow: Row | undefined | null,
  orgId: EntityId | string | undefined,
  locationId: EntityId | string | "all" | undefined,
): BillSettings {
  const oid = String(orgId ?? orgRow?.["orgId"] ?? "");
  const lid = locationId === "all" || !locationId ? "0" : String(locationId);
  const store = parseStore(orgRow?.["billSettings"]);
  const fromOutlet = store?.byOutlet?.[lid];
  const legacyFlat =
    store && !store.byOutlet
      ? normalizeBillSettings(store)
      : store?.byOutlet
        ? null
        : parseBillSettings(orgRow?.["billSettings"]);

  const localKey = storageKey(oid || "0", lid);
  const storedV2 = oid ? readAllStored()[localKey] : undefined;

  let legacyLocal: BillSettings | undefined;
  if (typeof window !== "undefined" && oid) {
    try {
      const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const all = JSON.parse(raw) as Record<string, BillSettings>;
        if (all?.[oid]) legacyLocal = normalizeBillSettings(all[oid]);
      }
    } catch {
      /* ignore */
    }
  }

  return normalizeBillSettings(storedV2 ?? fromOutlet ?? legacyFlat ?? legacyLocal ?? defaultBillSettings());
}

/** @deprecated Prefer readBillSettingsForOutlet — org-wide read uses location "0". */
export function readBillSettings(orgRow: Row | undefined | null, orgId?: EntityId): BillSettings {
  return readBillSettingsForOutlet(orgRow, orgId, "0");
}

export function serializeBillSettingsStore(
  previousRaw: unknown,
  locationId: EntityId | string | "all",
  settings: BillSettings,
): string {
  const lid = locationId === "all" || !locationId ? "0" : String(locationId);
  const prev = parseStore(previousRaw) ?? {};
  const byOutlet = { ...(prev.byOutlet ?? {}) };
  byOutlet[lid] = settings;
  const next: BillSettingsStore = { byOutlet };
  return JSON.stringify(next);
}

export function hydrateBillSettings(db: Db): Db {
  const stored = readAllStored();
  if (!Object.keys(stored).length) return db;
  const organizations = (db.organizations ?? []).map((row) => {
    const oid = String(row.orgId);
    const matching = Object.entries(stored).filter(([k]) => k.startsWith(`${oid}:`));
    if (!matching.length) return row;
    const byOutlet: Record<string, BillSettings> = {};
    for (const [key, value] of matching) {
      const lid = key.slice(oid.length + 1) || "0";
      byOutlet[lid] = normalizeBillSettings(value);
    }
    const prev = parseStore(row["billSettings"]);
    const merged = { byOutlet: { ...(prev?.byOutlet ?? {}), ...byOutlet } };
    return { ...row, billSettings: JSON.stringify(merged) };
  });
  return { ...db, organizations };
}

export function useBillSettings() {
  const { orgId, locationId, org } = useTenant();
  const { allRows, applyCache, update } = useData();
  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId)),
    [allRows, orgId],
  );
  const effectiveLocationId =
    locationId === "all" ? String(org.locations[0]?.locationId ?? "0") : String(locationId || "0");

  const settings = useMemo(
    () => readBillSettingsForOutlet(orgRow, orgId, effectiveLocationId),
    [orgRow, orgId, effectiveLocationId],
  );

  const save = useCallback(
    async (next: BillSettings, forLocationId?: EntityId | string | "all") => {
      const lid = forLocationId ?? effectiveLocationId;
      const cleaned = normalizeBillSettings(next);
      writeStored(orgId, lid, cleaned);
      const serialized = serializeBillSettingsStore(orgRow?.["billSettings"], lid, cleaned);
      applyCache((prev) => ({
        ...prev,
        organizations: (prev["organizations"] ?? []).map((row) =>
          String(row["orgId"]) === String(orgId) ? { ...row, billSettings: serialized } : row,
        ),
      }));
      if (!orgRow) return;
      await update("organizations", String(orgRow.id), {
        ...orgRow,
        billSettings: serialized,
      });
    },
    [applyCache, effectiveLocationId, orgId, orgRow, update],
  );

  return {
    settings,
    save,
    orgRow,
    locationId: effectiveLocationId,
    headerLocationId: locationId,
  };
}
