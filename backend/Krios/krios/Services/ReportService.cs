using Krios.Models.Krios;

namespace Krios.Services.Krios
{
    public class ReportService
    {
        private readonly InvoiceService invoiceService;
        private readonly ExpenseService expenseService;
        private readonly CommissionService commissionService;

        public ReportService(
            InvoiceService invoiceService,
            ExpenseService expenseService,
            CommissionService commissionService)
        {
            this.invoiceService = invoiceService;
            this.expenseService = expenseService;
            this.commissionService = commissionService;
        }

        public async Task<ReportSummaryRes> GetSummary(ReportSummaryReq req)
        {
            var start = (req.start ?? DateTime.UtcNow.Date).Date;
            var end = (req.end ?? start).Date;
            if (end < start)
                (start, end) = (end, start);

            var invoices = (await invoiceService.Select(new InvoiceSelectReq
            {
                orgId = req.orgId,
                locationId = req.locationId,
            }))
                .Where(inv => ProfitCalculator.IsPaidInvoice(inv.status) && ProfitCalculator.InRange(inv.date, start, end))
                .ToList();

            var expenses = (await expenseService.Select(new ExpenseSelectReq
            {
                orgId = req.orgId,
                locationId = req.locationId,
            }))
                .Where(exp => ProfitCalculator.CountsTowardProfit(exp.status) && ProfitCalculator.InRange(exp.date, start, end))
                .ToList();

            var commissions = (await commissionService.Select(new CommissionSelectReq
            {
                orgId = req.orgId,
                locationId = req.locationId,
            }))
                .Where(row => ProfitCalculator.CountsTowardProfit(row.status) && ProfitCalculator.InRange(row.date, start, end))
                .ToList();

            var collected = Math.Round(invoices.Sum(inv => inv.total), 0);
            var tax = Math.Round(invoices.Sum(inv => inv.tax), 0);
            var netRevenue = Math.Round(invoices.Sum(inv => ProfitCalculator.NetRevenueExGst(inv.total, inv.tax)), 0);
            var expenseTotal = Math.Round(expenses.Sum(exp => exp.amount), 0);
            var commissionTotal = Math.Round(commissions.Sum(row => row.amount), 0);

            var byCategory = expenses
                .GroupBy(exp => string.IsNullOrWhiteSpace(exp.category) ? "Other" : exp.category.Trim())
                .Select(g => new ReportBreakdownRow
                {
                    name = g.Key,
                    expenses = Math.Round(g.Sum(x => x.amount), 0),
                    count = g.Count(),
                })
                .OrderByDescending(r => r.expenses)
                .ToList();

            var outletIds = invoices.Select(i => i.locationId)
                .Concat(expenses.Select(e => e.locationId))
                .Concat(commissions.Select(c => c.locationId))
                .Distinct()
                .ToList();

            var byOutlet = outletIds.Select(locationId =>
            {
                var outletInvoices = invoices.Where(i => i.locationId == locationId).ToList();
                var outletExpenses = expenses.Where(e => e.locationId == locationId).ToList();
                var outletCommissions = commissions.Where(c => c.locationId == locationId).ToList();
                var outletNet = Math.Round(outletInvoices.Sum(inv => ProfitCalculator.NetRevenueExGst(inv.total, inv.tax)), 0);
                var outletExp = Math.Round(outletExpenses.Sum(e => e.amount), 0);
                var outletComm = Math.Round(outletCommissions.Sum(c => c.amount), 0);
                var name = outletInvoices.Select(i => i.outlet).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n))
                    ?? expenses.Select(e => e.outlet).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n))
                    ?? (locationId > 0 ? $"Outlet {locationId}" : "Unassigned");
                return new ReportBreakdownRow
                {
                    name = name,
                    locationId = locationId,
                    netRevenue = outletNet,
                    expenses = outletExp,
                    staffCommissions = outletComm,
                    netProfit = ProfitCalculator.NetProfit(outletNet, outletExp, outletComm),
                    count = outletInvoices.Count,
                };
            })
            .OrderByDescending(r => r.netRevenue)
            .ToList();

            return new ReportSummaryRes
            {
                collectedRevenue = collected,
                tax = tax,
                netRevenue = netRevenue,
                expenses = expenseTotal,
                staffCommissions = commissionTotal,
                netProfit = ProfitCalculator.NetProfit(netRevenue, expenseTotal, commissionTotal),
                invoices = invoices.Count,
                expensesByCategory = byCategory,
                byOutlet = byOutlet,
            };
        }
    }
}
