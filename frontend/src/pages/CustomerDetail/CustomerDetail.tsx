import { invoiceNumberOf, invoiceReferenceNumber, loyaltyInvoiceReference } from "@/pages/Invoices/invoice-number";
import { isMembershipSaleInvoice } from "@/pages/Memberships/membership-visit-history";
import type { ComponentType, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  Gift,
  IndianRupee,
  Package,
  Phone,
  Receipt,
  RotateCcw,
  Sparkles,
  Star,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buildCustomerDetail, membershipAvailabilityLabel } from "@/pages/Customers/customer-detail";
import { isWhatsappNumber } from "@/pages/Customers/customer-store";
import { useApi } from "@/hooks/useApi";
import { useListView } from "@/list-view";
import { useTenant } from "@/tenant";
import { toRow } from "@/entity-row";
import type { Row } from "@/store";
import { customerService } from "@/services/customer.service";
import { ReferralShareCard } from "@/components/ReferralShareCard";
import { ensureCustomerReferralCode } from "@/pages/Loyalty/referral-service";
import { orgPublicSlug } from "@/pages/Loyalty/referral-share-url";
import { describePendingReward } from "@/pages/Loyalty/rewards/pending-reward-label";
import { getCustomerRewardOptions, rewardCustomerIds } from "@/pages/Loyalty/rewards/reward-quote";

export function CustomerDetailPage() {
  const { view } = useListView();
  const { customerId } = useParams({ from: "/_app/customers/$customerId" });
  const { allRows, applyCache, update, reloadCollections } = useApi();
  const { org, loading: tenantLoading } = useTenant();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingCustomer, setLoadingCustomer] = useState(true);
  const detail = buildCustomerDetail(allRows, customerId);

  useEffect(() => {
    void reloadCollections(["invoices"]);
  }, [reloadCollections]);

  useEffect(() => {
    const cid = Number(customerId);
    const oid = Number(org.orgId);
    if (!cid) {
      setLoadingCustomer(false);
      setLoadError(`Customer ${customerId} was not found.`);
      return;
    }
    if (tenantLoading || !oid) {
      setLoadingCustomer(true);
      return;
    }
    if (detail?.customer) {
      setLoadError(null);
      setLoadingCustomer(false);
      return;
    }
    let cancelled = false;
    setLoadingCustomer(true);
    setLoadError(null);
    void customerService.getById(cid).then((res) => {
      if (cancelled) return;
      if (!res) {
        setLoadError(`Customer ${customerId} is not available in this salon.`);
        return;
      }
      setLoadError(null);
      const row = toRow(res as unknown as Record<string, unknown>);
      applyCache((prev) => ({
        ...prev,
        customers: [row, ...(prev["customers"] ?? []).filter((c) => String(c.id) !== String(cid))],
      }));
    }).catch(() => {
      if (!cancelled) setLoadError(`Customer ${customerId} is not available.`);
    }).finally(() => {
      if (!cancelled) setLoadingCustomer(false);
    });
    return () => {
      cancelled = true;
    };
  }, [customerId, org.orgId, tenantLoading, detail?.customer, applyCache]);

  useEffect(() => {
    void reloadCollections(["wheelSpins", "scratchPlays", "qrOfferRedemptions", "partnerCoupons"]);
  }, [reloadCollections]);

  useEffect(() => {
    const refresh = () => void reloadCollections(["customers"]);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reloadCollections]);
  const [loyaltyRows, setLoyaltyRows] = useState<Row[] | null>(null);
  const [loyaltyPoints, setLoyaltyPoints] = useState<{ balance: number; earned: number; redeemed: number } | null>(null);

  useEffect(() => {
    const oid = Number(org.orgId);
    const cid = Number(customerId);
    if (!oid || !cid) {
      setLoyaltyRows(null);
      setLoyaltyPoints(null);
      return;
    }
    let cancelled = false;
    void customerService.loyaltySummary({ orgId: oid, customerId: cid }).then((res) => {
      if (cancelled) return;
      if (res.errorMessage) {
        setLoyaltyRows(null);
        setLoyaltyPoints(null);
        return;
      }
      const txs = (res.transactions ?? []).map((t) => toRow(t));
      setLoyaltyRows(txs);
      setLoyaltyPoints({ balance: res.points, earned: res.earned, redeemed: res.redeemed });
      applyCache((prev) => ({
        ...prev,
        customers: (prev["customers"] ?? []).map((c) =>
          String(c.id) === String(cid) ? { ...c, points: res.points } : c,
        ),
        loyaltyTransactions: [
          ...txs,
          ...(prev["loyaltyTransactions"] ?? []).filter(
            (t) => String(t["customerId"]) !== String(cid),
          ),
        ],
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [org.orgId, customerId, applyCache]);

  const customerRow = detail?.customer ?? null;
  const claimRewards = useMemo(() => {
    if (!customerRow) return { wheelSpins: [], scratchPlays: [], offers: [], partners: [] };
    return getCustomerRewardOptions(allRows, String(customerRow.id), rewardCustomerIds(allRows, customerRow));
  }, [allRows, customerRow]);

  const unclaimedRewards = useMemo(() => {
    const lines: { id: string; primary: string; secondary: string }[] = [];
    for (const w of claimRewards.wheelSpins) {
      const d = describePendingReward(allRows, w, "wheel");
      lines.push({ id: `w-${w.id}`, primary: d.title, secondary: d.detail });
    }
    for (const s of claimRewards.scratchPlays) {
      const d = describePendingReward(allRows, s, "scratch");
      lines.push({ id: `s-${s.id}`, primary: d.title, secondary: d.detail });
    }
    for (const o of claimRewards.offers) {
      const d = describePendingReward(allRows, o, "offer");
      lines.push({ id: `o-${o.id}`, primary: d.title, secondary: d.detail });
    }
    for (const p of claimRewards.partners) {
      const d = describePendingReward(allRows, p, "partner");
      lines.push({ id: `p-${p.id}`, primary: d.title, secondary: d.detail });
    }
    return lines;
  }, [allRows, claimRewards]);

  if ((loadingCustomer || tenantLoading) && !detail) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4 animate-pulse sm:p-6" aria-busy="true" aria-label="Loading customer">
        <div className="h-8 w-48 rounded bg-muted" />
        <div className="h-32 rounded-lg bg-muted" />
        <div className="h-64 rounded-lg bg-muted" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4 py-12 text-center">
        <p className="text-sm text-muted-foreground">{loadError ?? `Customer ${customerId} was not found.`}</p>
        <Button variant="outline" asChild>
          <Link to="/customers">
            <ArrowLeft /> Back to customers
          </Link>
        </Button>
      </div>
    );
  }

  const { customer, points, memberships, loyaltyTransactions, invoices, appointments, checkins, wheelSpins, scratchPlays, offerRedemptions, partnerCoupons, products, feedback } =
    detail;
  const pointsDisplay = loyaltyPoints ?? points;
  const loyaltyLedger = loyaltyRows ?? loyaltyTransactions;
  const upcoming = appointments.filter((a) => String(a["status"]) !== "Completed" && String(a["status"]) !== "Cancelled");
  const past = appointments.filter((a) => String(a["status"]) === "Completed" || String(a["status"]) === "Cancelled");
  // POS bills are visits too; buying a membership plan is not a service visit.
  const billedVisits = invoices.filter(
    (inv) => String(inv["status"] ?? "") !== "Inactive" && String(inv["status"] ?? "") !== "Refunded" && !isMembershipSaleInvoice(inv),
  );
  const membershipSales = invoices.filter(
    (inv) => String(inv["status"] ?? "") !== "Inactive" && isMembershipSaleInvoice(inv),
  ).length;
  const visitCount = Math.max(0, Number(customer["totalVisits"] ?? customer["visits"] ?? 0) - membershipSales);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <Button variant="ghost" size="sm" className="-ml-2 h-8 px-2" asChild>
            <Link to="/customers">
              <ArrowLeft className="size-4" /> Customers
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl tracking-tight sm:text-3xl">{String(customer["name"])}</h1>
              <Badge variant="secondary">{String(customer["tier"] ?? "Silver")}</Badge>
              <span className="font-mono text-xs text-muted-foreground">{String(customer.id)}</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {String(customer["phone"] ?? "—")}
              {isWhatsappNumber(customer["isWhatsapp"]) ? " · WhatsApp" : ""}
              {customer["email"] ? ` · ${String(customer["email"])}` : ""}
            </p>
          </div>
        </div>
        <Button variant="outline" asChild>
          <Link to="/pos">Open POS</Link>
        </Button>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Star}
          label="Loyalty points"
          value={pointsDisplay.balance.toLocaleString("en-IN")}
          hint={`+${pointsDisplay.earned} earned · −${pointsDisplay.redeemed} redeemed`}
        />
        <StatCard icon={IndianRupee} label="Wallet" value={`₹${Number(customer["walletBalance"] ?? 0).toLocaleString("en-IN")}`} hint="Prepaid balance" />
        <StatCard icon={RotateCcw} label="Visits" value={String(visitCount)} hint={`Stamps ${Number(customer["stampsCurrent"] ?? 0)} · Last ${String(customer["lastVisit"] ?? "—")}`} />
        <StatCard icon={Gift} label="Packages" value={String(memberships.filter((m) => m.isLive).length)} hint={`${memberships.length} total enrollment${memberships.length === 1 ? "" : "s"}`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Section title="Profile" icon={User}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Field label="Gender" value={String(customer["gender"] ?? "—")} />
            <Field label="Birthday" value={String(customer["birthday"] ?? "—")} />
            <Field label="Anniversary" value={String(customer["anniversary"] ?? "—")} />
            <Field label="Household" value={String(customer["household"] ?? "—")} />
            <Field label="Outlet" value={String(customer["outlet"] ?? "—")} />
            <Field label="Marketing consent" value={String(customer["marketingConsent"] ?? "—")} />
            <Field label="Last wheel prize" value={String(customer["lastWheelPrize"] ?? "—")} />
          </dl>
          <ReferralShareCard
            className="mt-4"
            code={ensureCustomerReferralCode(customer)}
            salonName={String(org.name ?? "")}
            orgSlug={orgPublicSlug(org)}
            locationId={customer["locationId"] ?? org.locations[0]?.locationId}
          />
          {customer["notes"] ? (
            <p className="mt-4 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">{String(customer["notes"])}</p>
          ) : null}
        </Section>

        <Section title="Packages & memberships" icon={Package}>
          {memberships.length === 0 ? (
            <Empty text="No membership enrolled." />
          ) : (
            <div className="space-y-3">
              {memberships.map((m) => (
                <div key={String(m.enrollment.id)} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{String(m.plan?.["name"] ?? m.enrollment["plan"] ?? m.enrollment.id)}</p>
                      <p className="text-xs text-muted-foreground">
                        {String(m.enrollment.id)} · {String(m.enrollment["startDate"] ?? "")} → {String(m.enrollment["endDate"] ?? "")}
                      </p>
                    </div>
                    <Badge variant={m.isLive ? "default" : "secondary"}>{m.isLive ? "Active" : String(m.enrollment["status"] ?? "Inactive")}</Badge>
                  </div>
                  <p className="mt-2 text-sm font-medium text-primary">{membershipAvailabilityLabel(m)}</p>
                  {m.plan?.["benefits"] ? <p className="mt-1 text-sm text-muted-foreground">{String(m.plan["benefits"])}</p> : null}
                  {m.plan?.["includedMatch"] ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Included services match: <span className="font-medium">{String(m.plan["includedMatch"])}</span>
                      {Number(m.plan["extraDiscountPct"] ?? 0) > 0 ? ` · ${String(m.plan["extraDiscountPct"])}% off matching add-ons` : ""}
                    </p>
                  ) : null}
                  {m.usages.length > 0 ? (
                    <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
                      {m.usages.map((u) => (
                        <li key={String(u.id)} className="flex justify-between gap-2 text-muted-foreground">
                          <span>
                            {String(u["serviceName"] ?? "Service")} × {Number(u["quantity"] ?? 1)}
                          </span>
                          <span>{String(u["usedOn"] ?? u["createdon"] ?? "")}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">No package usage recorded yet.</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <Section title="Loyalty ledger" icon={Star}>
        {loyaltyLedger.length === 0 ? (
          <Empty text="No loyalty transactions yet — points are added when you complete a sale on POS." />
        ) : view === "card" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {loyaltyLedger.map((t) => (
                <div key={String(t.id)} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-muted-foreground">{String(t["createdon"] ?? "—")}</p>
                    <Badge variant="secondary">{String(t["type"])}</Badge>
                  </div>
                  <p className="mt-2 text-sm">
                    {String(t["type"]) === "Redeem" ? "−" : "+"}
                    {Number(t["points"] ?? 0)} pts
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {String(t["balanceBefore"])} → {String(t["balanceAfter"])}
                  </p>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {loyaltyInvoiceReference(allRows["invoices"], t, t["referenceId"] ?? t["invoiceId"] ?? "—")}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{String(t["reason"] ?? t["source"] ?? "")}</p>
                </div>
              ))}
            </div>
          ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Points</TableHead>
                  <TableHead>Balance</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loyaltyLedger.map((t) => (
                  <TableRow key={String(t.id)}>
                    <TableCell className="text-xs">{String(t["createdon"] ?? "—")}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{String(t["type"])}</Badge>
                    </TableCell>
                    <TableCell>
                      {String(t["type"]) === "Redeem" ? "−" : "+"}
                      {Number(t["points"] ?? 0)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {String(t["balanceBefore"])} → {String(t["balanceAfter"])}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{loyaltyInvoiceReference(allRows["invoices"], t, t["referenceId"] ?? t["invoiceId"] ?? "—")}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{String(t["reason"] ?? t["source"] ?? "")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Upcoming appointments" icon={CalendarDays}>
          {upcoming.length === 0 ? (
            <Empty text="No upcoming bookings." />
          ) : (
            <ItemList
              items={upcoming.map((a) => ({
                id: String(a.id),
                primary: `${String(a["service"] ?? "Service")} · ${String(a["date"] ?? "")} ${String(a["time"] ?? "")}`,
                secondary: `${String(a["staff"] ?? "—")} · ${String(a["status"] ?? "")} · ${String(a["outlet"] ?? "")}`,
              }))}
            />
          )}
        </Section>

        <Section title="Visit history" icon={CalendarDays}>
          {past.length === 0 && checkins.length === 0 && billedVisits.length === 0 ? (
            <Empty text="No completed visits or check-ins." />
          ) : (
            <div className="space-y-4">
              {past.length > 0 ? (
                <ItemList
                  items={past.map((a) => ({
                    id: String(a.id),
                    primary: `${String(a["service"] ?? "Service")} · ${String(a["date"] ?? "")}`,
                    secondary: `${String(a["staff"] ?? "—")} · ${String(a["status"] ?? "")}`,
                  }))}
                />
              ) : null}
              {billedVisits.length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Bills</p>
                  <ItemList
                    items={billedVisits.map((inv) => ({
                      id: `inv-${inv.id}`,
                      primary: `${invoiceNumberOf(inv)} · ${String(inv["date"] ?? "").slice(0, 10)}`,
                      secondary: `${String(inv["items"] ?? "")} · ${String(inv["status"] ?? "")}`,
                    }))}
                  />
                </div>
              ) : null}
              {checkins.length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">QR check-ins</p>
                  <ItemList
                    items={checkins.map((c) => ({
                      id: String(c.id),
                      primary: `${String(c["visitAt"] ?? "")} · ${String(c["status"] ?? "")}`,
                      secondary: String(c["rewardEarned"] ?? c["verification"] ?? ""),
                    }))}
                  />
                </div>
              ) : null}
            </div>
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Invoices & billing" icon={Receipt}>
          {invoices.length === 0 ? (
            <Empty text="No invoices yet." />
          ) : (
            <ItemList
              items={invoices.map((inv) => ({
                id: String(inv.id),
                primary: `${invoiceNumberOf(inv)} · ₹${Number(inv["total"] ?? 0).toLocaleString("en-IN")}`,
                secondary: `${String(inv["date"] ?? "")} · ${String(inv["items"] ?? "")} · ${String(inv["status"] ?? "")}`,
              }))}
            />
          )}
        </Section>

        <Section title="Products purchased" icon={Package}>
          {products.length === 0 ? (
            <Empty text="No retail products on file." />
          ) : (
            <ItemList
              items={products.map((p) => ({
                id: String(p.id),
                primary: `${String(p["skuName"] ?? p["skuId"] ?? p.id)} × ${Number(p["quantity"] ?? p["qtyOut"] ?? 1)}`,
                secondary: `${String(p["date"] ?? "")} · ${String(p["type"])} · ${invoiceReferenceNumber(allRows["invoices"], p["invoiceId"])}`,
              }))}
            />
          )}
        </Section>
      </div>

      <Section title="Rewards to claim" icon={Gift}>
        {unclaimedRewards.length === 0 ? (
          <Empty text="No pending prize. Scratch and wheel discounts show here until they are applied on the next POS bill." />
        ) : (
          <ItemList
            items={unclaimedRewards.map((r) => ({
              id: r.id,
              primary: r.primary,
              secondary: `${r.secondary} · claim on next POS bill`,
            }))}
          />
        )}
      </Section>

      {(offerRedemptions.length > 0 || partnerCoupons.length > 0 || wheelSpins.length > 0 || scratchPlays.length > 0 || feedback.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {offerRedemptions.length > 0 ? (
            <Section title="QR offers" icon={Gift}>
              <ItemList
                items={offerRedemptions.map((r) => ({
                  id: String(r.id),
                  primary: String(r["offerTitle"] ?? r["offerId"] ?? "Offer"),
                  secondary: `${String(r["status"] ?? "")} · ${String(r["issuedAt"] ?? "")}${r["invoiceId"] ? ` · ${invoiceReferenceNumber(allRows["invoices"], r["invoiceId"])}` : ""}`,
                }))}
              />
            </Section>
          ) : null}
          {partnerCoupons.length > 0 ? (
            <Section title="Partner coupons" icon={Gift}>
              <ItemList
                items={partnerCoupons.map((c) => ({
                  id: String(c.id),
                  primary: String(c["offer"] ?? c["couponCode"] ?? "Coupon"),
                  secondary: `${String(c["status"] ?? "")} · ${String(c["direction"] ?? "")} · ${String(c["issuedAt"] ?? "")}`,
                }))}
              />
            </Section>
          ) : null}
          {scratchPlays.length > 0 ? (
            <Section title="Scratch card" icon={Sparkles}>
              <ItemList
                items={scratchPlays.map((w) => ({
                  id: String(w.id),
                  primary: String(w["label"] ?? "Prize"),
                  secondary: `${String(w["status"] ?? "")} · ${String(w["createdAt"] ?? "")} · ${String(w["rewardType"] ?? "")}`,
                }))}
              />
            </Section>
          ) : null}
          {wheelSpins.length > 0 ? (
            <Section title="Prize wheel" icon={Sparkles}>
              <ItemList
                items={wheelSpins.map((w) => ({
                  id: String(w.id),
                  primary: String(w["label"] ?? "Prize"),
                  secondary: `${String(w["createdAt"] ?? w["createdon"] ?? "")} · ${String(w["rewardType"] ?? "")}`,
                }))}
              />
            </Section>
          ) : null}
          {feedback.length > 0 ? (
            <Section title="Feedback" icon={Phone}>
              <ItemList
                items={feedback.map((f) => ({
                  id: String(f.id),
                  primary: `${String(f["rating"] ?? "—")}★ · ${String(f["date"] ?? "")}`,
                  secondary: `${String(f["comment"] ?? "")} · ${String(f["status"] ?? "")}`,
                }))}
              />
            </Section>
          ) : null}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {org.name} · Profile updated {String(customer["updatedon"] ?? customer["createdon"] ?? "—")}
      </p>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">{label}</p>
        <Icon className="size-4 text-primary" />
      </div>
      <p className="font-display mt-3 text-2xl tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <Icon className="size-4 text-primary" />
        <h2 className="font-display text-lg">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-muted-foreground">{text}</p>;
}

function ItemList({ items }: { items: { id: string; primary: string; secondary: string }[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id} className="rounded-lg border border-border px-3 py-2.5">
          <p className="text-sm font-medium">{item.primary}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{item.secondary}</p>
        </li>
      ))}
    </ul>
  );
}
