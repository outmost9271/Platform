using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Reports;

public sealed record ReportCalendarSnapshot(DateTimeOffset ServerTime, DateOnly RegistrationDate,
    IReadOnlyDictionary<string, bool> Workdays);

/// <summary>National calendar, checked daily against the published index and persisted in the database.</summary>
public sealed class ReportCalendarService(
    IHttpClientFactory clients, IServiceScopeFactory scopes, ILogger<ReportCalendarService> logger)
{
    private const string BaseUrl = "https://outmost9271.github.io/cn-holiday-calendar/v1/CN/";
    private readonly SemaphoreSlim gate = new(1);
    private readonly ConcurrentDictionary<int, Dictionary<string, bool>> calendars = new();
    private readonly Dictionary<int, DateTimeOffset> retryAfter = [];

    public static DateOnly ChinaDate(DateTimeOffset time) =>
        DateOnly.FromDateTime(time.ToOffset(TimeSpan.FromHours(8)).DateTime);

    public async Task<ReportCalendarSnapshot> GetAsync(UserInfo user, CancellationToken token, int? visibleYear = null)
    {
        var today = ChinaDate(DateTimeOffset.UtcNow);
        await gate.WaitAsync(token);
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var weekEnd = today.AddDays(6 - (((int)today.DayOfWeek + 6) % 7));
            var years = new HashSet<int> { today.Year - 1, today.Year, weekEnd.Year };
            if (visibleYear is { } view) years.UnionWith([view - 1, view, view + 1]);
            foreach (var year in years.Order()) await LoadYearAsync(db, year, token);

            return new(DateTimeOffset.UtcNow, ChinaDate(user.RegisterTimeUtc), calendars.Values
                .SelectMany(year => year).ToDictionary(pair => pair.Key, pair => pair.Value));
        }
        finally
        {
            gate.Release();
        }
    }

    private async Task LoadYearAsync(AppDbContext db, int year, CancellationToken token)
    {
        var now = DateTimeOffset.UtcNow;
        if (retryAfter.TryGetValue(year, out var next) && next > now) return;
        retryAfter[year] = now.AddMinutes(5);
        var key = $"ReportsCalendar:{year}";
        var stored = await db.Configs.AsNoTracking().SingleOrDefaultAsync(c => c.ConfigKey == key, token);
        if (!calendars.ContainsKey(year) && stored?.Value is { } saved)
        {
            try { calendars[year] = ParseYear(saved, year); }
            catch (Exception error) when (error is JsonException or InvalidDataException or InvalidOperationException or KeyNotFoundException)
            { logger.LogWarning(error, "Ignoring invalid cached report calendar for {Year}", year); }
        }

        try
        {
            using var client = clients.CreateClient("report-calendar");
            using var index = JsonDocument.Parse(await client.GetStringAsync(BaseUrl + "index.json", token));
            if (index.RootElement.GetProperty("schema_version").GetInt32() != 1 ||
                index.RootElement.GetProperty("region").GetString() != "CN")
                throw new InvalidDataException("Unexpected calendar index");
            var entry = index.RootElement.GetProperty("years").EnumerateArray()
                .FirstOrDefault(item => item.GetProperty("year").GetInt32() == year);
            if (entry.ValueKind == JsonValueKind.Undefined) return;
            var digest = entry.GetProperty("files").GetProperty($"{year}.days.json").GetString();
            var json = stored?.Value;
            if (json is null || !string.Equals(Hash(json), digest, StringComparison.OrdinalIgnoreCase))
                json = await client.GetStringAsync($"{BaseUrl}{year}.days.json", token);
            if (!string.Equals(Hash(json), digest, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Calendar checksum mismatch");
            var parsed = ParseYear(json, year);
            using var document = JsonDocument.Parse(json);
            if (document.RootElement.GetProperty("revision").GetInt32() != entry.GetProperty("revision").GetInt32())
                throw new InvalidDataException("Calendar revision mismatch");
            if (stored?.Value != json)
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO "Configs" ("ConfigKey", "Value") VALUES ({key}, {json})
                    ON CONFLICT ("ConfigKey") DO UPDATE SET "Value" = EXCLUDED."Value"
                    """, token);
            calendars[year] = parsed;
            retryAfter[year] = now.AddHours(24);
        }
        catch (Exception error) when (error is HttpRequestException or JsonException or InvalidDataException
            or InvalidOperationException or KeyNotFoundException || error is OperationCanceledException && !token.IsCancellationRequested)
        {
            logger.LogWarning(error, "Report calendar refresh failed for {Year}; retaining verified cache", year);
        }
    }

    private static string Hash(string json) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json)));

    public static Dictionary<string, bool> ParseYear(string json, int year)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.GetProperty("schema_version").GetInt32() != 1 || root.GetProperty("year").GetInt32() != year ||
            root.GetProperty("region").GetString() != "CN") throw new InvalidDataException("Unexpected calendar");
        var result = new Dictionary<string, bool>();
        var days = root.GetProperty("days");
        for (var day = new DateOnly(year, 1, 1); day.Year == year; day = day.AddDays(1))
        {
            var key = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (!days.TryGetProperty(key, out var item) || !item.TryGetProperty("is_workday", out var workday) ||
                workday.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw new InvalidDataException($"Missing calendar date {key}");
            result.Add(key, workday.GetBoolean());
        }
        return result;
    }
}
