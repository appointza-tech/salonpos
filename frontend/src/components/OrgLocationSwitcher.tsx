import { Building2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { useTenant } from "@/tenant";
import { locksToAssignedOutlet } from "@/outlet-scope";

export function OrgLocationSwitcher({ compact = false, dense = false }: { compact?: boolean; dense?: boolean }) {
  const { user } = useAuth();
  const { tenants, org, location, locationId, setOrgId, setLocationId, scopeLabel } = useTenant();
  const lockOrg = Boolean(user && user.role !== "SUPER_ADMIN" && String(user.orgId));
  const lockLocation = locksToAssignedOutlet(user);

  return (
    <div className={compact ? "flex flex-col gap-2" : "flex min-w-0 flex-1 flex-wrap items-center gap-2"}>
      {lockOrg ? (
        <div className="relative min-w-0 flex-1 sm:min-w-[11rem] sm:flex-none">
          <Building2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            readOnly
            value={org.name}
            aria-label="Organisation (assigned)"
            className={dense ? "h-8 bg-muted pl-9 text-xs" : "h-9 bg-muted pl-9"}
            title="Organisation is assigned by admin"
          />
        </div>
      ) : (
        <Select
          value={String(org.orgId)}
          onValueChange={(v) => {
            setOrgId(Number(v));
            const next = tenants.find((t) => String(t.orgId) === v);
            toast.success(`Switched to ${next?.name ?? "organisation"}`, { description: "Showing all locations" });
          }}
        >
          <SelectTrigger
            className={
              dense
                ? "h-8 w-full min-w-0 max-w-[9.5rem] bg-card text-xs sm:max-w-none sm:min-w-[10rem]"
                : "h-9 w-full min-w-0 max-w-full bg-card sm:w-auto sm:min-w-[11rem]"
            }
            aria-label="Select organisation"
          >
            <Building2 className="size-4 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {tenants.map((t) => (
              <SelectItem key={t.orgId} value={String(t.orgId)}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {lockLocation ? (
        <div className="relative min-w-0 flex-1 sm:min-w-[11rem] sm:flex-none">
          <MapPin className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            readOnly
            value={location?.name ?? scopeLabel}
            aria-label="Location (assigned)"
            className={dense ? "h-8 bg-muted pl-9 text-xs" : "h-9 bg-muted pl-9"}
            title="Location is assigned by admin"
          />
        </div>
      ) : (
        <Select
          value={String(locationId)}
          onValueChange={(v) => {
            setLocationId(v === "all" ? v : Number(v));
            const loc = org.locations.find((l) => String(l.locationId) === v);
            toast.success(v === "all" ? "Showing all locations" : `Location: ${loc?.name}`, {
              description: v === "all" ? org.name : `${loc?.code} · ${loc?.city}`,
            });
          }}
        >
          <SelectTrigger
            className={
              dense
                ? "h-8 w-full min-w-0 max-w-[9.5rem] bg-card text-xs sm:max-w-none sm:min-w-[10rem]"
                : "h-9 w-full min-w-0 max-w-full bg-card sm:w-auto sm:min-w-[11rem]"
            }
            aria-label="Select location"
          >
            <MapPin className="size-4 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All locations</SelectItem>
            {org.locations.map((l) => (
              <SelectItem key={l.locationId} value={String(l.locationId)}>
                {l.name} · {l.code}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
