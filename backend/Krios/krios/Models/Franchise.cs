namespace Krios.Models.Krios
{
    public class Franchise
    {
        public long id { get; set; }
        public long orgId { get; set; }
        public long locationId { get; set; }
        public string name { get; set; } = "";
        public string type { get; set; } = "";
        public string address { get; set; } = "";
        public string city { get; set; } = "";
        public string state { get; set; } = "";
        public string pincode { get; set; } = "";
        public string owner { get; set; } = "";
        public string phone { get; set; } = "";
        public string gstin { get; set; } = "";
        public decimal gstRate { get; set; } = 5;
        /// <summary>When gstRate &gt; 0: true = catalog prices already include GST; false = add GST on the bill.</summary>
        public bool pricesIncludeGst { get; set; }
        public decimal royalty { get; set; }
        public DateTime? goLive { get; set; }
        public string status { get; set; } = "";
        /// <summary>Optional last invoice number used by this outlet, e.g. ABC123. New invoices count up from there (ABC124).</summary>
        public string invoicePrefix { get; set; } = "";
        public string googlePlaceId { get; set; } = "";
        public string googleReviewLink { get; set; } = "";
        public string createdby { get; set; } = "";
        public DateTime? createdon { get; set; }
        public string updatedby { get; set; } = "";
        public DateTime? updatedon { get; set; }
    }

    public class FranchiseSelectReq
    {
        public long id { get; set; }
        public long orgId { get; set; }
        public long locationId { get; set; }
        public string search { get; set; } = "";
        public string status { get; set; } = "";
    }

    public class FranchiseDeleteReq
    {
        public long id { get; set; }
        public long orgId { get; set; }
    }
}