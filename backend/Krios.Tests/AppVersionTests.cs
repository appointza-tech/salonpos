using Xunit;

namespace Krios.Tests;

public class AppVersionTests
{
    [Fact]
    public void MaintainedVersionMatchesReleaseBuild()
    {
        Assert.Equal("1.0.10", AppVersion.Name);
        Assert.Equal(12, AppVersion.Build);
    }
}
