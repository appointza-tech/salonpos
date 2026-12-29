
using Krios.Models.Krios;
using System.Data.Common;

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

        /// <summary>False only when "benefitAmount" is missing and could not be added.</summary>
        public static bool BenefitAmountColumnAvailable { get; private set; } = true;

        /// <summary>
        /// Adds membershipUsage."benefitAmount" when missing. Never throws, so a database user without
        /// ALTER rights cannot break visit history, sales or refunds. Ready is set only after success.
        /// </summary>
        public static async Task EnsureSchema(IDb db)
        {
            if (schemaReady) return;
            try
            {
                var ok = await ColumnExists(db);
                if (!ok)
                {
                    var inTx = db.GetCommand("SELECT 1").Transaction != null;
                    const string sp = "krios_membership_usage_ddl";
                    if (inTx)
                    {
                        try { await db.ExecuteNonQuery(db.GetCommand("SAVEPOINT " + sp)); }
                        catch { inTx = false; }
                    }
                    try
                    {
                        await db.ExecuteNonQuery(db.GetCommand(
                            @"ALTER TABLE ""membershipUsage"" ADD COLUMN IF NOT EXISTS ""benefitAmount"" NUMERIC DEFAULT 0;"));
                        if (inTx) await db.ExecuteNonQuery(db.GetCommand("RELEASE SAVEPOINT " + sp));
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine("[MembershipUsage] add benefitAmount failed: " + ex.Message);
                        if (inTx)
                        {
                            try { await db.ExecuteNonQuery(db.GetCommand("ROLLBACK TO SAVEPOINT " + sp)); } catch { }
                        }
                    }
                    ok = await ColumnExists(db);
                }
                BenefitAmountColumnAvailable = ok;
                if (ok) schemaReady = true;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[MembershipUsage] schema check failed: " + ex.Message);
            }
        }

        private static async Task<bool> ColumnExists(IDb db)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = ANY (current_schemas(false)) AND table_name = 'membershipUsage' AND column_name = 'benefitAmount'
                LIMIT 1");
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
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
