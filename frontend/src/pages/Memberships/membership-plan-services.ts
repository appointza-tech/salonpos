import type { EntityId } from "@/ids";
import type { Row } from "@/store";
import { servicesAtOutlet } from "@/pages/Book/booking";
import {
  joinMatchList,
  parseMatchList,
  resolveServiceFromToken,
} from "@/pages/Memberships/membership";

export function membershipPlanServices(services: Row[], plan: Row, orgId: EntityId): Row[] {
  if (Number(plan["orgId"]) > 0 && String(plan["orgId"]) !== String(orgId)) return [];
  return servicesAtOutlet(services, orgId, plan["locationId"] ?? "");
}

/** Keep only tokens that POS resolves to a service of the plan's organisation and outlet. */
export function retainMembershipPlanServices(
  value: string | number | undefined,
  allServices: Row[],
  plan: Row,
  orgId: EntityId,
): string | number | undefined {
  const allowed = new Set(
    membershipPlanServices(allServices, plan, orgId).map((s) => String(s.id)),
  );
  const tokens = parseMatchList(value);
  // Resolve against the full catalogue, as POS does, so legacy names keep their original meaning.
  const kept = tokens.filter((token) => {
    const service = resolveServiceFromToken(token, allServices);
    return service !== null && allowed.has(String(service.id));
  });
  return kept.length === tokens.length ? value : joinMatchList(kept);
}

export function changeMembershipPlanOutlet(plan: Row, allServices: Row[], orgId: EntityId): Row {
  const next = { ...plan };
  for (const field of ["includedMatch", "extraDiscountMatch"]) {
    if (field in plan) {
      next[field] = retainMembershipPlanServices(plan[field], allServices, plan, orgId) ?? "";
    }
  }
  return next;
}
