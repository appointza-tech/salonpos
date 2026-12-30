using System.Net;
using Krios.Utils;
using Xunit;

namespace Krios.Tests;

public class LoginHistoryTests
{
    [Fact]
    public void PrivateAndLoopbackAddressesAreLocal()
    {
        Assert.True(LoginClientInfo.IsPrivateOrLocal("127.0.0.1"));
        Assert.True(LoginClientInfo.IsPrivateOrLocal("192.168.1.20"));
        Assert.True(LoginClientInfo.IsPrivateOrLocal("10.0.0.8"));
        Assert.True(LoginClientInfo.IsPrivateOrLocal("::1"));
        Assert.False(LoginClientInfo.IsPrivateOrLocal("8.8.8.8"));
    }

    [Fact]
    public void DeviceSummaryReadsBrowserAndOs()
    {
        var summary = LoginClientInfo.DeviceSummary(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36");
        Assert.Contains("Desktop", summary);
        Assert.Contains("Chrome", summary);
        Assert.Contains("Windows", summary);
    }

    [Fact]
    public void LocationJoinsCityRegionCountry()
    {
        Assert.Equal("Chennai, Tamil Nadu, India", LoginClientInfo.FormatLocation("Chennai", "Tamil Nadu", "India"));
        Assert.Equal("Unknown", LoginClientInfo.FormatLocation("", "", ""));
    }

    [Fact]
    public void OnlyOwnerAdminAndSuperAdminSeeOrgHistory()
    {
        Assert.True(LoginClientInfo.CanViewOrgHistory("Owner"));
        Assert.True(LoginClientInfo.CanViewOrgHistory("Admin"));
        Assert.True(LoginClientInfo.CanViewOrgHistory("SUPER_ADMIN"));
        Assert.False(LoginClientInfo.CanViewOrgHistory("Receptionist"));
        Assert.False(LoginClientInfo.CanViewOrgHistory("Outlet Manager"));
        Assert.False(LoginClientInfo.CanViewOrgHistory("Stylist"));
    }

    [Fact]
    public void MappedIpv4IsNormalized()
    {
        var mapped = IPAddress.Parse("::ffff:203.0.113.10");
        Assert.Equal("203.0.113.10", LoginClientInfo.NormalizeIp(mapped));
    }
}
