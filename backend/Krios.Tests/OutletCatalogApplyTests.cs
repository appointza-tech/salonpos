using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class OutletCatalogApplyTests
{
    [Fact]
    public void NamesMatch_IgnoresCaseAndTrim()
    {
        Assert.True(OutletCatalogApply.NamesMatch(" Haircut ", "haircut"));
        Assert.False(OutletCatalogApply.NamesMatch("Haircut", "Color"));
    }

    [Fact]
    public void SplitByName_CreatesMissingAndSkipsDuplicatesPerOutlet()
    {
        var source = new[]
        {
            new Item(1, "Haircut"),
            new Item(2, "Color"),
            new Item(3, "Spa"),
        };

        var annex = OutletCatalogApply.SplitByName(source, i => i.Name, new[] { "haircut", "Massage" });
        Assert.Equal(new[] { "Color", "Spa" }, annex.create.Select(i => i.Name));
        Assert.Equal(new[] { "Haircut" }, annex.skip.Select(i => i.Name));

        var mall = OutletCatalogApply.SplitByName(source, i => i.Name, Array.Empty<string>());
        Assert.Equal(3, mall.create.Count);
        Assert.Empty(mall.skip);

        var again = OutletCatalogApply.SplitByName(source, i => i.Name, mall.create.Select(i => i.Name));
        Assert.Empty(again.create);
        Assert.Equal(3, again.skip.Count);
    }

    [Fact]
    public void SplitByName_DoesNotCopyTheSameNameTwiceOntoOneOutlet()
    {
        var source = new[] { new Item(1, "Serum"), new Item(2, "serum") };
        var split = OutletCatalogApply.SplitByName(source, i => i.Name, Array.Empty<string>());
        Assert.Single(split.create);
        Assert.Single(split.skip);
    }

    private sealed record Item(long Id, string Name);
}
