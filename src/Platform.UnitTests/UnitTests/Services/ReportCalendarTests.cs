using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using Platform.Web.Services.Reports;
using Xunit;

namespace Platform.UnitTests.UnitTests.Services;

public sealed class ReportCalendarTests
{
    private static Dictionary<string, object> Days(int year)
    {
        var result = new Dictionary<string, object>();
        for (var date = new DateOnly(year, 1, 1); date.Year == year; date = date.AddDays(1))
            result[date.ToString("yyyy-MM-dd")] = new { is_workday = date.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) };
        return result;
    }

    [Fact]
    public void ReadsOfficialWorkdayFlagRatherThanAssumingWeekends()
    {
        var days = Days(2026);
        days["2026-01-04"] = new { is_workday = true };
        days["2026-01-01"] = new { is_workday = false };
        var parsed = ReportCalendarService.ParseYear(JsonSerializer.Serialize(new
        { schema_version = 1, year = 2026, region = "CN", days }), 2026);
        Assert.True(parsed["2026-01-04"]);
        Assert.False(parsed["2026-01-01"]);
        Assert.Equal(365, parsed.Count);
    }

    [Fact]
    public void RejectsMissingDatesAndWrongSchemaOrYear()
    {
        var days = Days(2026);
        days.Remove("2026-12-31");
        Assert.Throws<InvalidDataException>(() => ReportCalendarService.ParseYear(JsonSerializer.Serialize(new
        { schema_version = 1, year = 2026, region = "CN", days }), 2026));
        Assert.Throws<InvalidDataException>(() => ReportCalendarService.ParseYear(JsonSerializer.Serialize(new
        { schema_version = 2, year = 2026, region = "CN", days }), 2026));
        Assert.Throws<InvalidDataException>(() => ReportCalendarService.ParseYear(JsonSerializer.Serialize(new
        { schema_version = 1, year = 2025, region = "CN", days }), 2026));
    }

    [Fact]
    public void ChinaDateDoesNotDependOnServerTimeZone()
    {
        Assert.Equal(new DateOnly(2027, 1, 1), ReportCalendarService.ChinaDate(
            new DateTimeOffset(2026, 12, 31, 16, 0, 0, TimeSpan.Zero)));
    }
}
