/** Shared salon subscription plans (platform + org subscription page). */

export const SUBSCRIPTION_PLANS = [
  {
    name: "Starter",
    monthly: 1499,
    yearly: 14990,
    limits: "1 outlet · 5 staff · 1,000 customers",
    features: ["POS & billing", "Appointments", "Customer records", "Basic reports", "WhatsApp receipts"],
  },
  {
    name: "Growth",
    monthly: 3999,
    yearly: 39990,
    popular: true,
    limits: "3 outlets · 25 staff · 10,000 customers",
    features: [
      "Everything in Starter",
      "Inventory & expenses",
      "Loyalty & memberships",
      "WhatsApp campaigns",
      "Staff commissions & payroll",
    ],
  },
  {
    name: "Enterprise",
    monthly: 8999,
    yearly: 89990,
    limits: "Unlimited outlets, staff & customers",
    features: [
      "Everything in Growth",
      "Franchise network console",
      "White-label app & website",
      "Custom roles & audit history",
      "Priority support",
    ],
  },
] as const;

export type SubscriptionPlanName = (typeof SUBSCRIPTION_PLANS)[number]["name"];

export const SUBSCRIPTION_PLAN_NAMES = SUBSCRIPTION_PLANS.map((p) => p.name);

export function normalizeSubscriptionPlan(raw: unknown): SubscriptionPlanName {
  const v = String(raw ?? "").trim();
  if (v === "Starter" || v === "Enterprise") return v;
  return "Growth";
}
