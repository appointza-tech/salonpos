namespace Krios.Models.Krios
{
    public class ApplyToOutletsReq
    {
        public long orgId { get; set; }
        public List<long> itemIds { get; set; } = new();
        public List<long> targetLocationIds { get; set; } = new();
    }

    public class ApplyOutletSummary
    {
        public long locationId { get; set; }
        public string name { get; set; } = "";
        public int created { get; set; }
        public int skipped { get; set; }
        public List<string> createdNames { get; set; } = new();
        public List<string> skippedNames { get; set; } = new();
    }

    public class ApplyToOutletsRes
    {
        public List<ApplyOutletSummary> outlets { get; set; } = new();
        public int created { get; set; }
        public int skipped { get; set; }
    }
}
