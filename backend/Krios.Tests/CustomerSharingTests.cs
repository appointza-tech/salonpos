using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class CustomerSharingTests
{
    [Fact]
    public void BlankAndUnknownValuesStayShared()
    {
        Assert.Equal(CustomerSharing.Shared, CustomerSharing.Normalize(null));
        Assert.Equal(CustomerSharing.Shared, CustomerSharing.Normalize(""));
        Assert.Equal(CustomerSharing.Shared, CustomerSharing.Normalize("shared"));
        Assert.False(CustomerSharing.IsSeparate("Shared across all outlets"));
    }

    [Fact]
    public void SeparateAliasesScopeCustomersToTheOutlet()
    {
        Assert.True(CustomerSharing.IsSeparate("separate"));
        Assert.True(CustomerSharing.IsSeparate("Separate per outlet"));
        Assert.True(CustomerSharing.IsSeparate("outlet"));
    }
}
