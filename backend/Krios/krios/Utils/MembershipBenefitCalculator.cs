using Krios.Models.Krios;
using System.Text.RegularExpressions;

namespace Krios.Utils
{
    public static class MembershipBenefitCalculator
    {
        private static bool IsLive(Membership mem, string on)
        {
            if (!string.Equals(mem.status, "Active", StringComparison.OrdinalIgnoreCase)) return false;
            if (!string.IsNullOrWhiteSpace(mem.startDate) && on.CompareTo(mem.startDate) < 0) return false;
            if (!string.IsNullOrWhiteSpace(mem.endDate) && on.CompareTo(mem.endDate) > 0) return false;
            return true;
        }

        private static IEnumerable<string> ParseMatchList(string? spec)
        {
            if (string.IsNullOrWhiteSpace(spec)) yield break;
            foreach (var part in Regex.Split(spec, @"[,+/&]+"))
            {
                var t = part.Trim();
                if (t.Length > 0) yield return t;
            }
        }

        private static Service? ResolveServiceToken(string token, List<Service> services)
        {
            var t = token.Trim();
            if (t.Length == 0) return null;
            var byId = services.FirstOrDefault(s => s.id.ToString() == t);
            if (byId != null) return byId;
            return services.FirstOrDefault(s =>
                string.Equals(s.name?.Trim(), t, StringComparison.OrdinalIgnoreCase));
        }

        internal static bool LineMatchesSpec(InvoiceBillLine line, string? spec, List<Service> services)
        {
            var tokens = ParseMatchList(spec).ToList();
            if (tokens.Count == 0) return false;
            return tokens.Any(token =>
            {
                var svc = ResolveServiceToken(token, services);
                if (svc != null) return svc.id == line.id;
                return string.Equals(token, line.name?.Trim(), StringComparison.OrdinalIgnoreCase);
            });
        }

        private static long IncludedUsed(List<MembershipUsage> usage, long membershipId)
        {
            var total = usage
                .Where(u => u.membershipId == membershipId
                    && MembershipUsageRecorder.IsIncludedType(u.type))
                .Sum(u => u.quantity);
            return (long)Math.Round(total, 0);
        }

        public static decimal CalculateDiscount(
            Membership? mem,
            MembershipPlan? plan,
            List<MembershipUsage> usage,
            List<Service> services,
            List<InvoiceBillLine> lines,
            string? onDate = null)
        {
            if (mem == null || plan == null) return 0;
            var on = onDate ?? DateTime.UtcNow.Date.ToString("yyyy-MM-dd");
            if (!IsLive(mem, on)) return 0;

            var limit = (long)Math.Max(0, plan.includedLimit);
            var hasHistory = usage.Any(u => u.membershipId == mem.id && MembershipUsageRecorder.IsIncludedType(u.type));
            var usedFromHistory = IncludedUsed(usage, mem.id);
            var used = hasHistory ? usedFromHistory : mem.used;
            var remaining = limit <= 0 ? long.MaxValue : Math.Max(0, limit - used);

            var extraPct = plan.extraDiscountPct;
            var retailPct = plan.retailDiscountPct;
            var includedMatch = plan.includedMatch;
            var extraMatch = plan.extraDiscountMatch;

            decimal amount = 0;

            foreach (var line in lines)
            {
                var lineTotal = line.price * line.qty;
                if (string.Equals(line.kind, "product", StringComparison.OrdinalIgnoreCase))
                {
                    if (retailPct > 0)
                        amount += Math.Round(lineTotal * retailPct / 100m, 0);
                    continue;
                }

                var isIncluded = LineMatchesSpec(line, includedMatch, services);
                var isExtra = LineMatchesSpec(line, extraMatch, services);

                if (isIncluded && remaining > 0)
                {
                    var cover = Math.Min(line.qty, remaining);
                    var free = Math.Round(line.price * cover, 0);
                    amount += free;
                    remaining -= cover;
                    var leftover = line.qty - cover;
                    if (leftover > 0 && isExtra && extraPct > 0)
                        amount += Math.Round(line.price * leftover * extraPct / 100m, 0);
                    continue;
                }

                if (isExtra && extraPct > 0)
                    amount += Math.Round(lineTotal * extraPct / 100m, 0);
            }

            return Math.Round(amount, 0);
        }

        public static Membership? ResolveLiveMembership(
            List<Membership> memberships,
            Customer customer)
        {
            if (customer.membershipId > 0)
            {
                var byId = memberships.FirstOrDefault(m => m.id == customer.membershipId);
                if (byId != null && IsLive(byId, DateTime.UtcNow.Date.ToString("yyyy-MM-dd"))) return byId;
            }
            return memberships.FirstOrDefault(m =>
                m.customerId == customer.id
                && IsLive(m, DateTime.UtcNow.Date.ToString("yyyy-MM-dd")));
        }
    }
}