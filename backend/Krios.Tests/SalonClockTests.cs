using Krios.Services.Krios;
using Xunit;

namespace Krios.Tests;

public class SalonClockTests
{
    [Fact]
    public void Today_At0030Ist_IsTheIstCalendarDate()
    {
        var utc = new DateTime(2027, 1, 1, 19, 0, 0, DateTimeKind.Utc);
        Assert.Equal(new DateTime(2027, 1, 2), SalonClock.Today(utc));
        Assert.Equal("2027-01-02", SalonClock.TodayIso(utc));
        Assert.Equal(1, SalonClock.Today(utc).Month);
    }

    [Fact]
    public void Today_BeforeIstMidnight_StaysOnThePreviousUtcDate()
    {
        var utc = new DateTime(2027, 1, 1, 18, 0, 0, DateTimeKind.Utc);
        Assert.Equal("2027-01-01", SalonClock.TodayIso(utc));
    }
}
