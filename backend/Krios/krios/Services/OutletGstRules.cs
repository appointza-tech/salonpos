namespace Krios.Services.Krios
{
    /// <summary>
    /// Salon GST applies only when the outlet GSTIN is set. With a GSTIN the rate is 5%
    /// and catalog prices include GST. Existing franchise rows are left unchanged until saved.
    /// </summary>
    public static class OutletGstRules
    {
        public const decimal SalonGstRate = 5m;

        public static bool ChargesGst(string? gstin) =>
            !string.IsNullOrWhiteSpace(gstin);

        public static (string gstin, decimal gstRate, bool pricesIncludeGst) Resolve(
            string? gstin,
            decimal storedRate = 0,
            bool storedInclude = false)
        {
            var clean = (gstin ?? "").Trim().ToUpperInvariant();
            if (clean.Length == 0)
                return ("", 0m, false);
            return (clean, SalonGstRate, true);
        }

        public static void ApplyToFranchise(FranchiseGstFields entity)
        {
            var resolved = Resolve(entity.gstin, entity.gstRate, entity.pricesIncludeGst);
            entity.gstin = resolved.gstin;
            entity.gstRate = resolved.gstRate;
            entity.pricesIncludeGst = resolved.pricesIncludeGst;
        }
    }

    public sealed class FranchiseGstFields
    {
        public string gstin { get; set; } = "";
        public decimal gstRate { get; set; }
        public bool pricesIncludeGst { get; set; }
    }
}
