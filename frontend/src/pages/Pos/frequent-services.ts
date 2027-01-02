export type FrequentServiceCandidate = {
  id: number | string;
  name: string;
  locationId?: number | string;
  active?: string;
};

export type FrequentServiceRank = {
  serviceId: string;
  name: string;
  count: number;
  pinned: boolean;
};

const LINE = /^(.+?)\s+x(\d+)\s+@/i;

export function countInvoiceServiceNames(invoiceItems: string[]) {
  const counts = new Map<string, number>();
  for (const blob of invoiceItems) {
    for (const part of String(blob ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)) {
      const match = part.match(LINE);
      const name = (match?.[1] ?? part).trim();
      if (!name) continue;
      const qty = match ? Math.max(1, Number(match[2]) || 1) : 1;
      const key = name.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + qty);
    }
  }
  return counts;
}

export function rankFrequentServices(input: {
  outletServices: FrequentServiceCandidate[];
  orgServices?: FrequentServiceCandidate[];
  pinnedIds: Array<number | string>;
  outletCounts: Map<string, number>;
  orgCounts: Map<string, number>;
  limit?: number;
}): FrequentServiceRank[] {
  const limit = input.limit && input.limit > 0 ? input.limit : 8;
  const active = (rows: FrequentServiceCandidate[]) =>
    rows.filter((s) => String(s.active ?? "Yes") !== "No");
  const pool = active(input.outletServices).length
    ? active(input.outletServices)
    : active(input.orgServices ?? []);
  const byId = new Map(pool.map((s) => [String(s.id), s]));
  const used = new Set<string>();
  const ranked: FrequentServiceRank[] = [];

  const countFor = (service: FrequentServiceCandidate) => {
    const key = service.name.trim().toLowerCase();
    return input.outletCounts.get(key) || input.orgCounts.get(key) || 0;
  };

  for (const pin of input.pinnedIds) {
    const id = String(pin);
    const service = byId.get(id);
    if (!service || used.has(id)) continue;
    used.add(id);
    ranked.push({ serviceId: id, name: service.name, count: countFor(service), pinned: true });
  }

  const history = input.outletCounts.size > 0 ? input.outletCounts : input.orgCounts;
  const rest =
    history.size > 0
      ? pool
          .filter((s) => !used.has(String(s.id)) && countFor(s) > 0)
          .sort((a, b) => countFor(b) - countFor(a) || a.name.localeCompare(b.name))
      : pool.filter((s) => !used.has(String(s.id))).sort((a, b) => Number(b.id) - Number(a.id));

  for (const service of rest) {
    if (ranked.length >= limit) break;
    const id = String(service.id);
    if (used.has(id)) continue;
    used.add(id);
    ranked.push({ serviceId: id, name: service.name, count: countFor(service), pinned: false });
  }

  return ranked.slice(0, limit);
}
