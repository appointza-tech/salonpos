import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Building2, CreditCard, IndianRupee, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import type { OrganizationRes } from "@/model/organizations";
import { organizationService } from "@/services/organization.service";
import {
  normalizeSubscriptionPlan,
  SUBSCRIPTION_PLAN_NAMES,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanName,
} from "@/pages/Subscription/plans";

const money = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function PlatformPage() {
  const { user } = useAuth();
  const [orgs, setOrgs] = useState<OrganizationRes[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [draftPlan, setDraftPlan] = useState<Record<number, SubscriptionPlanName>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await organizationService.select({});
      const list = Array.isArray(rows) ? rows : [];
      setOrgs(list);
      const next: Record<number, SubscriptionPlanName> = {};
      for (const o of list) {
        next[o.id] = normalizeSubscriptionPlan(o.plan);
      }
      setDraftPlan(next);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load organisations");
      setOrgs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role !== "SUPER_ADMIN") return;
    void reload();
  }, [user?.role, reload]);

  const mrr = useMemo(
    () =>
      orgs.reduce((sum, o) => {
        const plan = SUBSCRIPTION_PLANS.find((p) => p.name === normalizeSubscriptionPlan(o.plan));
        return sum + (plan?.monthly ?? 0);
      }, 0),
    [orgs],
  );

  async function savePlan(org: OrganizationRes) {
    const plan = draftPlan[org.id] ?? normalizeSubscriptionPlan(org.plan);
    if (plan === normalizeSubscriptionPlan(org.plan)) return;
    setSavingId(org.id);
    try {
      const payload = { ...org, plan, orgId: org.orgId || org.id };
      const saved = await organizationService.save(payload);
      const nextPlan = normalizeSubscriptionPlan(saved?.plan ?? plan);
      setOrgs((prev) => prev.map((o) => (o.id === org.id ? { ...o, ...saved, plan: nextPlan } : o)));
      setDraftPlan((prev) => ({ ...prev, [org.id]: nextPlan }));
      toast.success(`Plan updated for ${org.name}`, { description: nextPlan });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update plan");
      setDraftPlan((prev) => ({ ...prev, [org.id]: normalizeSubscriptionPlan(org.plan) }));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Platform console</h1>
          <p className="text-sm text-muted-foreground">
            All organisations and subscription plans. Change a plan, then save.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void reload()}>
          {loading ? "Loading…" : "Refresh"}
        </Button>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card icon={Building2} label="Organizations" value={String(orgs.length)} />
        <Card icon={Users} label="Active orgs" value={String(orgs.filter((o) => o.status !== "Suspended").length)} />
        <Card
          icon={CreditCard}
          label="Enterprise"
          value={String(orgs.filter((o) => normalizeSubscriptionPlan(o.plan) === "Enterprise").length)}
        />
        <Card icon={IndianRupee} label="Platform MRR" value={money(mrr)} />
      </div>

      <section className="rounded-xl border border-border bg-card shadow-sm">
        <div className="border-b border-border px-5 py-4">
          <h2 className="text-sm font-semibold">All organisations</h2>
          <p className="text-xs text-muted-foreground">Select a plan for each salon and click Save plan.</p>
        </div>
        {loading && orgs.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">Loading organisations…</div>
        ) : orgs.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            No organisations yet.{" "}
            <Link to="/register" className="text-primary hover:underline">
              Register one
            </Link>{" "}
            to see it here.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {orgs.map((o) => {
              const plan = draftPlan[o.id] ?? normalizeSubscriptionPlan(o.plan);
              const dirty = plan !== normalizeSubscriptionPlan(o.plan);
              const planMeta = SUBSCRIPTION_PLANS.find((p) => p.name === plan);
              return (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{o.name || "Unnamed"}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      orgId {o.orgId || o.id}
                      {o.slug ? ` · /${o.slug}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {o.businessType || "Salon"} · {o.status || "Active"}
                      {planMeta ? ` · ${money(planMeta.monthly)}/mo` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={plan}
                      onValueChange={(v) =>
                        setDraftPlan((prev) => ({ ...prev, [o.id]: normalizeSubscriptionPlan(v) }))
                      }
                    >
                      <SelectTrigger className="w-[140px]" aria-label={`Plan for ${o.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUBSCRIPTION_PLAN_NAMES.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Badge variant={dirty ? "default" : "secondary"}>{plan}</Badge>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!dirty || savingId === o.id}
                      onClick={() => void savePlan(o)}
                    >
                      {savingId === o.id ? "Saving…" : "Save plan"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <h2 className="text-sm font-semibold">Subscription plans</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {SUBSCRIPTION_PLANS.map((p) => (
            <li key={p.name} className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">{p.name}</p>
              <p className="mt-1 text-muted-foreground">{money(p.monthly)}/mo</p>
              <p className="mt-2 text-xs text-muted-foreground">{p.limits}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Card({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">{label}</p>
        <Icon className="size-4 text-primary" />
      </div>
      <p className="font-display mt-3 text-3xl tracking-tight">{value}</p>
    </div>
  );
}
