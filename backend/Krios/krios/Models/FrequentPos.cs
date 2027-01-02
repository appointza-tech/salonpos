namespace Krios.Models.Krios
{
    public class FrequentServicesReq
    {
        public long orgId { get; set; }
        public long locationId { get; set; }
        public int limit { get; set; } = 8;
    }

    public class FrequentServiceItem
    {
        public long serviceId { get; set; }
        public string name { get; set; } = "";
        public int count { get; set; }
        public bool pinned { get; set; }
    }

    public class FrequentServicesRes
    {
        public List<FrequentServiceItem> items { get; set; } = new();
        public List<long> pinnedIds { get; set; } = new();
    }

    public class PinFrequentServiceReq
    {
        public long orgId { get; set; }
        public long locationId { get; set; }
        public long serviceId { get; set; }
        public bool pinned { get; set; } = true;
    }
}
