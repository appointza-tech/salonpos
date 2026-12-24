using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class OutletGstRulesTests
{
    [Fact]
    public void GstIsZeroWhenGstinIsBlank()
    {
        var gst = OutletGstRules.Resolve("  ", 18, false);
        Assert.Equal("", gst.gstin);
        Assert.Equal(0m, gst.gstRate);
        Assert.False(gst.pricesIncludeGst);
        Assert.False(OutletGstRules.ChargesGst(""));
    }

    [Fact]
    public void GstinForcesFivePercentIncluded()
    {
        var gst = OutletGstRules.Resolve("29abcde1234f1z5", 18, false);
        Assert.Equal("29ABCDE1234F1Z5", gst.gstin);
        Assert.Equal(5m, gst.gstRate);
        Assert.True(gst.pricesIncludeGst);
        Assert.True(OutletGstRules.ChargesGst(gst.gstin));
    }
}
