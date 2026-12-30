import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useData } from "@/store";
import { collectionKeysForPath } from "@/route-collections";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { LogOut, Menu, ChevronRight } from "lucide-react";
import { AdminNav } from "@/components/admin/AdminNav";
import { cn } from "@/utils/utils";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/pages/Roles/permissions";
import { firstAllowedPath } from "@/pages/Roles/permission-model";
import { useTenant } from "@/tenant";
import { salonLogoUrl } from "@/brand";
import { adminBreadcrumbLabel } from "@/pages/Dashboard/breadcrumb";
import { OrgLocationSwitcher } from "@/components/OrgLocationSwitcher";
import { ViewToggle } from "@/list-view";
import { useT } from "@/i18n/LanguageContext";
import { applySalonTheme } from "@/pages/Settings/salon-theme";
import { AppVersionLabel } from "@/components/AppVersionLabel";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const { user, signOut } = useAuth();
  const { org, tenants, error: tenantError, scopeLabel, loading: tenantLoading } = useTenant();
  const { allowedNav, canViewHere } = usePermissions();
  const navigate = useNavigate();
  const t = useT();
  const { reloadCollections, allRows } = useData();
  const orgReady = Number(org.orgId) > 0;
  const orgRow = (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(org.orgId));

  useEffect(() => {
    applySalonTheme(orgRow?.["theme"] || "krios-plum");
  }, [orgRow]);

  useEffect(() => {
    if (!user) {
      navigate({ to: "/login" });
      return;
    }
    if (tenantLoading || user.role === "SUPER_ADMIN") return;
    // Sticky orgId alone is not enough — org must load from the API, or sign out.
    const orgMissing = tenants.length === 0 || Boolean(tenantError) || !orgReady;
    if (!orgMissing) return;
    signOut();
    navigate({ to: "/login" });
  }, [tenantLoading, user, orgReady, tenants.length, tenantError, signOut, navigate]);

  useEffect(() => {
    if (tenantLoading || !orgReady || !canViewHere) return;
    const keys = collectionKeysForPath(pathname);
    if (keys.length > 0) void reloadCollections(keys);
  }, [pathname, reloadCollections, tenantLoading, orgReady, canViewHere]);

  const allowed = user?.role === "SUPER_ADMIN" ? "all" : allowedNav;
  const breadcrumb = adminBreadcrumbLabel(pathname);

  useEffect(() => {
    if (!user || user.role === "SUPER_ADMIN" || canViewHere) return;
    const home = firstAllowedPath(allowedNav);
    if (home && home !== pathname) navigate({ to: home as "/dashboard" });
  }, [user, canViewHere, allowedNav, pathname, navigate]);

  useLayoutEffect(() => {
    const titles: Record<string, string> = {
      "/dashboard": "Dashboard — Krios",
      "/platform": "Platform console — Krios",
      "/reports": "Reports — Krios",
      "/coupons": "Coupons — Krios",
      "/prize-wheel": "Guest prizes — Krios",
      "/pos": "POS — Krios",
      "/settings": "Settings — Krios",
      "/appointments": "Appointments — Krios",
      "/customers": "Customers — Krios",
      "/offers": "QR Offers — Krios",
      "/growth": "Growth — Krios",
      "/memberships": "Memberships — Krios",
      "/subscription": "Subscription — Krios",
    };
    const base = pathname.split("?")[0] ?? "";
    const hit = Object.entries(titles).find(([path]) => base === path || base.startsWith(`${path}/`));
    document.title = hit?.[1] ?? `${breadcrumb} — Krios`;
  }, [pathname, breadcrumb]);

  return (
    <div className={cn("min-h-dvh bg-background", open && "max-lg:overflow-hidden")}>
      <aside
        className={cn(
          "scrollbar-none fixed inset-y-0 left-0 z-40 flex w-[min(16.5rem,100%)] flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img
            src={salonLogoUrl(org.logo)}
            alt={user?.role === "SUPER_ADMIN" && !orgReady ? "Platform" : org.name}
            width={36}
            height={36}
            className="size-9 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <p className="font-display truncate text-[15px] leading-tight font-semibold text-sidebar-foreground">
              {user?.role === "SUPER_ADMIN" && !orgReady ? "Platform" : org.name || "Workspace"}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {user?.role === "SUPER_ADMIN" && !orgReady
                ? "Super Admin · Krios"
                : `${org.domain || scopeLabel} · Krios`}
            </p>
          </div>
        </div>

        <AdminNav allowed={allowed} onNavigate={() => setOpen(false)} />

        <div className="border-t border-sidebar-border px-4 py-4">
          {user ? (
            <div className="space-y-2">
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              <AppVersionLabel />
              <Button
                variant="outline"
                size="sm"
                className="w-full rounded-xl"
                onClick={() => {
                  signOut();
                  navigate({ to: "/" });
                }}
              >
                <LogOut /> {t("Sign out")}
              </Button>
            </div>
          ) : (
            <Button asChild size="sm" className="w-full rounded-xl">
              <Link to="/login">{t("Log in")}</Link>
            </Button>
          )}
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="lg:pl-[16.5rem]">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-1.5 border-b border-border bg-background/90 px-2 py-1.5 backdrop-blur sm:gap-3 sm:px-6 sm:py-2.5">
          <Button
            variant="outline"
            size="icon"
            className="shrink-0 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label={t("Open navigation")}
          >
            <Menu className="size-4" />
          </Button>
          <p className="min-w-0 flex-1 truncate text-sm font-medium sm:hidden">{breadcrumb ? t(breadcrumb) : scopeLabel}</p>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm text-muted-foreground sm:flex">
            <span className="truncate">{org.name}</span>
            <ChevronRight className="size-3.5 shrink-0" />
            <span className="truncate">{scopeLabel}</span>
            {breadcrumb ? (
              <>
                <ChevronRight className="size-3.5 shrink-0" />
                <span className="truncate font-medium text-foreground">{t(breadcrumb)}</span>
              </>
            ) : null}
          </nav>
          <div className="flex w-full min-w-0 items-center justify-end gap-1 sm:ml-auto sm:w-auto sm:gap-2">
            <OrgLocationSwitcher dense />
            <ViewToggle className="shrink-0 max-lg:[&_button]:h-8 max-lg:[&_button]:px-2" />
            <span className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground md:flex">
              {(user?.name ?? "Admin").slice(0, 2).toUpperCase()}
            </span>
          </div>
        </header>
        <main
          className={cn(
            pathname === "/settings"
              ? "px-0 py-0"
              : pathname === "/pos"
                ? "max-w-none px-2 py-2 sm:px-3 sm:py-2"
                : "mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8",
          )}
        >
          {canViewHere ? (
            children
          ) : (
            <div data-testid="access-denied" className="rounded-xl border border-border bg-card p-8 text-sm">
              <p className="font-medium">You do not have access to this screen.</p>
              <Button asChild className="mt-4" variant="outline">
                <a href={firstAllowedPath(allowedNav)}>{t("Go to your home screen")}</a>
              </Button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
