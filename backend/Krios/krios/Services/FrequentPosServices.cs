using System.Text.RegularExpressions;

namespace Krios.Services.Krios
{
    public sealed class FrequentServiceCandidate
    {
        public long id { get; set; }
        public string name { get; set; } = "";
        public long locationId { get; set; }
        public string active { get; set; } = "Yes";
    }

    public sealed class FrequentServiceRank
    {
        public long serviceId { get; set; }
        public string name { get; set; } = "";
        public int count { get; set; }
        public bool pinned { get; set; }
    }

    /// <summary>
    /// Ranks POS shortcuts: pinned services first, then paid-invoice frequency, then newest.
    /// </summary>
    public static class FrequentPosServices
    {
        public const int DefaultLimit = 8;
        public const int LookbackDays = 90;

        private static readonly Regex Line = new(
            @"^(?<name>.+?)\s+x(?<qty>\d+)\s+@",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

        public static Dictionary<string, int> CountNames(IEnumerable<string> invoiceItems)
        {
            var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var blob in invoiceItems)
            {
                foreach (var part in SplitItems(blob))
                {
                    var match = Line.Match(part);
                    var name = (match.Success ? match.Groups["name"].Value : part).Trim();
                    if (name.Length == 0) continue;
                    var qty = 1;
                    if (match.Success && int.TryParse(match.Groups["qty"].Value, out var parsed) && parsed > 0)
                        qty = parsed;
                    counts[name] = counts.TryGetValue(name, out var current) ? current + qty : qty;
                }
            }
            return counts;
        }

        public static List<FrequentServiceRank> Rank(
            IReadOnlyList<FrequentServiceCandidate> outletServices,
            IReadOnlyList<FrequentServiceCandidate> orgServices,
            IReadOnlyList<long> pinnedIds,
            IReadOnlyDictionary<string, int> outletCounts,
            IReadOnlyDictionary<string, int> orgCounts,
            int limit = DefaultLimit)
        {
            if (limit <= 0) limit = DefaultLimit;
            var pool = outletServices.Where(IsActive).ToList();
            if (pool.Count == 0)
                pool = orgServices.Where(IsActive).ToList();

            var byId = pool.ToDictionary(s => s.id);
            var ranked = new List<FrequentServiceRank>();
            var used = new HashSet<long>();

            foreach (var pinId in pinnedIds)
            {
                if (!byId.TryGetValue(pinId, out var pinned) || !used.Add(pinId)) continue;
                ranked.Add(ToRank(pinned, CountFor(pinned, outletCounts, orgCounts), pinned: true));
            }

            var history = outletCounts.Count > 0 ? outletCounts : orgCounts;
            IEnumerable<FrequentServiceCandidate> rest;
            if (history.Count > 0)
            {
                rest = pool
                    .Where(s => !used.Contains(s.id))
                    .Select(s => (service: s, count: CountFor(s, outletCounts, orgCounts)))
                    .Where(x => x.count > 0)
                    .OrderByDescending(x => x.count)
                    .ThenBy(x => x.service.name, StringComparer.OrdinalIgnoreCase)
                    .Select(x => x.service);
            }
            else
            {
                rest = pool
                    .Where(s => !used.Contains(s.id))
                    .OrderByDescending(s => s.id);
            }

            foreach (var service in rest)
            {
                if (ranked.Count >= limit) break;
                if (!used.Add(service.id)) continue;
                ranked.Add(ToRank(service, CountFor(service, outletCounts, orgCounts), pinned: false));
            }

            return ranked.Take(limit).ToList();
        }

        private static bool IsActive(FrequentServiceCandidate service) =>
            !string.Equals(service.active, "No", StringComparison.OrdinalIgnoreCase);

        private static int CountFor(
            FrequentServiceCandidate service,
            IReadOnlyDictionary<string, int> outletCounts,
            IReadOnlyDictionary<string, int> orgCounts)
        {
            if (outletCounts.TryGetValue(service.name.Trim(), out var outlet) && outlet > 0)
                return outlet;
            if (orgCounts.TryGetValue(service.name.Trim(), out var org) && org > 0)
                return org;
            return 0;
        }

        private static FrequentServiceRank ToRank(FrequentServiceCandidate service, int count, bool pinned) => new()
        {
            serviceId = service.id,
            name = service.name,
            count = count,
            pinned = pinned,
        };

        private static IEnumerable<string> SplitItems(string? blob)
        {
            if (string.IsNullOrWhiteSpace(blob)) yield break;
            foreach (var part in blob.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                yield return part;
        }
    }
}
