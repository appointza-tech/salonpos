using Krios.Utils;
using Microsoft.Extensions.Options;
using Xunit;

namespace Krios.Tests;

public class JwtTokenServiceTests
{
    [Fact]
    public void IssuedTokensLastAboutOneYear()
    {
        var jwt = new JwtTokenService(Options.Create(new ApplicationEnvironment
        {
            jwtsecret = "krios-unit-test-jwt-secret-32chars!!",
        }));
        var before = DateTime.UtcNow;
        var pair = jwt.IssueTokens(12, "ADMIN", 4, "owner@example.com");
        Assert.False(string.IsNullOrWhiteSpace(pair.AccessToken));
        Assert.False(string.IsNullOrWhiteSpace(pair.RefreshToken));
        Assert.True(pair.ExpiresAt > before.AddDays(360));
        Assert.True(pair.ExpiresAt < before.AddDays(370));
        Assert.True(jwt.TryValidate(pair.AccessToken, out var user));
        Assert.Equal(12, user.UserId);
        Assert.Equal(4, user.OrgId);
    }
}
