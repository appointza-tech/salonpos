namespace Krios.Models.Krios
{
    public class GooglePlaceDetailsReq
    {
        public long orgId { get; set; }
        public long locationId { get; set; }
        public bool refresh { get; set; }
    }

    public class GooglePlaceReviewDto
    {
        public string author { get; set; } = "";
        public string authorUri { get; set; } = "";
        public string photoUri { get; set; } = "";
        public double rating { get; set; }
        public string text { get; set; } = "";
        public string relativeTime { get; set; } = "";
    }

    public class GooglePlaceDetailsRes
    {
        public bool configured { get; set; }
        public string setupMessage { get; set; } = "";
        public string placeId { get; set; } = "";
        public double rating { get; set; }
        public int reviewCount { get; set; }
        public string mapsUrl { get; set; } = "";
        public string reviewUrl { get; set; } = "";
        public List<GooglePlaceReviewDto> reviews { get; set; } = new();
        public string syncedAt { get; set; } = "";
        public bool cached { get; set; }
    }

    public class GoogleReviewClickReq
    {
        public long orgId { get; set; }
        public long feedbackId { get; set; }
        public long locationId { get; set; }
    }
}
