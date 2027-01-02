using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class ExpenseImportApprovalTests
{
    [Fact]
    public void ImportedRowsFollowTheSameApprovalRuleAsManualCreates()
    {
        Assert.True(ExpenseApproval.NeedsApproval("Outlet Manager"));
        Assert.True(ExpenseApproval.NeedsApproval("Receptionist"));
        Assert.False(ExpenseApproval.NeedsApproval("Owner"));
        Assert.False(ExpenseApproval.NeedsApproval("Admin"));
    }
}
