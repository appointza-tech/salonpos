namespace Krios.Services.Krios
{
    /// <summary>
    /// Plans copies of named catalogue rows onto target outlets.
    /// Exact name matches (trim + case-insensitive) are skipped so apply is safe to re-run.
    /// </summary>
    public static class OutletCatalogApply
    {
        public static bool NamesMatch(string? a, string? b) =>
            string.Equals((a ?? "").Trim(), (b ?? "").Trim(), StringComparison.OrdinalIgnoreCase);

        public static bool NameTaken(IEnumerable<string> existingNames, string? name) =>
            existingNames.Any(existing => NamesMatch(existing, name));

        public static (List<T> create, List<T> skip) SplitByName<T>(
            IEnumerable<T> source,
            Func<T, string> nameOf,
            IEnumerable<string> existingNames)
        {
            var taken = new HashSet<string>(
                existingNames.Select(n => (n ?? "").Trim()),
                StringComparer.OrdinalIgnoreCase);
            var create = new List<T>();
            var skip = new List<T>();
            foreach (var item in source)
            {
                var name = (nameOf(item) ?? "").Trim();
                if (name.Length == 0 || taken.Contains(name))
                {
                    skip.Add(item);
                    continue;
                }
                taken.Add(name);
                create.Add(item);
            }
            return (create, skip);
        }
    }
}
