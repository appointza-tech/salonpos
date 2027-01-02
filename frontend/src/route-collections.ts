/** Admin routes: collections to fetch on enter (beyond CORE_LOAD_KEYS). */
export function collectionKeysForPath(pathname: string): string[] {
  const base = (pathname.split("?")[0] ?? "").replace(/\/+$/, "") || "/";
  if (base === "/coupons" || /^\/coupons\/[^/]+/.test(base)) {
    return [
      "coupons",
      "vouchers",
      "wheelSpins",
      "scratchPlays",
      "qrOfferRedemptions",
      "partnerCoupons",
      "customers",
    ];
  }
  if (base === "/offers" || base === "/loyalty/offers") {
    return ["qrOffers", "qrOfferRedemptions"];
  }
  if (base === "/memberships") {
    return ["membershipPlans", "memberships", "membershipUsage", "customers", "services", "invoices"];
  }
  if (base === "/invoices" || base.startsWith("/invoices/")) {
    return ["invoices", "customers"];
  }
  if (base === "/franchises" || base.startsWith("/franchises/")) {
    return ["franchises"];
  }
  if (base === "/dashboard") {
    return ["appointments", "customers", "invoices", "qrCheckins", "feedback", "inventory", "stockMovements"];
  }
  if (base === "/reports") {
    return ["invoices", "feedback", "commissions", "staff", "expenses"];
  }
  if (base === "/prize-wheel") {
    return ["wheelSegments", "scratchPrizes", "loyalty"];
  }
  if (base === "/pos") {
    return [
      "customers",
      "inventory",
      "membershipPlans",
      "memberships",
      "qrOfferRedemptions",
      "wheelSpins",
      "scratchPlays",
      "partnerCoupons",
      "coupons",
    ];
  }
  if (base === "/settings") {
    return ["loyalty", "assets", "users"];
  }
  if (base.startsWith("/customers/")) {
    return [
      "customers",
      "invoices",
      "loyaltyTransactions",
      "appointments",
      "qrCheckins",
      "stockMovements",
      "memberships",
      "membershipPlans",
      "membershipUsage",
      "feedback",
      "wheelSpins",
      "scratchPlays",
      "qrOfferRedemptions",
      "partnerCoupons",
    ];
  }
  if (base === "/appointments") {
    return ["appointments", "customers", "staff", "services", "shifts"];
  }
  if (base === "/inventory") {
    return ["inventory", "stockMovements", "vendors", "serviceProducts"];
  }
  if (base === "/commissions") {
    return ["commissions", "staff"];
  }
  if (base === "/payroll") {
    return ["commissions", "staff", "attendance", "leaves", "shifts", "payroll"];
  }
  if (base === "/loyalty/ledger") {
    return ["loyaltyTransactions", "customers"];
  }
  if (base === "/attendance") {
    return ["attendance", "shifts", "leaves", "staff"];
  }
  if (base === "/shifts") {
    return ["shifts", "staff"];
  }
  if (base === "/roles") {
    return ["roles"];
  }
  if (base === "/users") {
    return ["users", "roles", "franchises"];
  }
  if (base === "/expenses") {
    return ["expenses", "users", "vendors"];
  }
  return [];
}