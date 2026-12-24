using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class RoleHomePathTests
{
    [Fact]
    public void FirstPermittedScreenPrefersDashboardWhenAllowed()
    {
        Assert.Equal("/dashboard", ScreenAccess.FirstAllowedPath("all"));
        Assert.Equal("/dashboard", ScreenAccess.FirstAllowedPath("/dashboard,/pos"));
    }

    [Fact]
    public void FirstPermittedScreenSkipsDashboardWhenRemoved()
    {
        Assert.Equal("/pos", ScreenAccess.FirstAllowedPath("/pos,/appointments,/customers"));
        Assert.Equal("/appointments", ScreenAccess.FirstAllowedPath("/appointments,/customers"));
    }
}
