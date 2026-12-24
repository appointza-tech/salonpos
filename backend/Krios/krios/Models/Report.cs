namespace Krios.Models.Krios
{
    public class ReportSummaryReq
    {
        public long orgId { get; set; }
        public long locationId { get; set; }
        public DateTime? start { get; set; }
        public DateTime? end { get; set; }
    }

    public class ReportBreakdownRow
    {
        public string name { get; set; } = "";
        public long locationId { get; set; }
        public decimal netRevenue { get; set; }
        public decimal expenses { get; set; }
        public decimal staffCommissions { get; set; }
        public decimal netProfit { get; set; }
        public int count { get; set; }
    }

    public class ReportSummaryRes
    {
        public decimal collectedRevenue { get; set; }
        public decimal tax { get; set; }
        public decimal netRevenue { get; set; }
        public decimal expenses { get; set; }
        public decimal staffCommissions { get; set; }
        public decimal netProfit { get; set; }
        public int invoices { get; set; }
        public string formula { get; set; } = "Profit = Net Revenue (ex-GST) − Expenses − Staff Commissions";
        public List<ReportBreakdownRow> expensesByCategory { get; set; } = new();
        public List<ReportBreakdownRow> byOutlet { get; set; } = new();
    }
}
