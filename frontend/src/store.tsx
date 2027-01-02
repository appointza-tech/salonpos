import type { EntityId } from "@/ids";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hydrateBookingRules } from "@/pages/Book/booking-rules";
import { hydrateBillSettings } from "@/pages/Settings/bill-settings";
import { hydratePublicBookingSettings } from "@/pages/Book/public-booking-settings";
import { hydrateReferralRules } from "@/pages/Loyalty/referral-settings";
import { hydrateServiceDisplaySettings } from "@/pages/Services/service-display-settings";
import { useTenant } from "@/tenant";
import { useAuth } from "@/auth";
import {
  relatedCustomersForStylist,
  resolveStaffForUser,
  rowVisibleToStylist,
  stampStylistRow,
  stylistMayMutate,
} from "@/pages/Staff/staff-scope";
import { API_COLLECTION_KEYS, ENTITY_SERVICE_MAP } from "@/entity-service-map";
import { isPublicSalonBrowserPath } from "@/pages/Book/public-route";
import { enrichInvoiceRows, invoiceInLocationScope } from "@/pages/Invoices/invoice-rows";
import { rowToEntity, toRow } from "@/entity-row";
import type { KriosSelectReq } from "@/services/krios-base.service";
import { forceWorkspaceSignOut } from "@/session";
import { authTokenStore } from "@/utils/auth-token.util";
import { toast } from "sonner";

import { salonToday } from "@/pages/Book/salon-time";
function isAuthLoadFailure(message: string) {
  const m = message.toLowerCase();
  return (
    m.includes("401") ||
    m.includes("unauthorized") ||
    m.includes("not authenticated") ||
    m.includes("no refresh token") ||
    m.includes("token refresh")
  );
}

export type Row = { id: string | number } & Record<string, string | number>;
export type Db = Record<string, Row[]>;

/** Collections that belong to the org, not a single outlet. */
const ORG_WIDE = new Set([
  "organizations",
  "locations",
  /** Outlet network is org-level; header location filter should not empty this list. */
  "franchises",
  /** Login accounts are managed org-wide on Users & Roles. */
  "users",
  "membershipPlans",
  "loyalty",
  "loyaltyTransactions",
  "inventory",
  "stockMovements",
  "serviceProducts",
  "roles",
  "assets",
]);

/** Local-only collections (no backend table yet). */
const LOCAL_ONLY = new Set(["whatsappMessages", "whatsappTemplates", "customerRewards", "auditLog"]);

function emptyDb(): Db {
  return {};
}

type Ctx = {
  db: Db;
  allRows: Db;
  orgId: EntityId | number;
  locationId: EntityId | number;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Fetch these collections again from the API and replace the cache. */
  reloadCollections: (keys: string[]) => Promise<boolean>;
  /** Merge API/cache rows without calling Save again (e.g. after CompleteSale). */
  applyCache: (updater: (prev: Db) => Db) => void;
  create: (collection: string, row: Row, orgOverride?: string | number) => Promise<Row | void>;
  update: (collection: string, id: string | number, row: Row) => Promise<void>;
  remove: (collection: string, id: string | number) => Promise<void>;
  replaceGoogleReviews: (locationId: EntityId | number, reviews: Row[], meta: Record<string, string | number>) => void;
  reset: () => void;
};

const DataContext = createContext<Ctx | null>(null);

async function loadCollectionFromApi(collection: string, orgId: number, bustCache = false): Promise<Row[]> {
  const cacheKey = `${orgId}:${collection}`;
  if (!bustCache) {
    const hit = collectionCache.get(cacheKey);
    if (hit && Date.now() - hit.at < COLLECTION_CACHE_TTL_MS) return hit.rows;
  }
  const service = ENTITY_SERVICE_MAP[collection];
  if (!service) return [];
  const req: KriosSelectReq = { orgId };
  const items = authTokenStore.getAccessToken()
    ? await service.select(req)
    : await service.selectPublic(req);
  const list = Array.isArray(items) ? items : [];
  const rows = list.map((item) => toRow(item as Record<string, unknown>));
  collectionCache.set(cacheKey, { at: Date.now(), rows });
  return rows;
}

/** Loaded on login so the shell and POS can render; other collections load on demand. */
const CORE_LOAD_KEYS = ["organizations", "locations", "services", "staff", "roles", "franchises"] as const;

const COLLECTION_CACHE_TTL_MS = 3 * 60 * 1000;
const collectionCache = new Map<string, { at: number; rows: Row[] }>();

async function loadCollectionsFromApi(
  orgId: number,
  keys: readonly string[],
  onKeyError?: (key: string, message: string) => void,
): Promise<Db> {
  const db: Db = {};
  await Promise.all(
    keys.map(async (key) => {
      try {
        db[key] = await loadCollectionFromApi(key, orgId);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Request failed";
        onKeyError?.(key, msg);
      }
    }),
  );
  return db;
}

async function loadAllFromApi(orgId: number): Promise<Db> {
  const db: Db = {};
  await Promise.all(
    API_COLLECTION_KEYS.map(async (key) => {
      try {
        db[key] = await loadCollectionFromApi(key, orgId);
      } catch {
        db[key] = [];
      }
    }),
  );
  return hydrateBillSettings(
    hydrateServiceDisplaySettings(hydrateBookingRules(hydratePublicBookingSettings(hydrateReferralRules(db)))),
  );
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { orgId, locationId, org, loading: tenantLoading } = useTenant();
  const { user } = useAuth();
  const [db, setDb] = useState<Db>(emptyDb);
  const dbRef = useRef(db);
  dbRef.current = db;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const oid = Number(orgId);
    if (!authTokenStore.getAccessToken()) {
      setDb(emptyDb());
      setLoading(false);
      setError(null);
      return;
    }
    if (!oid) {
      if (tenantLoading) return;
      setLoading(false);
      setError(null);
      return;
    }
    if (typeof window !== "undefined" && isPublicSalonBrowserPath(window.location.pathname)) {
      setDb(emptyDb());
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      for (const key of [...collectionCache.keys()]) {
        if (key.startsWith(`${oid}:`)) collectionCache.delete(key);
      }
      const remote = await loadCollectionsFromApi(oid, CORE_LOAD_KEYS);
      setDb(() => {
        const prev = dbRef.current;
        const next: Db = { ...prev, ...remote };
        for (const key of LOCAL_ONLY) {
          if (prev[key]?.length) next[key] = prev[key];
        }
        const hydrated = hydrateBillSettings(
          hydrateServiceDisplaySettings(hydrateBookingRules(hydratePublicBookingSettings(hydrateReferralRules(next)))),
        );
        dbRef.current = hydrated;
        return hydrated;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load data from API";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId, tenantLoading, org.orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const persist = useCallback((updater: (prev: Db) => Db) => {
    const next = updater(dbRef.current);
    dbRef.current = next;
    setDb(next);
  }, []);

  const reloadGen = useRef(0);

  /** Backfill outlet/locationId once tenant locations arrive (cold load often enriches too early). */
  useEffect(() => {
    if (!org.locations.length) return;
    persist((prev) => {
      const rows = prev["invoices"];
      if (!rows?.length) return prev;
      const nextRows = enrichInvoiceRows(rows, org);
      const changed = nextRows.some((row, i) => {
        const cur = rows[i];
        return (
          String(row["locationId"] ?? "") !== String(cur?.["locationId"] ?? "") ||
          String(row["outlet"] ?? "") !== String(cur?.["outlet"] ?? "") ||
          String(row["orgId"] ?? "") !== String(cur?.["orgId"] ?? "")
        );
      });
      if (!changed) return prev;
      return { ...prev, invoices: nextRows };
    });
  }, [org, persist]);

  const reloadCollections = useCallback(
    async (keys: string[]) => {
      if (typeof window !== "undefined" && isPublicSalonBrowserPath(window.location.pathname)) return false;
      const oid = Number(orgId);
      if (!authTokenStore.getAccessToken()) return false;
      if (!oid) {
        if (!tenantLoading) return false;
        return false;
      }
      const wanted = [...new Set(keys.filter((k) => Boolean(ENTITY_SERVICE_MAP[k]) && !LOCAL_ONLY.has(k)))];
      if (wanted.length === 0) return true;
      const gen = ++reloadGen.current;
      for (const key of wanted) collectionCache.delete(`${oid}:${key}`);
      const failures: string[] = [];
      let authFailed = false;
      const loaded = await loadCollectionsFromApi(oid, wanted, (key, message) => {
        failures.push(key);
        if (isAuthLoadFailure(message)) authFailed = true;
        toast.error(`Could not load ${key}`, {
          description: message,
          action: authFailed
            ? undefined
            : {
                label: "Retry",
                onClick: () => void reloadCollections([key]),
              },
        });
      });
      if (gen !== reloadGen.current) return false;
      // Only a genuine auth failure (401 / expired session) signs the user out.
      // A 500 or network error on one screen (e.g. Invoices, Outlets) shows the load error and keeps the session.
      if (authFailed) {
        forceWorkspaceSignOut();
        return false;
      }
      const pairs = Object.entries(loaded) as [string, Row[]][];
      persist((prev) => {
        const next: Db = { ...prev };
        for (const [key, rawRows] of pairs) {
          if (!rawRows?.length && failures.includes(key) && (prev[key]?.length ?? 0) > 0) continue;
          let rows = rawRows ?? [];
          if (key === "invoices" && rows.length > 0) {
            rows = enrichInvoiceRows(rows, org);
          }
          next[key] = rows;
        }
        return hydrateServiceDisplaySettings(
          hydrateBookingRules(hydratePublicBookingSettings(hydrateReferralRules(next))),
        );
      });
      return true;
    },
    [orgId, tenantLoading, persist, org],
  );

  const scoped = useMemo<Db>(() => {
    const out: Db = {};
    const orgReady = Number(orgId) > 0;
    for (const [key, rows] of Object.entries(db)) {
      out[key] = rows.filter((r) => {
        if (!orgReady) return false;
        const rowOrg = Number(r["orgId"]) > 0 ? String(r["orgId"]) : String(orgId);
        if (rowOrg !== String(orgId)) return false;
        if (ORG_WIDE.has(key) || locationId === "all") return true;
        if (key === "invoices") return invoiceInLocationScope(r, locationId, org.locations);
        if (key === "customers") {
          const orgRow = (db["organizations"] ?? []).find((o) => String(o["orgId"]) === String(orgId));
          const sharing = String(orgRow?.["customerSharing"] ?? "shared").trim().toLowerCase();
          if (sharing !== "separate" && sharing !== "outlet" && sharing !== "per-outlet") return true;
        }
        return String(r["locationId"]) === String(locationId);
      });
    }
    if (user?.role !== "STYLIST") return out;
    const me = resolveStaffForUser((db["staff"] ?? []).filter((s) => String(s["orgId"]) === String(orgId)), user);
    if (!me) {
      const emptyPersonal = new Set([
        "appointments",
        "staff",
        "shifts",
        "attendance",
        "leaves",
        "payroll",
        "commissions",
        "customers",
        "invoices",
        "feedback",
        "memberships",
        "loyaltyTransactions",
        "membershipUsage",
      ]);
      const locked: Db = {};
      for (const [key, rows] of Object.entries(out)) {
        locked[key] = emptyPersonal.has(key) ? [] : rows;
      }
      return locked;
    }
    const related = relatedCustomersForStylist(out["appointments"] ?? [], out["customers"] ?? [], me);
    const filtered: Db = {};
    for (const [key, rows] of Object.entries(out)) {
      filtered[key] = rows.filter((r) => rowVisibleToStylist(key, r, me, related));
    }
    return filtered;
  }, [db, orgId, locationId, user, org.locations]);

  const value = useMemo<Ctx>(() => {
    const defaultLocation = locationId === "all" ? (org.locations[0]?.locationId ?? 0) : locationId;
    const actor = String(user?.email || user?.id || "system");
    const today = salonToday();
    const resolveLocationId = (row: Row) => {
      const raw = row["locationId"];
      if (raw !== undefined && raw !== null && raw !== "") return Number(raw) || 0;
      return Number(defaultLocation) || 0;
    };
    const stamp = (row: Row, orgOverride?: string | number): Row => {
      const preservedOrg =
        Number(row["orgId"]) > 0
          ? Number(row["orgId"])
          : Number(orgOverride ?? orgId) || 0;
      return {
        createdby: actor,
        createdon: today,
        ...row,
        orgId: Number(orgOverride ?? preservedOrg) || preservedOrg,
        locationId: resolveLocationId(row),
        updatedby: actor,
        updatedon: today,
      };
    };
    const me =
      user?.role === "STYLIST" ? resolveStaffForUser((db["staff"] ?? []).filter((s) => String(s["orgId"]) === String(orgId)), user) : null;
    const guard = (collection: string, row: Row) => {
      if (!me) return row;
      const next = stampStylistRow(collection, row, me);
      return stylistMayMutate(collection, next, me) ? next : null;
    };

    return {
      db: scoped,
      allRows: db,
      orgId,
      locationId,
      loading,
      error,
      reload,
      reloadCollections,
      applyCache: persist,
      create: async (collection, row, orgOverride) => {
        const allowed = guard(collection, stamp(row, orgOverride));
        if (!allowed) return;
        const service = ENTITY_SERVICE_MAP[collection];
        if (service) {
          try {
            const saved = await service.save(rowToEntity(allowed));
            const next = {
              ...allowed,
              ...toRow((saved ?? {}) as Record<string, unknown>),
              orgId: Number((saved as { orgId?: number } | undefined)?.orgId ?? allowed["orgId"]) || Number(allowed["orgId"]) || 0,
              locationId:
                Number((saved as { locationId?: number } | undefined)?.locationId ?? allowed["locationId"]) ||
                Number(allowed["locationId"]) ||
                0,
            };
            persist((prev) => ({
              ...prev,
              [collection]: [
                next,
                ...(prev[collection] ?? []).filter(
                  (r) => String(r.id) !== String(next.id) && String(r.id) !== String(allowed.id),
                ),
              ],
            }));
            return next;
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Create failed");
            throw e;
          }
        }
        persist((prev) => ({ ...prev, [collection]: [allowed, ...(prev[collection] ?? [])] }));
        return allowed;
      },
      update: async (collection, id, row, orgOverride?) => {
        const snapshot = dbRef.current;
        const current = (snapshot[collection] ?? []).find((r) => String(r.id) === String(id));
        if (!current) return;
        const merged = { ...current, ...row };
        const allowed = guard(collection, stamp(merged, orgOverride ?? merged["orgId"]));
        if (!allowed) return;
        const service = ENTITY_SERVICE_MAP[collection];
        if (service) {
          try {
            const saved = await service.save(rowToEntity({ ...allowed, id }));
            const next = {
              ...allowed,
              ...toRow((saved ?? {}) as Record<string, unknown>),
              orgId: Number((saved as { orgId?: number } | undefined)?.orgId ?? allowed["orgId"]) || Number(allowed["orgId"]) || 0,
              locationId:
                Number((saved as { locationId?: number } | undefined)?.locationId ?? allowed["locationId"]) ||
                Number(allowed["locationId"]) ||
                0,
            };
            persist((prev) => ({
              ...prev,
              [collection]: (prev[collection] ?? []).map((r) => (String(r.id) === String(id) ? next : r)),
            }));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Update failed");
            throw e;
          }
          return;
        }
        persist((prev) => ({
          ...prev,
          [collection]: (prev[collection] ?? []).map((r) =>
            String(r.id) === String(id) && String(r["orgId"]) === String(orgId) ? allowed : r,
          ),
        }));
      },
      remove: async (collection, id) => {
        const current = (db[collection] ?? []).find((r) => String(r.id) === String(id) && String(r["orgId"]) === String(orgId));
        if (me && current && !stylistMayMutate(collection, stampStylistRow(collection, current, me), me)) return;
        const service = ENTITY_SERVICE_MAP[collection];
        if (service) {
          try {
            await service.delete({ id: Number(id), orgId: Number(orgId) });
            persist((prev) => ({
              ...prev,
              [collection]: (prev[collection] ?? []).filter(
                (r) => !(String(r.id) === String(id) && String(r["orgId"]) === String(orgId)),
              ),
            }));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Delete failed");
            throw e;
          }
          return;
        }
        persist((prev) => ({
          ...prev,
          [collection]: (prev[collection] ?? []).filter(
            (r) => !(String(r.id) === String(id) && String(r["orgId"]) === String(orgId)),
          ),
        }));
      },
      replaceGoogleReviews: (targetLocationId, reviews, meta) =>
        persist((prev) => {
          const stamped = reviews.map((row) =>
            stamp({
              ...row,
              locationId: targetLocationId,
              source: String(row["source"] ?? "Google"),
            }),
          );
          return {
            ...prev,
            googleReviews: [
              ...(prev["googleReviews"] ?? []).filter(
                (r) => !(String(r["orgId"]) === String(orgId) && String(r["locationId"]) === String(targetLocationId)),
              ),
              ...stamped,
            ],
            locations: (prev["locations"] ?? []).map((loc) =>
              String(loc["orgId"]) === String(orgId) && String(loc["locationId"] ?? loc.id) === String(targetLocationId)
                ? stamp({ ...loc, ...meta, locationId: targetLocationId })
                : loc,
            ),
          };
        }),
      reset: () => void reload(),
    };
  }, [scoped, persist, orgId, locationId, org, user, db, loading, error, reload, reloadCollections]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useDataOptional() {
  return useContext(DataContext);
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside DataProvider");
  return ctx;
}

export function useCollection(collection: string, options?: { autoload?: boolean; refetchOnMount?: boolean }) {
  const { db, create, update, remove, loading, error, reloadCollections, orgId, locationId } = useData();
  const { loading: tenantLoading } = useTenant();
  const [collectionLoading, setCollectionLoading] = useState(false);
  const tokenReady = Boolean(authTokenStore.getAccessToken());
  const orgReady = Number(orgId) > 0;
  const scopeKey = `${orgId}:${locationId}`;

  useEffect(() => {
    if (!options?.refetchOnMount) return;
    if (tenantLoading || !orgReady || !tokenReady) return;
    let cancelled = false;
    setCollectionLoading(true);
    void reloadCollections([collection])
      .catch(() => {
        /* toast shown in reloadCollections */
      })
      .finally(() => {
        if (!cancelled) setCollectionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collection, options?.refetchOnMount, reloadCollections, orgReady, tokenReady, tenantLoading, scopeKey]);

  return {
    rows: db[collection] ?? [],
    loading: loading || collectionLoading,
    error,
    create: (row: Row) => create(collection, row),
    update: (id: string | number, row: Row) => update(collection, id, row),
    remove: (id: string | number) => remove(collection, id),
    reload: () => reloadCollections([collection]),
  };
}
