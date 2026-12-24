using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class ProfitCalculatorTests
{
    [Fact]
    public void NetRevenueSubtractsGstFromCollectedTotal()
    {
        Assert.Equal(600, ProfitCalculator.NetRevenueExGst(630, 30));
        Assert.Equal(0, ProfitCalculator.NetRevenueExGst(10, 20));
    }

    [Fact]
    public void ProfitIsNetRevenueMinusExpensesMinusCommissions()
    {
        Assert.Equal(420, ProfitCalculator.NetProfit(600, 120, 60));
        Assert.Equal(-50, ProfitCalculator.NetProfit(100, 120, 30));
    }

    [Fact]
    public void RejectedAndInactiveExpensesAreExcluded()
    {
        Assert.True(ProfitCalculator.CountsTowardProfit("Approved"));
        Assert.True(ProfitCalculator.CountsTowardProfit("Pending"));
        Assert.True(ProfitCalculator.CountsTowardProfit("Active"));
        Assert.True(ProfitCalculator.CountsTowardProfit(""));
        Assert.False(ProfitCalculator.CountsTowardProfit("Rejected"));
        Assert.False(ProfitCalculator.CountsTowardProfit("Inactive"));
    }

    [Fact]
    public void OnlyPaidInvoicesCountAsRevenue()
    {
        Assert.True(ProfitCalculator.IsPaidInvoice("Paid"));
        Assert.True(ProfitCalculator.IsPaidInvoice("paid"));
        Assert.False(ProfitCalculator.IsPaidInvoice("Refunded"));
        Assert.False(ProfitCalculator.IsPaidInvoice(""));
    }

    [Fact]
    public void DateRangeIsInclusiveOnCalendarDays()
    {
        var start = new DateTime(2026, 12, 1);
        var end = new DateTime(2026, 12, 31);
        Assert.True(ProfitCalculator.InRange(new DateTime(2026, 12, 1), start, end));
        Assert.True(ProfitCalculator.InRange(new DateTime(2026, 12, 31, 18, 0, 0), start, end));
        Assert.False(ProfitCalculator.InRange(new DateTime(2026, 11, 30), start, end));
        Assert.False(ProfitCalculator.InRange(null, start, end));
    }
}
