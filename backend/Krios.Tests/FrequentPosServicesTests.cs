using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class FrequentPosServicesTests
{
    private static FrequentServiceCandidate Svc(long id, string name, long loc = 1) => new()
    {
        id = id,
        name = name,
        locationId = loc,
        active = "Yes",
    };

    [Fact]
    public void Rank_PutsPinsFirstThenFrequency()
    {
        var outlet = new[] { Svc(1, "Haircut"), Svc(2, "Color"), Svc(3, "Spa"), Svc(4, "Facial") };
        var counts = FrequentPosServices.CountNames(new[]
        {
            "Haircut x2 @500, Color x1 @1200",
            "Haircut x1 @500",
            "Spa x1 @800",
        });
        var ranked = FrequentPosServices.Rank(
            outlet,
            outlet,
            pinnedIds: new[] { 4L },
            outletCounts: counts,
            orgCounts: counts,
            limit: 8);

        Assert.Equal(new[] { 4L, 1L, 2L, 3L }, ranked.Select(r => r.serviceId));
        Assert.True(ranked[0].pinned);
        Assert.Equal(3, ranked[1].count);
    }

    [Fact]
    public void Rank_FallsBackToOrgWideThenNewestWhenNoHistory()
    {
        var outlet = new[] { Svc(10, "Haircut"), Svc(11, "Color") };
        var org = new[] { Svc(10, "Haircut"), Svc(11, "Color"), Svc(20, "Bridal", 2) };
        var orgCounts = FrequentPosServices.CountNames(new[] { "Color x4 @1200, Haircut x1 @500" });

        var orgFallback = FrequentPosServices.Rank(
            outlet,
            org,
            pinnedIds: Array.Empty<long>(),
            outletCounts: new Dictionary<string, int>(),
            orgCounts: orgCounts,
            limit: 8);
        Assert.Equal(new[] { 11L, 10L }, orgFallback.Select(r => r.serviceId));

        var newest = FrequentPosServices.Rank(
            outlet,
            org,
            pinnedIds: Array.Empty<long>(),
            outletCounts: new Dictionary<string, int>(),
            orgCounts: new Dictionary<string, int>(),
            limit: 2);
        Assert.Equal(new[] { 11L, 10L }, newest.Select(r => r.serviceId));
    }
}
