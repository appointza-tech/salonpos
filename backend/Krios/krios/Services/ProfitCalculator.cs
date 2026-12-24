namespace Krios.Services.Krios
{
    /// <summary>
    /// Owner-approved salon profit: Net Revenue (ex-GST) − Expenses − Staff Commissions.
    /// Pure so unit tests can lock the formula without a database.
    /// </summary>
    public static class ProfitCalculator
    {
        public static decimal NetRevenueExGst(decimal total, decimal tax)
        {
            var net = total - tax;
            return net < 0 ? 0 : Math.Round(net, 0);
        }

        public static decimal NetProfit(decimal netRevenueExGst, decimal expenses, decimal staffCommissions)
        {
            return Math.Round(netRevenueExGst - expenses - staffCommissions, 0);
        }

        public static bool IsPaidInvoice(string? status) =>
            string.Equals((status ?? "").Trim(), "Paid", StringComparison.OrdinalIgnoreCase);

        /// <summary>
        /// Recorded spend counts unless it was rejected or soft-deleted.
        /// Pending, Approved, Active (legacy insert default) and blank all count.
        /// </summary>
        public static bool CountsTowardProfit(string? status)
        {
            var value = (status ?? "").Trim();
            if (value.Length == 0) return true;
            if (value.Equals("Rejected", StringComparison.OrdinalIgnoreCase)) return false;
            if (value.Equals("Inactive", StringComparison.OrdinalIgnoreCase)) return false;
            return true;
        }

        public static bool InRange(DateTime? date, DateTime start, DateTime end)
        {
            if (date == null) return false;
            var day = date.Value.Date;
            return day >= start.Date && day <= end.Date;
        }
    }
}
