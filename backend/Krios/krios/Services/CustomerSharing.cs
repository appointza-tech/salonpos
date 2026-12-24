namespace Krios.Services.Krios
{
    /// <summary>
    /// Org-level customer sharing. Blank / unknown values keep the historical shared behaviour.
    /// </summary>
    public static class CustomerSharing
    {
        public const string Shared = "shared";
        public const string Separate = "separate";

        public static string Normalize(string? raw)
        {
            var value = (raw ?? "").Trim().ToLowerInvariant();
            if (value == Separate || value == "outlet" || value == "per-outlet" || value == "separate per outlet")
                return Separate;
            return Shared;
        }

        public static bool IsSeparate(string? raw) => Normalize(raw) == Separate;
    }
}
