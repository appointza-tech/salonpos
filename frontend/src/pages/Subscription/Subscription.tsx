import { useMemo, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/store";
import { useTenant } from "@/tenant";
import type { OrganizationRes } from "@/model/organizations";
import { organizationService } from "@/services/organization.service";
import {
  normalizeSubscriptionPlan,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanName,
} from "@/pages/Subscription/plans";

const PLANS = SUBSCRIPTION_PLANS;

const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function Page() {
  const { user } = useAuth();
  const { org } = useTenant();
  const { allRows, reloadCollections } = useData();
  const [cycle, setCycle] = useState<"monthly" | "yearly">("monthly");
  const [saving, setSaving] = useState(false);
  const canEditPlan = user?.role === "SUPER_ADMIN";

  const orgRow = useMemo(() => {
    return (allRows["organizations"] ?? []).find(
      (o) => String(o["orgId"] ?? o.id) === String(org.orgId),
    );
  }, [allRows, org.orgId]);

  const current = normalizeSubscriptionPlan(orgRow?.["plan"] ?? "Growth");

  async function setPlan(plan: SubscriptionPlanName) {
    if (!canEditPlan || plan === current || !orgRow) return;
    setSaving(true);
    try {
      const payload = {
        ...(orgRow as unknown as OrganizationRes),
        id: Number(orgRow.id),
        orgId: Number(orgRow["orgId"] ?? org.orgId),
        plan,
      };
      await organizationService.save(payload);
      await reloadCollections(["organizations"]);
      toast.success(`Plan updated for ${org.name}`, { description: plan });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update plan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Subscription plans</h1>
          <p className="text-sm text-muted-foreground">
            {org.name} is currently on the <span className="font-medium text-foreground">{current}</span> plan.
            {canEditPlan ? " You can change it below." : ""}
          </p>
        </div>
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {(["monthly", "yearly"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCycle(c)}
              className={`rounded-md px-3 py-1.5 text-sm capitalize ${cycle === c ? "bg-card shadow-sm" : "text-muted-foreground"}`}
            >
              {c}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((p) => {
          const active = current === p.name;
          return (
            <section
              key={p.name}
              className={`flex flex-col rounded-xl border bg-card p-5 shadow-sm ${active ? "border-primary ring-1 ring-primary/30" : "border-border"}`}
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg">{p.name}</h2>
                {p.popular && (
                  <Badge>
                    <Sparkles className="size-3" /> Popular
                  </Badge>
                )}
              </div>
              <p className="mt-3 text-3xl font-semibold">
                {money(cycle === "monthly" ? p.monthly : p.yearly)}
                <span className="text-sm font-normal text-muted-foreground">
                  /{cycle === "monthly" ? "mo" : "yr"}
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{p.limits}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 text-primary" /> {f}
                  </li>
                ))}
              </ul>
              <Button
                className="mt-5 w-full"
                variant={active ? "outline" : "default"}
                disabled={active || saving || (canEditPlan && !orgRow)}
                onClick={() => {
                  if (canEditPlan) {
                    void setPlan(p.name);
                    return;
                  }
                  toast.message("Contact support to change plan", {
                    description: `Ask your Super Admin to set ${org.name} to ${p.name} on the platform console.`,
                  });
                }}
              >
                {active ? "Current plan" : canEditPlan ? (saving ? "Saving…" : `Set ${p.name}`) : `Request ${p.name}`}
              </Button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
