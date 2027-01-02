import { useCallback, useMemo } from "react";
import type { EntityId } from "@/ids";
import type { Db, Row } from "@/store";
import { useDataOptional } from "@/store";
import { useTenant } from "@/tenant";

import { salonToday } from "@/pages/Book/salon-time";
export const CUSTOMER_TIERS = ["Bronze", "Silver", "Gold", "Platinum"] as const;
export type CustomerTier = (typeof CUSTOMER_TIERS)[number];

export type RewardChannel = "wheel" | "scratch" | "customerTier";
export type RewardGame = "scratch" | "wheel" | "both";

export type TierWeights = Record<CustomerTier, number>;

export type TierGameConfig = {
  channel: RewardGame;
  scratchCount: number;
  wheelCount: number;
};

export type TierGames = Record<CustomerTier, TierGameConfig>;

export type RewardDistributionConfig = {
  wheel: TierWeights;
  scratch: TierWeights;
  customerTier: TierWeights;
  tierGames: TierGames;
  /** Visits + lifetime spend to reach each loyalty tier (points not used here). */
  tierThresholds: TierVisitThresholds;
  /** Days a won prize or issued offer stays usable at POS. */
  offerValidityDays: number;
};

export const DEFAULT_OFFER_VALIDITY_DAYS = 30;

export const DEFAULT_TIER_WEIGHTS: TierWeights = {
  Bronze: 30,
  Silver: 35,
  Gold: 25,
  Platinum: 10,
};

export const DEFAULT_TIER_GAMES: TierGames = {
  Bronze: { channel: "scratch", scratchCount: 3, wheelCount: 0 },
  Silver: { channel: "both", scratchCount: 2, wheelCount: 2 },
  Gold: { channel: "wheel", scratchCount: 0, wheelCount: 2 },
  Platinum: { channel: "wheel", scratchCount: 0, wheelCount: 1 },
};

export type TierVisitThresholds = Record<CustomerTier, { minVisits: number; minSpend: number }>;

export const DEFAULT_TIER_THRESHOLDS: TierVisitThresholds = {
  Bronze: { minVisits: 0, minSpend: 0 },
  Silver: { minVisits: 3, minSpend: 3000 },
  Gold: { minVisits: 8, minSpend: 12000 },
  Platinum: { minVisits: 15, minSpend: 30000 },
};

export const DEFAULT_REWARD_DISTRIBUTION: RewardDistributionConfig = {
  wheel: weightsFromGames(DEFAULT_TIER_GAMES, "wheel"),
  scratch: weightsFromGames(DEFAULT_TIER_GAMES, "scratch"),
  customerTier: { Bronze: 40, Silver: 35, Gold: 20, Platinum: 5 },
  tierGames: { ...DEFAULT_TIER_GAMES },
  tierThresholds: { ...DEFAULT_TIER_THRESHOLDS },
  offerValidityDays: DEFAULT_OFFER_VALIDITY_DAYS,
};

export function normalizeOfferValidityDays(raw: unknown): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value) || value < 1) return DEFAULT_OFFER_VALIDITY_DAYS;
  return Math.min(3650, value);
}

export function addCalendarDays(from: string, days: number): string {
  const base = from.slice(0, 10);
  const parts = base.split("-").map(Number);
  const d =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function issuedAtOf(row: Row): string {
  return String(row["issuedAt"] ?? row["createdAt"] ?? row["createdon"] ?? "").slice(0, 10);
}

export function offerExpiryDate(issuedAt: string, validityDays: number): string {
  const start = issuedAt.slice(0, 10);
  if (!start) return "";
  return addCalendarDays(start, validityDays);
}

/** Guest-facing copy after a wheel spin or scratch (Settings → Reward tiers validity). */
export function offerAvailWithinMessage(days: number, prizeLabel?: string): string {
  const label = String(prizeLabel ?? "").trim().toLowerCase();
  if (label === "try again" || label === "no prize") return "";
  const n = normalizeOfferValidityDays(days);
  return n === 1 ? "Avail this offer within 1 day." : `Avail this offer within ${n} days.`;
}

export function isIssuedOfferOpen(row: Row, validityDays: number, onDate?: string): boolean {
  const issued = issuedAtOf(row);
  if (!issued) return true;
  const day = onDate ?? salonToday();
  const expiry = offerExpiryDate(issued, validityDays);
  return !expiry || day <= expiry;
}

export function offerValidityDaysFromDb(db: Db, orgId?: EntityId): number {
  const orgRow = orgId
    ? (db["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId))
    : (db["organizations"] ?? [])[0];
  return readRewardDistribution(orgRow).offerValidityDays;
}

export function isRewardWithinValidity(db: Db, row: Row, onDate?: string): boolean {
  return isIssuedOfferOpen(row, offerValidityDaysFromDb(db, row["orgId"] as EntityId | undefined), onDate);
}

function weightsFromGames(games: TierGames, side: "scratch" | "wheel"): TierWeights {
  const next = {} as TierWeights;
  for (const tier of CUSTOMER_TIERS) {
    const game = games[tier];
    const allowed = game.channel === "both" || game.channel === side;
    const count = side === "scratch" ? game.scratchCount : game.wheelCount;
    next[tier] = allowed ? Math.max(0, Number(count) || 0) : 0;
  }
  return next;
}

export function applyTierGames(config: RewardDistributionConfig): RewardDistributionConfig {
  return {
    ...config,
    tierThresholds: config.tierThresholds ?? { ...DEFAULT_TIER_THRESHOLDS },
    offerValidityDays: normalizeOfferValidityDays(config.offerValidityDays),
    wheel: weightsFromGames(config.tierGames, "wheel"),
    scratch: weightsFromGames(config.tierGames, "scratch"),
  };
}

export function gamesForCustomer(config: RewardDistributionConfig, tier: string): { scratch: boolean; wheel: boolean } {
  const known = CUSTOMER_TIERS.includes(tier as CustomerTier) ? (tier as CustomerTier) : "Bronze";
  const game = config.tierGames[known];
  return {
    scratch: game.channel === "scratch" || game.channel === "both",
    wheel: game.channel === "wheel" || game.channel === "both",
  };
}

const CHANNEL_FIELDS: Record<RewardChannel, string> = {
  wheel: "rewardWheelWeights",
  scratch: "rewardScratchWeights",
  customerTier: "rewardCustomerTierWeights",
};

function parseWeights(raw: unknown, fallback: TierWeights): TierWeights {
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as Partial<TierWeights>;
      return normalizeTierWeights(parsed, fallback);
    } catch {
      return { ...fallback };
    }
  }
  if (raw && typeof raw === "object") {
    return normalizeTierWeights(raw as Partial<TierWeights>, fallback);
  }
  return { ...fallback };
}

export function normalizeTierWeights(partial: Partial<TierWeights>, fallback = DEFAULT_TIER_WEIGHTS): TierWeights {
  const next = { ...fallback };
  for (const tier of CUSTOMER_TIERS) {
    const value = Number(partial[tier]);
    if (Number.isFinite(value) && value >= 0) next[tier] = value;
  }
  return next;
}

export function tierWeightPercents(weights: TierWeights) {
  const total = CUSTOMER_TIERS.reduce((sum, tier) => sum + Math.max(0, weights[tier] ?? 0), 0) || 1;
  return CUSTOMER_TIERS.map((tier) => ({
    tier,
    weight: Math.max(0, weights[tier] ?? 0),
    percent: Math.round((Math.max(0, weights[tier] ?? 0) / total) * 100),
  }));
}

export function rewardTierOf(item: Row): CustomerTier {
  const tier = String(item["rewardTier"] ?? item["tier"] ?? "Bronze");
  return (CUSTOMER_TIERS.includes(tier as CustomerTier) ? tier : "Bronze") as CustomerTier;
}

export function tierRank(tier: string): number {
  const idx = CUSTOMER_TIERS.indexOf(tier as CustomerTier);
  return idx >= 0 ? idx : 0;
}

/** Guest may only win prizes at or below their loyalty tier. */
export function rewardsEligibleForGuestTier(items: Row[], guestTier: string): Row[] {
  const cap = tierRank(guestTier || "Bronze");
  return items.filter((item) => tierRank(rewardTierOf(item)) <= cap);
}

export function readTierThresholds(orgRow: Row | undefined | null): TierVisitThresholds {
  if (!orgRow) return { ...DEFAULT_TIER_THRESHOLDS };
  const customerRaw = orgRow[CHANNEL_FIELDS.customerTier];
  if (typeof customerRaw !== "string" || !customerRaw.trim()) return { ...DEFAULT_TIER_THRESHOLDS };
  try {
    const parsed = JSON.parse(customerRaw) as { thresholds?: Partial<Record<CustomerTier, { minVisits?: number; minSpend?: number }>> };
    const next = { ...DEFAULT_TIER_THRESHOLDS };
    for (const tier of CUSTOMER_TIERS) {
      const row = parsed?.thresholds?.[tier];
      if (!row) continue;
      next[tier] = {
        minVisits: Math.max(0, Math.floor(Number(row.minVisits) || 0)),
        minSpend: Math.max(0, Math.floor(Number(row.minSpend) || 0)),
      };
    }
    return next;
  } catch {
    return { ...DEFAULT_TIER_THRESHOLDS };
  }
}

export function resolveVisitBasedTier(visits: number, lifetimeSpend: number, thresholds: TierVisitThresholds): CustomerTier {
  let tier: CustomerTier = "Bronze";
  for (const candidate of CUSTOMER_TIERS) {
    const rule = thresholds[candidate];
    if (visits >= rule.minVisits && lifetimeSpend >= rule.minSpend) tier = candidate;
  }
  return tier;
}

/** Repeat slices by settings weight so the wheel graphic matches odds. */
export function expandByTierWeight(items: Row[], tierWeights: TierWeights): Row[] {
  const expanded: Row[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.round(Number(tierWeights[rewardTierOf(item)] ?? 1) || 1));
    for (let i = 0; i < copies; i++) expanded.push(item);
  }
  return expanded.length ? expanded : items;
}

/** Weighted pick: item.winWeight × settings tier weight for item.rewardTier. */
export function pickTierWeightedReward(
  items: Row[],
  tierWeights: TierWeights,
  guestTier?: string,
): Row | null {
  let active = items.filter((s) => String(s["active"] ?? "Yes") !== "No");
  if (guestTier) active = rewardsEligibleForGuestTier(active, guestTier);
  if (active.length === 0) return null;

  const scored = active.map((item) => {
    const tier = rewardTierOf(item);
    const itemWeight = Math.max(0, Number(item["winWeight"] ?? 1));
    const tierWeight = Math.max(0, Number(tierWeights[tier] ?? 0));
    return { item, effective: itemWeight * (tierWeight || 0) };
  });

  const total = scored.reduce((sum, s) => sum + s.effective, 0);
  if (total <= 0) {
    const fallbackTotal = active.reduce((sum, s) => sum + Math.max(0, Number(s["winWeight"] ?? 1)), 0);
    let roll = Math.random() * (fallbackTotal || 1);
    for (const seg of active) {
      roll -= Math.max(0, Number(seg["winWeight"] ?? 1));
      if (roll <= 0) return seg;
    }
    return active[active.length - 1] ?? null;
  }

  let roll = Math.random() * total;
  for (const { item, effective } of scored) {
    roll -= effective;
    if (roll <= 0) return item;
  }
  return scored[scored.length - 1]?.item ?? null;
}

export function rollCustomerTier(weights: TierWeights): CustomerTier {
  const picked = pickTierWeightedReward(
    CUSTOMER_TIERS.map((tier) => ({ id: tier, rewardTier: tier, winWeight: 1, active: "Yes" })),
    weights,
  );
  return rewardTierOf(picked ?? { rewardTier: "Silver" });
}

function parseTierGames(raw: unknown): TierGames | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Partial<Record<CustomerTier, Partial<TierGameConfig>>>;
  const next = {} as TierGames;
  for (const tier of CUSTOMER_TIERS) {
    const item = source[tier];
    const channel = item?.channel === "scratch" || item?.channel === "wheel" || item?.channel === "both" ? item.channel : null;
    if (!channel) return null;
    next[tier] = {
      channel,
      scratchCount: Math.max(0, Number(item?.scratchCount) || 0),
      wheelCount: Math.max(0, Number(item?.wheelCount) || 0),
    };
  }
  return next;
}

function gamesFromWeights(scratch: TierWeights, wheel: TierWeights): TierGames {
  const next = {} as TierGames;
  for (const tier of CUSTOMER_TIERS) {
    const scratchCount = Math.max(0, scratch[tier] ?? 0);
    const wheelCount = Math.max(0, wheel[tier] ?? 0);
    const channel: RewardGame =
      scratchCount > 0 && wheelCount > 0 ? "both" : wheelCount > 0 ? "wheel" : "scratch";
    next[tier] = { channel, scratchCount, wheelCount };
  }
  return next;
}

export function readRewardDistribution(orgRow: Row | undefined | null): RewardDistributionConfig {
  if (!orgRow) {
    return applyTierGames({
      ...DEFAULT_REWARD_DISTRIBUTION,
      tierGames: { ...DEFAULT_TIER_GAMES },
      tierThresholds: { ...DEFAULT_TIER_THRESHOLDS },
      offerValidityDays: DEFAULT_OFFER_VALIDITY_DAYS,
    });
  }
  const customerRaw = orgRow[CHANNEL_FIELDS.customerTier];
  let embeddedGames: TierGames | null = null;
  let offerValidityDays = DEFAULT_OFFER_VALIDITY_DAYS;
  if (typeof customerRaw === "string" && customerRaw.trim()) {
    try {
      const parsed = JSON.parse(customerRaw) as { games?: unknown; offerValidityDays?: unknown };
      embeddedGames = parseTierGames(parsed?.games);
      if (parsed && parsed.offerValidityDays != null) {
        offerValidityDays = normalizeOfferValidityDays(parsed.offerValidityDays);
      }
    } catch {
      embeddedGames = null;
    }
  }
  const scratch = parseWeights(orgRow[CHANNEL_FIELDS.scratch], DEFAULT_REWARD_DISTRIBUTION.scratch);
  const wheel = parseWeights(orgRow[CHANNEL_FIELDS.wheel], DEFAULT_REWARD_DISTRIBUTION.wheel);
  const tierGames = embeddedGames ?? gamesFromWeights(scratch, wheel);
  return applyTierGames({
    wheel,
    scratch,
    customerTier: parseWeights(customerRaw, DEFAULT_REWARD_DISTRIBUTION.customerTier),
    tierGames,
    tierThresholds: readTierThresholds(orgRow),
    offerValidityDays,
  });
}

export function serializeRewardDistribution(config: RewardDistributionConfig) {
  const applied = applyTierGames(config);
  return {
    [CHANNEL_FIELDS.wheel]: JSON.stringify(applied.wheel),
    [CHANNEL_FIELDS.scratch]: JSON.stringify(applied.scratch),
    [CHANNEL_FIELDS.customerTier]: JSON.stringify({
      ...normalizeTierWeights(applied.customerTier, DEFAULT_REWARD_DISTRIBUTION.customerTier),
      games: applied.tierGames,
      thresholds: applied.tierThresholds,
      offerValidityDays: normalizeOfferValidityDays(applied.offerValidityDays),
    }),
  };
}

export function useRewardDistribution() {
  const { orgId } = useTenant();
  const ctx = useDataOptional();
  const allRows = ctx?.allRows ?? {};
  const update = ctx?.update;

  const orgRow = useMemo(
    () => (allRows["organizations"] ?? []).find((r) => String(r["orgId"]) === String(orgId)),
    [allRows, orgId],
  );

  const config = useMemo(() => readRewardDistribution(orgRow), [orgRow]);

  const save = useCallback(
    (next: RewardDistributionConfig) => {
      if (!orgRow || !update) return;
      update("organizations", String(orgRow.id), {
        ...orgRow,
        ...serializeRewardDistribution(next),
      });
    },
    [orgRow, update],
  );

  return { config, save, orgRow };
}
