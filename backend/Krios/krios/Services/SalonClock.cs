namespace Krios.Services.Krios
{
    /// <summary>Salon wall clock (IST). Stored visit times and "today" use this, not UTC.</summary>
    public static class SalonClock
    {
        public static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata");

        public static DateTime Now() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, Zone);

        public static DateTime Now(DateTime utcNow)
        {
            var utc = utcNow.Kind == DateTimeKind.Utc ? utcNow : DateTime.SpecifyKind(utcNow, DateTimeKind.Utc);
            return TimeZoneInfo.ConvertTimeFromUtc(utc, Zone);
        }

        /// <summary>Salon calendar date (midnight, unspecified kind) for "today".</summary>
        public static DateTime Today() => Now().Date;

        public static DateTime Today(DateTime utcNow) => Now(utcNow).Date;

        public static string TodayIso() => Today().ToString("yyyy-MM-dd");

        public static string TodayIso(DateTime utcNow) => Today(utcNow).ToString("yyyy-MM-dd");

        public static string Stamp() => Now().ToString("yyyy-MM-dd HH:mm");
    }
}
