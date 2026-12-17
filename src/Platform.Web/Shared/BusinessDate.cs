namespace Platform.Web.Shared;

internal static class BusinessDate
{
    private static readonly TimeSpan ChinaOffset = TimeSpan.FromHours(8);

    public static DateOnly Today => FromInstant(DateTimeOffset.UtcNow);
    public static DateOnly FromInstant(DateTimeOffset instant) => DateOnly.FromDateTime(instant.ToOffset(ChinaOffset).DateTime);
    public static DateTimeOffset StartUtc(DateOnly date) => new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), ChinaOffset).ToUniversalTime();
}
