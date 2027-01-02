import type { EntityId } from "@/ids";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/auth";
import { locationService } from "@/services/location.service";
import { organizationService } from "@/services/organization.service";
import type { LocationRes } from "@/model/locations";
import type { OrganizationRes } from "@/model/organizations";
import { authTokenStore } from "@/utils/auth-token.util";
import { assignedOutletId, locksToAssignedOutlet } from "@/outlet-scope";
import { isPublicSalonBrowserPath } from "@/pages/Book/public-route";
import { setSalonTimeZone } from "@/pages/Book/salon-time";
import { loadPublicSalonBootstrapDb } from "@/hooks/usePublicSalonBootstrap";
import {
  clearTenantSession,
  persistTenantOrg,
  readStoredOrgId,
  readTenantStored,
  TENANT_LOC_KEY,
  TENANT_ORG_NAME_KEY,
  writeTenantStored,
} from "@/tenant-session";

export { clearTenantSession, persistTenantOrg } from "@/tenant-session";

export type OrgLocation = {
  locationId: number;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  timezone: string;
  status: string;
  lat: number;
  lng: number;
  placeId?: string;
  googlePlaceId?: string;
  googleReviewLink?: string;
};

export type Tenant = {
  orgId: number;
  name: string;
  slug: string;
  domain: string;
  website: string;
  businessType: string;
  brandColor: string;
  logo: string;
  theme: string;
  customerSharing: string;
  locations: OrgLocation[];
};

export const EMPTY_TENANT: Tenant = {
  orgId: 0,
  name: "",
  slug: "",
  domain: "",
  website: "",
  businessType: "",
  brandColor: "#6b3a7d",
  logo: "",
  theme: "krios-plum",
  customerSharing: "shared",
  locations: [],
};

export const slugify = (v: string) =>
  v
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Public URL segment: stored slug, or a slug from the salon name. */
export function publicSlug(org: { slug?: string; name?: string }) {
  return slugify(org.slug || "") || slugify(org.name || "");
}

export function matchTenantBySlug(tenants: Tenant[], slug: string) {
  const want = slugify(slug);
  if (!want) return undefined;
  return tenants.find((t) => publicSlug(t) === want);
}

function orgKey(o: { orgId?: number; id?: number }) {
  const oid = Number(o.orgId);
  if (oid > 0) return oid;
  return Number(o.id) || 0;
}

function locFromApi(l: LocationRes): OrgLocation {
  return {
    locationId: l.locationId || l.id,
    name: l.name,
    code: l.code,
    city: l.city,
    address: l.address,
    phone: l.phone,
    email: l.email,
    timezone: l.timezone,
    status: l.status,
    lat: Number(l.lat),
    lng: Number(l.lng),
    placeId: l.placeId,
    googlePlaceId: l.googlePlaceId || l.placeId,
    googleReviewLink: l.googleReviewLink,
  };
}

function tenantsFromApi(orgs: OrganizationRes[], locations: LocationRes[]): Tenant[] {
  const list = Array.isArray(orgs) ? orgs : [];
  const locs = Array.isArray(locations) ? locations : [];
  return list.map((o) => {
    const oid = orgKey(o);
    return {
      orgId: oid,
      name: o.name,
      slug: publicSlug(o),
      domain: o.domain,
      website: o.website,
      businessType: o.businessType,
      brandColor: o.brandColor,
      logo: o.logo ?? "",
      theme: o.theme || "krios-plum",
      customerSharing: o.customerSharing || "shared",
      locations: locs.filter((l) => Number(l.orgId) === oid).map(locFromApi),
    };
  });
}

type Ctx = {
  tenants: Tenant[];
  org: Tenant;
  location: OrgLocation | null;
  orgId: number;
  locationId: EntityId | number;
  setOrgId: (id: number, name?: string) => void;
  setLocationId: (id: string | number) => void;
  upsertTenant: (tenant: Tenant) => void;
  reloadTenants: () => Promise<void>;
  scopeLabel: string;
  loading: boolean;
  error: string | null;
  ensureTenantBySlug: (slug: string) => Promise<Tenant | null>;
};

const TenantContext = createContext<Ctx | null>(null);

export function TenantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [apiTenants, setApiTenants] = useState<Tenant[]>([]);
  const [registered, setRegistered] = useState<Tenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orgId, setOrg] = useState<number>(() => readStoredOrgId());
  const [locationId, setLocation] = useState<string>(() => readTenantStored(TENANT_LOC_KEY) || "all");
  const [stickyName, setStickyName] = useState<string>(() => readTenantStored(TENANT_ORG_NAME_KEY));

  const pinnedOrgId = user && user.role !== "SUPER_ADMIN" && user.orgId ? Number(user.orgId) : null;
  const pinnedLocationId = locksToAssignedOutlet(user) ? assignedOutletId(user) : null;

  const reloadTenants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (typeof window !== "undefined" && isPublicSalonBrowserPath(window.location.pathname)) {
        setLoading(false);
        return;
      }
      const token = Boolean(authTokenStore.getAccessToken());
      if (!token) {
        setApiTenants([]);
        setLoading(false);
        return;
      }
      const uid = Number(user?.orgId);
      const scoped = user?.role !== "SUPER_ADMIN" && uid > 0;
      const req = scoped ? { orgId: uid } : {};
      const loadOrgs = organizationService.select.bind(organizationService);
      const loadLocs = locationService.select.bind(locationService);

      let [orgs, locations] = await Promise.all([loadOrgs(req), loadLocs(req)]);
      if (!Array.isArray(orgs)) orgs = [];
      if (!Array.isArray(locations)) locations = [];

      if (token && orgs.length === 0 && scoped) {
        orgs = await organizationService.select({});
        if (!Array.isArray(orgs)) orgs = [];
        locations = await locationService.select({});
        if (!Array.isArray(locations)) locations = [];
      }

      if (scoped && orgs.length > 0) {
        const mine = orgs.filter((o) => orgKey(o) === uid || Number(o.id) === uid);
        if (mine.length) {
          orgs = mine;
          locations = locations.filter(
            (l) => Number(l.orgId) === uid || mine.some((o) => Number(l.orgId) === orgKey(o) || Number(l.orgId) === Number(o.id)),
          );
        }
      }

      const next = tenantsFromApi(orgs, locations);
      setApiTenants(next);
      if (next.length > 0) {
        const pick = pinnedOrgId
          ? next.find((t) => t.orgId === pinnedOrgId) ?? next[0]
          : next.find((t) => t.orgId === readStoredOrgId()) ?? next[0];
        if (pick) {
          setOrg(pick.orgId);
          setStickyName(pick.name);
          persistTenantOrg(pick.orgId, pick.name);
        }
        setError(null);
      } else if (token && user && user.role !== "SUPER_ADMIN") {
        // Logged in but organisation list empty / inaccessible — clear sticky org so shell can sign out.
        setError("Could not load organisation");
        setStickyName("");
        setOrg(0);
        clearTenantSession();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load organizations");
      if (user && user.role !== "SUPER_ADMIN") {
        setStickyName("");
        setOrg(0);
        clearTenantSession();
      }
    } finally {
      setLoading(false);
    }
  }, [user?.orgId, user?.role, pinnedOrgId, user]);

  useEffect(() => {
    void reloadTenants();
  }, [reloadTenants]);

  const tenants = useMemo(() => {
    const seen = new Set(apiTenants.map((t) => t.orgId));
    return [...apiTenants, ...registered.filter((t) => !seen.has(t.orgId))];
  }, [apiTenants, registered]);

  useEffect(() => {
    if (pinnedOrgId) {
      setOrg(pinnedOrgId);
      persistTenantOrg(pinnedOrgId, stickyName || undefined);
      return;
    }
    if (!orgId && tenants.length > 0) {
      const first = tenants[0]!;
      setOrg(first.orgId);
      persistTenantOrg(first.orgId, first.name);
    }
  }, [pinnedOrgId, orgId, tenants, stickyName]);

  useEffect(() => {
    if (!pinnedLocationId) return;
    const next = String(pinnedLocationId);
    setLocation(next);
    writeTenantStored(TENANT_LOC_KEY, next);
  }, [pinnedLocationId]);

  const org = useMemo(() => {
    const want = pinnedOrgId || orgId || readStoredOrgId();
    const hit =
      tenants.find((t) => t.orgId === want) ??
      tenants.find((t) => t.orgId === Number(user?.orgId)) ??
      tenants[0];
    if (hit) return hit;
    // Keep known orgId after login even before the org list finishes loading.
    if (want > 0) {
      return { ...EMPTY_TENANT, orgId: want, name: stickyName };
    }
    return EMPTY_TENANT;
  }, [tenants, orgId, pinnedOrgId, user?.orgId, stickyName]);

  const setOrgId = useCallback(
    (id: number, name?: string) => {
      const next = pinnedOrgId || id;
      if (!next) return;
      setOrg(next);
      const nextLoc = pinnedLocationId ? String(pinnedLocationId) : "all";
      setLocation(nextLoc);
      writeTenantStored(TENANT_LOC_KEY, nextLoc);
      const resolved = String(name ?? "").trim() || tenants.find((t) => t.orgId === next)?.name || stickyName;
      if (resolved) setStickyName(resolved);
      persistTenantOrg(next, resolved);
    },
    [pinnedOrgId, pinnedLocationId, tenants, stickyName],
  );

  const setLocationId = useCallback(
    (id: string | number) => {
      if (pinnedLocationId) return;
      const v = String(id);
      setLocation(v);
      writeTenantStored(TENANT_LOC_KEY, v);
    },
    [pinnedLocationId],
  );

  const upsertTenant = useCallback((tenant: Tenant) => {
    setRegistered((prev) => [...prev.filter((t) => t.orgId !== tenant.orgId), tenant]);
    setApiTenants((prev) => {
      const seen = new Set(prev.map((t) => t.orgId));
      if (seen.has(tenant.orgId)) {
        return prev.map((t) => (t.orgId === tenant.orgId ? tenant : t));
      }
      return [...prev, tenant];
    });
    setOrg(tenant.orgId);
    const nextLoc = pinnedLocationId ? String(pinnedLocationId) : "all";
    setLocation(nextLoc);
    writeTenantStored(TENANT_LOC_KEY, nextLoc);
    persistTenantOrg(tenant.orgId, tenant.name);
    if (tenant.name) setStickyName(tenant.name);
  }, [pinnedLocationId]);

  const ensureTenantBySlug = useCallback(
    async (slug: string): Promise<Tenant | null> => {
      const want = slugify(slug);
      if (!want) return null;
      const existing = matchTenantBySlug(tenants, slug);
      if (existing) return existing;
      try {
        const db = await loadPublicSalonBootstrapDb(slug, 0);
        const orgRow = (db["organizations"] ?? [])[0];
        if (!orgRow) return null;
        const hit = {
          orgId: Number(orgRow["orgId"] ?? orgRow.id) || 0,
          id: Number(orgRow["orgId"] ?? orgRow.id) || 0,
          name: String(orgRow["name"] ?? ""),
          slug: String(orgRow["slug"] ?? slug),
          domain: "",
          website: "",
          businessType: "",
          brandColor: String(orgRow["brandColor"] ?? ""),
          logo: String(orgRow["logo"] ?? ""),
        } as OrganizationRes;
        const locations = (db["locations"] ?? []).map((l) => ({
          ...l,
          id: Number(l.id) || 0,
          orgId: Number(l["orgId"]) || 0,
          locationId: Number(l["locationId"] ?? l.id) || 0,
          name: String(l["name"] ?? ""),
          code: String(l["code"] ?? ""),
          city: String(l["city"] ?? ""),
          address: String(l["address"] ?? ""),
          phone: String(l["phone"] ?? ""),
          email: String(l["email"] ?? ""),
          timezone: String(l["timezone"] ?? ""),
          status: String(l["status"] ?? "Active"),
          lat: Number(l["lat"]) || 0,
          lng: Number(l["lng"]) || 0,
          placeId: String(l["placeId"] ?? ""),
          googlePlaceId: String(l["googlePlaceId"] ?? l["placeId"] ?? ""),
          googleReviewLink: String(l["googleReviewLink"] ?? ""),
        })) as LocationRes[];
        const tenant = tenantsFromApi([hit], locations)[0];
        if (!tenant) return null;
        upsertTenant(tenant);
        return tenant;
      } catch {
        return null;
      }
    },
    [tenants, upsertTenant],
  );

  const location = useMemo(
    () => org.locations.find((l) => String(l.locationId) === String(locationId)) ?? null,
    [org, locationId],
  );

  useEffect(() => {
    const zone = String(location?.timezone || org.locations[0]?.timezone || "").trim();
    setSalonTimeZone(zone);
  }, [location, org.locations]);

  const value = useMemo<Ctx>(
    () => ({
      tenants,
      org,
      location,
      orgId: org.orgId,
      locationId,
      setOrgId,
      setLocationId,
      upsertTenant,
      reloadTenants,
      ensureTenantBySlug,
      scopeLabel: location ? location.name : "All outlets",
      loading,
      error,
    }),
    [tenants, org, location, locationId, setOrgId, setLocationId, upsertTenant, reloadTenants, ensureTenantBySlug, loading, error],
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenant() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error("useTenant must be used inside TenantProvider");
  return ctx;
}
