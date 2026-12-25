using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class ExpenseApprovalTests
{
    [Fact]
    public void OutletManagerAndReceptionistNeedApproval()
    {
        Assert.True(ExpenseApproval.NeedsApproval("Outlet Manager"));
        Assert.True(ExpenseApproval.NeedsApproval("Receptionist"));
        Assert.False(ExpenseApproval.NeedsApproval("Owner"));
        Assert.False(ExpenseApproval.NeedsApproval("Admin"));
    }

    [Fact]
    public void AssignedApproverCanDecideSomeoneElsesExpense()
    {
        Assert.True(ExpenseApproval.CanDecide(9, "Outlet Manager", 4, 9));
        Assert.False(ExpenseApproval.CanDecide(4, "Outlet Manager", 4, 9));
        Assert.False(ExpenseApproval.CanDecide(8, "Receptionist", 4, 9));
        Assert.True(ExpenseApproval.CanDecide(1, "Owner", 4, 9));
    }
}
