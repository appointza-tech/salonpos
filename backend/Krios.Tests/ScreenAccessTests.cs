using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class ScreenAccessTests
{
    static RoleGrant Role(string name, string code, string view, string edit) => new()
    {
        Name = name,
        Code = code,
        View = view,
        Edit = edit,
        Status = "Active",
    };

    [Fact]
    public void NamedReceptionistDoesNotReceiveOutletManagerScreens()
    {
        var receptionist = string.Join(",", ScreenAccess.ReceptionistPaths);
        var manager = string.Join(",", ScreenAccess.OutletManagerPaths);
        var resolved = ScreenAccess.ResolvePermissions(
            new[]
            {
                Role("Outlet Manager", "STAFF", manager, manager),
                Role("Receptionist", "STAFF", receptionist, receptionist),
                Role("Owner", "ADMIN", "all", "all"),
            },
            "Receptionist");

        Assert.Equal("STAFF", resolved.roleCode);
        Assert.Equal("Receptionist", resolved.roleName);
        Assert.Contains("/expenses", resolved.view);
        Assert.DoesNotContain("/reports", resolved.view);
        Assert.DoesNotContain("/users", resolved.view);
        Assert.DoesNotContain("/roles", resolved.view);
        Assert.DoesNotContain("/payroll", resolved.view);
        Assert.DoesNotContain("/settings", resolved.view);
        Assert.Contains("/pos", resolved.view);
    }

    [Fact]
    public void ReceptionistFallbackWithoutRoleRowsUsesDeskPaths()
    {
        var resolved = ScreenAccess.ResolvePermissions(Array.Empty<RoleGrant>(), "Receptionist");
        Assert.Equal("STAFF", resolved.roleCode);
        Assert.Equal("Receptionist", resolved.roleName);
        Assert.DoesNotContain("/reports", resolved.view);
        Assert.Contains("/pos", resolved.view);
        Assert.Contains("/appointments", resolved.view);
        Assert.Contains("/expenses", resolved.view);
    }

    [Fact]
    public void AmbiguousStaffCodeUsesTheNarrowerIntersection()
    {
        var receptionist = string.Join(",", ScreenAccess.ReceptionistPaths);
        var manager = string.Join(",", ScreenAccess.OutletManagerPaths);
        var resolved = ScreenAccess.ResolvePermissions(
            new[]
            {
                Role("Outlet Manager", "STAFF", manager, manager),
                Role("Receptionist", "STAFF", receptionist, receptionist),
            },
            "STAFF");

        Assert.DoesNotContain("/reports", resolved.view);
        Assert.Contains("/customers", resolved.view);
    }

    [Fact]
    public void ReceptionistCannotReadUsersRolesPayrollOrSettingsWrites()
    {
        var paths = string.Join(",", ScreenAccess.ReceptionistPaths);
        var profile = new AccessProfile { View = paths, Edit = paths, LocationId = 8, RoleCode = "STAFF" };

        Assert.False(ScreenAccess.Allows(profile, "User", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "Role", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "LoginHistory", "Select"));
        Assert.False(ScreenAccess.Allows(profile, "Role", "Save"));
        Assert.False(ScreenAccess.Allows(profile, "Payroll", "Select"));
        Assert.False(ScreenAccess.Allows(profile, "Organization", "Save"));
        Assert.True(ScreenAccess.Allows(profile, "Customer", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "Invoice", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "Expense", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "Expense", "Save"));
        Assert.False(ScreenAccess.Allows(profile, "Report", "GetSummary"));
        Assert.True(ScreenAccess.Allows(profile, "Organization", "Select"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "Customer"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "Invoice"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "Service"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "StockMovement"));
        Assert.False(ScreenAccess.ShouldClampLocation(profile, "Role"));
    }

    [Fact]
    public void OwnerMayUseEveryOutletAndScreen()
    {
        var profile = new AccessProfile { View = "all", Edit = "all", LocationId = 4, RoleCode = "ADMIN" };
        Assert.True(profile.AllOutlets);
        Assert.False(ScreenAccess.ShouldClampLocation(profile, "Invoice"));
        Assert.True(ScreenAccess.Allows(profile, "Role", "Save"));
        Assert.True(ScreenAccess.Allows(profile, "Payroll", "Update"));
        Assert.True(ScreenAccess.Allows(profile, "Expense", "Save"));
        Assert.True(ScreenAccess.Allows(profile, "Report", "GetSummary"));
    }

    [Fact]
    public void OutletManagerMayRecordExpensesAndReadProfit()
    {
        var paths = string.Join(",", ScreenAccess.OutletManagerPaths);
        var profile = new AccessProfile { View = paths, Edit = paths, LocationId = 8, RoleCode = "STAFF" };
        Assert.Contains("/expenses", ScreenAccess.OutletManagerPaths);
        Assert.True(ScreenAccess.Allows(profile, "Expense", "Select"));
        Assert.True(ScreenAccess.Allows(profile, "Expense", "Save"));
        Assert.True(ScreenAccess.Allows(profile, "Report", "GetSummary"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "Expense"));
        Assert.True(ScreenAccess.ShouldClampLocation(profile, "Report"));
    }

    [Fact]
    public void StylistOnlySeesOwnClients()
    {
        var ids = new HashSet<long> { 55 };
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "QA TEST Customer" };
        Assert.True(ScreenAccess.StylistCanSeeCustomer(55, "Other", ids, names));
        Assert.True(ScreenAccess.StylistCanSeeCustomer(0, "QA TEST Customer", ids, names));
        Assert.False(ScreenAccess.StylistCanSeeCustomer(99, "Someone Else", ids, names));
    }

    [Fact]
    public void BlankTierIsBronzeScratchNotWheel()
    {
        var (scratch, wheel) = GuestGameRules.ForTier("wheel", "", null);
        Assert.False(scratch);
        Assert.False(wheel);

        var silver = GuestGameRules.ForTier("wheel", "Silver", null);
        Assert.False(silver.scratch);
        Assert.True(silver.wheel);

        var custom = GuestGameRules.ForTier(
            "both",
            "Bronze",
            """{"games":{"Bronze":{"channel":"wheel"},"Silver":{"channel":"scratch"},"Gold":{"channel":"wheel"},"Platinum":{"channel":"wheel"}}}""");
        Assert.False(custom.scratch);
        Assert.True(custom.wheel);
    }
}
