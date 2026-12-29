
using Krios.Models.Krios;

namespace Krios.Utils
{
    public class MembershipUsageLine
    {
        public long serviceId { get; set; }
        public string serviceName { get; set; } = "";
        public decimal quantity { get; set; }
        /// <summary>Included (free service) or Discount (membership % off).</summary>
        public string type { get; set; } = "";
        public decimal amount { get; set; }
    }

    public static class MembershipUsageRecorder
    {
        private static bool schemaReady;

        public static async Task EnsureSchema(IDb db)
        {
            if (schemaReady) return;
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE ""membershipUsage"" ADD COLUMN IF NOT EXISTS ""benefitAmount"" NUMERIC DEFAULT 0;"));
            schemaReady = true;
        }

        /// <summary>True for membership plan sale invoices (line "Membership · plan").</summary>
        public static bool IsMembershipSale(IEnumerable<InvoiceBillLine> lines) =>
            lines.Any() && lines.All(l => (l.name ?? "").TrimStart().StartsWith("Membership ·", StringComparison.OrdinalIgnoreCase)
                || (l.name ?? "").TrimStart().StartsWith("Membership -", StringComparison.OrdinalIgnoreCase));

        public static bool IsMembershipSaleItems(string? items) =>
            (items ?? "").TrimStart().StartsWith("Membership ·", StringComparison.OrdinalIgnoreCase);

        /// <summary>
        /// Works out which membership benefits a bill used, mirroring MembershipBenefitCalculator.
        /// </summary>
        public static List<MembershipUsageLine> Describe(
            Membership mem,
            MembershipPlan? plan,
            List<MembershipUsage> usage,
            List<Service> services,
            List<InvoiceBillLine> lines)
        {
            var result = new List<MembershipUsageLine>();
            if (plan == null) return result;
            var limit = (long)Math.Max(0, plan.includedLimit);
            var hasHistory = usage.Any(u => u.membershipId == mem.id && IsIncludedType(u.type));
            var usedFromHistory = usage
                .Where(u => u.membershipId == mem.id && IsIncludedType(u.type))
                .Sum(u => u.quantity);
            var used = hasHistory ? (long)Math.Round(usedFromHistory, 0) : mem.used;
            var remaining = limit <= 0 ? long.MaxValue : Math.Max(0, limit - used);
            var extraPct = plan.extraDiscountPct;
            var retailPct = plan.retailDiscountPct;

            foreach (var line in lines)
            {
                var lineTotal = line.price * line.qty;
                if (string.Equals(line.kind, "product", StringComparison.OrdinalIgnoreCase))
                {
                    if (retailPct > 0)
                    {
                        var off = Math.Round(lineTotal * retailPct / 100m, 0);
                        if (off > 0) result.Add(Line(line, line.qty, "Discount", off));
                    }
                    continue;
                }

                var isIncluded = MembershipBenefitCalculator.LineMatchesSpec(line, plan.includedMatch, services);
                var isExtra = MembershipBenefitCalculator.LineMatchesSpec(line, plan.extraDiscountMatch, services);

                if (isIncluded && remaining > 0)
                {
                    var cover = Math.Min(line.qty, remaining);
                    result.Add(Line(line, cover, "Included", Math.Round(line.price * cover, 0)));
                    remaining -= cover;
                    var leftover = line.qty - cover;
                    if (leftover > 0 && isExtra && extraPct > 0)
                    {
                        var off = Math.Round(line.price * leftover * extraPct / 100m, 0);
                        if (off > 0) result.Add(Line(line, leftover, "Discount", off));
                    }
                    continue;
                }

                if (isExtra && extraPct > 0)
                {
                    var off = Math.Round(lineTotal * extraPct / 100m, 0);
                    if (off > 0) result.Add(Line(line, line.qty, "Discount", off));
                }
            }
            return result;
        }

        public static bool IsIncludedType(string? type) =>
            string.IsNullOrWhiteSpace(type) || string.Equals(type, "Included", StringComparison.OrdinalIgnoreCase);

        private static MembershipUsageLine Line(InvoiceBillLine line, decimal qty, string type, decimal amount) => new()
        {
            serviceId = line.id,
            serviceName = line.name ?? "",
            quantity = qty,
            type = type,
            amount = amount,
        };
    }
}
