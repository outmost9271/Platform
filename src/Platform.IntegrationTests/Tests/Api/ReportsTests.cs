using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Reports;
using Platform.Web.Features.Reports.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class ReportsTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task CalendarPersistsVerifiedYearsAndReusesThemWhenTheSourceIsUnavailable()
    {
        var token = TestContext.Current.CancellationToken;
        var source = new CalendarSource();
        var first = new ReportCalendarService(source, factory.Services.GetRequiredService<IServiceScopeFactory>(),
            NullLogger<ReportCalendarService>.Instance);
        var user = new UserInfo { RegisterTimeUtc = new(2024, 12, 31, 16, 0, 0, TimeSpan.Zero) };
        var initial = await first.GetAsync(user, token);
        Assert.True(initial.Workdays.Count >= 730);
        Assert.Equal(new DateOnly(2025, 1, 1), initial.RegistrationDate);
        var snapshot = JsonSerializer.SerializeToElement(initial, JsonSerializerOptions.Web);
        Assert.Equal(["registrationDate", "serverTime", "workdays"], snapshot.EnumerateObject().Select(p => p.Name).Order());
        Assert.Equal("2025-01-01", snapshot.GetProperty("registrationDate").GetString());
        Assert.True(source.Requests >= 3);

        // A different service instance simulates an application rebuild; no in-memory cache survives.
        source.Offline = true;
        var restarted = new ReportCalendarService(source, factory.Services.GetRequiredService<IServiceScopeFactory>(),
            NullLogger<ReportCalendarService>.Instance);
        var cached = await restarted.GetAsync(user, token);
        Assert.Equal(initial.RegistrationDate, cached.RegistrationDate);
        Assert.Equal(initial.Workdays.OrderBy(x => x.Key), cached.Workdays.OrderBy(x => x.Key));
        var other = await restarted.GetAsync(new UserInfo { RegisterTimeUtc = user.RegisterTimeUtc.AddSeconds(-1) }, token);
        Assert.Equal(new DateOnly(2024, 12, 31), other.RegistrationDate);
    }

    [Fact]
    public async Task ReportSourcesAreValidatedPersistedAndPreservedAfterEditing()
    {
        var token = TestContext.Current.CancellationToken;
        var (userClient, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = userClient;
        var workspace = await LoadAsync(client, token);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);
        var monday = workspace.Today.AddDays(-(((int)workspace.Today.DayOfWeek + 6) % 7));
        var previousMonday = monday.AddDays(-7);
        using var dailySource = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(workspace.Today.AddDays(-2), "历史", "原计划"), token);
        using var weeklySource = await client.PostAsJsonAsync("/api/reports/weekly", new SubmitWeeklyReportModel(previousMonday, "历史", "原计划"), token);
        Assert.Equal(HttpStatusCode.Created, dailySource.StatusCode);
        Assert.Equal(HttpStatusCode.Created, weeklySource.StatusCode);
        using var invalidDaily = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(workspace.Today, "目标", "明日计划", workspace.Today), token);
        using var invalidWeekly = await client.PostAsJsonAsync("/api/reports/weekly", new SubmitWeeklyReportModel(monday, "目标", null, previousMonday.AddDays(-7)), token);
        Assert.Equal(HttpStatusCode.BadRequest, invalidDaily.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, invalidWeekly.StatusCode);
        using var daily = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(workspace.Today, "手动改过的目标", "明日计划", workspace.Today.AddDays(-2)), token);
        using var weekly = await client.PostAsJsonAsync("/api/reports/weekly", new SubmitWeeklyReportModel(monday, "手动改过的目标", null, previousMonday), token);
        Assert.Equal(HttpStatusCode.Created, daily.StatusCode);
        Assert.Equal(HttpStatusCode.Created, weekly.StatusCode);
        using var editedDaily = await client.PutAsJsonAsync($"{SubmitUrl}/{user.Id}/{workspace.Today:yyyy-MM-dd}", new EditDailyReportModel("再修改", "更新明日计划"), token);
        using var editedWeekly = await client.PutAsJsonAsync($"/api/reports/weekly/{user.Id}/{monday:yyyy-MM-dd}", new EditWeeklyReportModel("再修改", null), token);
        Assert.Equal(HttpStatusCode.OK, editedDaily.StatusCode);
        Assert.Equal(HttpStatusCode.OK, editedWeekly.StatusCode);
        var persisted = await LoadAsync(client, token);
        Assert.Equal(workspace.Today.AddDays(-2), Assert.Single(persisted.DailyReports, r => r.Author.Id == user.Id && r.Date == workspace.Today).SourceDate);
        Assert.Equal(previousMonday, Assert.Single(persisted.WeeklyReports, r => r.Author.Id == user.Id && r.WeekStart == monday).SourceDate);
    }

    [Fact]
    public async Task DailyTomorrowGoalIsRequiredButTodayGoalCanBeEmptyWithoutLosingTheSource()
    {
        var token = TestContext.Current.CancellationToken;
        var (userClient, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = userClient;
        var workspace = await LoadAsync(client, token);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);
        var sourceDate = workspace.Today.AddDays(-1);
        using var source = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(sourceDate, null, "回访客户"), token);
        Assert.Equal(HttpStatusCode.Created, source.StatusCode);
        foreach (var invalid in new string?[] { null, "", " \r\n " })
        {
            using var rejected = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(workspace.Today, "今日目标", invalid, sourceDate), token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        using var created = await client.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(workspace.Today, "", "  明日必填计划  ", sourceDate), token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var report = Assert.IsType<DailyReportModel>(await created.Content.ReadJsonAsync<DailyReportModel>());
        Assert.Equal(sourceDate, report.SourceDate);
        Assert.Equal("", report.TodayGoal);
        Assert.Equal("明日必填计划", report.TomorrowGoal);
        var url = $"{SubmitUrl}/{user.Id}/{workspace.Today:yyyy-MM-dd}";
        foreach (var invalid in new string?[] { null, "", "   " })
        {
            using var rejected = await client.PutAsJsonAsync(url, new EditDailyReportModel("修改目标", invalid), token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        using var edited = await client.PutAsJsonAsync(url, new EditDailyReportModel("修改目标", "明日计划"), token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        Assert.Equal(sourceDate, Assert.IsType<DailyReportModel>(await edited.Content.ReadJsonAsync<DailyReportModel>()).SourceDate);
    }

    [Fact]
    public async Task NewDatabaseRejectsBlankTomorrowGoalsAndInvalidReportDates()
    {
        var token = TestContext.Current.CancellationToken;
        var (userClient, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = userClient;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var monday = new DateOnly(2025, 1, 6);

        async Task Reject(object report, string? constraint = null)
        {
            db.Add(report);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(token));
            var cause = Assert.IsType<PostgresException>(error.InnerException);
            Assert.Equal(PostgresErrorCodes.CheckViolation, cause.SqlState);
            if (constraint != null) Assert.Equal(constraint, cause.ConstraintName);
            db.Entry(report).State = EntityState.Detached;
        }

        foreach (var blank in new[] { "", "   " })
            await Reject(new DailyReport { UserId = user.Id, Date = monday, TodayGoal = "拜访", TomorrowGoal = blank });
        await Reject(new DailyReport { UserId = user.Id, Date = monday, TomorrowGoal = "回访", SourceDate = monday },
            "CK_DailyReports_Source");
        await Reject(new WeeklyReport { UserId = user.Id, WeekStart = monday.AddDays(1), ThisWeekGoal = "拜访" },
            "CK_WeeklyReports_Monday");
        foreach (var source in new[] { monday.AddDays(-1), monday })
            await Reject(new WeeklyReport { UserId = user.Id, WeekStart = monday, ThisWeekGoal = "拜访", SourceDate = source },
                "CK_WeeklyReports_Source");
    }

    private sealed class CalendarSource : HttpMessageHandler, IHttpClientFactory
    {
        public bool Offline { get; set; }
        public int Requests { get; private set; }
        private readonly Dictionary<int, string> years = Enumerable.Range(DateTime.UtcNow.Year - 1, 3).ToDictionary(
            year => year, year => JsonSerializer.Serialize(new
            {
                schema_version = 1, year, region = "CN", revision = 1,
                days = Enumerable.Range(0, DateTime.IsLeapYear(year) ? 366 : 365).ToDictionary(
                    offset => new DateOnly(year, 1, 1).AddDays(offset).ToString("yyyy-MM-dd"),
                    offset => new { is_workday = new DateOnly(year, 1, 1).AddDays(offset).DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) })
            }));

        public HttpClient CreateClient(string name) => new(this, false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests++;
            if (Offline) throw new HttpRequestException("Synthetic calendar outage");
            var path = request.RequestUri!.AbsolutePath;
            var json = path.EndsWith("index.json", StringComparison.Ordinal)
                ? JsonSerializer.Serialize(new { schema_version = 1, region = "CN", years = years.Select(pair => new
                    { year = pair.Key, revision = 1, files = new Dictionary<string, string>
                        { [$"{pair.Key}.days.json"] = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(pair.Value))) } }) })
                : years[int.Parse(Path.GetFileName(path).Split('.')[0])];
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json) });
        }
    }

    private const string ListUrl = "/api/reports";
    private const string SubmitUrl = "/api/reports/daily";

    private static async Task<ReportsWorkspaceModel> LoadAsync(HttpClient client, CancellationToken token)
    {
        using var response = await client.GetAsync(ListUrl, token);
        response.EnsureSuccessStatusCode();
        return Assert.IsType<ReportsWorkspaceModel>(await response.Content.ReadJsonAsync<ReportsWorkspaceModel>());
    }

    [Fact]
    public async Task OnlyTheAuthorCanEditOrDeleteEvenIfAnotherUserIsAnAdministrator()
    {
        var token = TestContext.Current.CancellationToken;
        var (ownerClient, owner, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var author = ownerClient;
        var workspace = await LoadAsync(author, token);
        author.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);
        var model = new SubmitDailyReportModel(workspace.Today, "初始目标", "初始明日目标");
        using var created = await author.PostAsJsonAsync(SubmitUrl, model, token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var url = $"{SubmitUrl}/{owner.Id}/{model.Date:yyyy-MM-dd}";
        var goals = new EditDailyReportModel("  更新目标  ", "下次跟进");

        var (adminClient, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var other = adminClient;
        var otherWorkspace = await LoadAsync(other, token);
        Assert.Contains(otherWorkspace.DailyReports, report => report.Author.Id == owner.Id && report.Date == model.Date);
        other.DefaultRequestHeaders.Add("X-CSRF-TOKEN", otherWorkspace.RequestToken);
        using var forbiddenEdit = await other.PutAsJsonAsync(url, goals, token);
        using var forbiddenDelete = await other.DeleteAsync(url, token);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenEdit.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenDelete.StatusCode);
        Assert.Equal("初始目标", Assert.Single((await LoadAsync(author, token)).DailyReports,
            report => report.Author.Id == owner.Id).TodayGoal);

        author.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var unsafeEdit = await author.PutAsJsonAsync(url, goals, token);
        using var unsafeDelete = await author.DeleteAsync(url, token);
        Assert.Equal(HttpStatusCode.BadRequest, unsafeEdit.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, unsafeDelete.StatusCode);
        author.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);
        using var empty = await author.PutAsJsonAsync(url, new EditDailyReportModel(" ", null), token);
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        using var edited = await author.PutAsJsonAsync(url, goals, token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        var updated = Assert.IsType<DailyReportModel>(await edited.Content.ReadJsonAsync<DailyReportModel>());
        Assert.Equal("更新目标", updated.TodayGoal);
        Assert.Equal("下次跟进", updated.TomorrowGoal);
        Assert.Equal(updated, Assert.Single((await LoadAsync(other, token)).DailyReports,
            report => report.Author.Id == owner.Id));

        using var removed = await author.DeleteAsync(url, token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        using var removedAgain = await author.DeleteAsync(url, token);
        using var editAfterDelete = await author.PutAsJsonAsync(url, goals, token);
        Assert.Equal(HttpStatusCode.NotFound, removedAgain.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, editAfterDelete.StatusCode);
        Assert.DoesNotContain((await LoadAsync(other, token)).DailyReports, report => report.Author.Id == owner.Id);
    }

    [Fact]
    public async Task WeeklyReportsUseMondayPeriodsAndOnlyAuthorsCanEditOrDelete()
    {
        const string weeklyUrl = "/api/reports/weekly";
        var token = TestContext.Current.CancellationToken;
        var (ownerClient, owner, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var author = ownerClient;
        var workspace = await LoadAsync(author, token);
        var monday = workspace.Today.AddDays(-(((int)workspace.Today.DayOfWeek + 6) % 7));
        var model = new SubmitWeeklyReportModel(monday, "  本周目标  ", null);
        var reportUrl = $"{weeklyUrl}/{owner.Id}/{monday:yyyy-MM-dd}";
        using var anonymous = factory.CreateClient();
        using var unauthorized = await anonymous.PostAsJsonAsync(weeklyUrl, model, token);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
        using var missingToken = await author.PostAsJsonAsync(weeklyUrl, model, token);
        Assert.Equal(HttpStatusCode.BadRequest, missingToken.StatusCode);
        author.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);
        var previous = model with { WeekStart = monday.AddDays(-7) };
        using var withoutNextGoal = await author.PostAsJsonAsync(weeklyUrl, previous, token);
        Assert.Equal(HttpStatusCode.Created, withoutNextGoal.StatusCode);

        foreach (var invalid in new[]
        {
            model with { SourceDate = previous.WeekStart },
            model with { WeekStart = monday.AddDays(-1) },
            model with { WeekStart = monday.AddDays(7) },
            model with { ThisWeekGoal = " ", NextWeekGoal = null },
            model with { NextWeekGoal = new string('x', 4001) }
        })
        {
            using var rejected = await author.PostAsJsonAsync(weeklyUrl, invalid, token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }

        using var daily = await author.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(monday, "独立日报", "明日计划"), token);
        Assert.Equal(HttpStatusCode.Created, daily.StatusCode);
        using var created = await author.PostAsJsonAsync(weeklyUrl, model, token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var report = Assert.IsType<WeeklyReportModel>(await created.Content.ReadJsonAsync<WeeklyReportModel>());
        Assert.Equal(monday, report.WeekStart);
        Assert.Equal(monday.AddDays(6), report.WeekEnd);
        Assert.Equal("本周目标", report.ThisWeekGoal);
        Assert.Equal(owner.Id, report.Author.Id);
        using var duplicate = await author.PostAsJsonAsync(weeklyUrl, model, token);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);

        var (adminClient, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var other = adminClient;
        var otherWorkspace = await LoadAsync(other, token);
        Assert.Contains(report, otherWorkspace.WeeklyReports);
        Assert.Empty((await LoadAsync(anonymous, token)).WeeklyReports);
        other.DefaultRequestHeaders.Add("X-CSRF-TOKEN", otherWorkspace.RequestToken);
        var updatedGoals = new EditWeeklyReportModel("更新目标", "下周计划");
        using var forbiddenEdit = await other.PutAsJsonAsync(reportUrl, updatedGoals, token);
        using var forbiddenDelete = await other.DeleteAsync(reportUrl, token);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenEdit.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenDelete.StatusCode);
        using var emptyEdit = await author.PutAsJsonAsync(reportUrl, new EditWeeklyReportModel(null, " "), token);
        Assert.Equal(HttpStatusCode.BadRequest, emptyEdit.StatusCode);
        using var edited = await author.PutAsJsonAsync(reportUrl, updatedGoals, token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        var updated = Assert.IsType<WeeklyReportModel>(await edited.Content.ReadJsonAsync<WeeklyReportModel>());
        Assert.Equal(report with { ThisWeekGoal = "更新目标", NextWeekGoal = "下周计划" }, updated);
        Assert.Contains(updated, (await LoadAsync(other, token)).WeeklyReports);

        using var removed = await author.DeleteAsync(reportUrl, token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        var afterDelete = await LoadAsync(other, token);
        Assert.DoesNotContain(afterDelete.WeeklyReports, entry => entry.Author.Id == owner.Id);
        Assert.Contains(afterDelete.DailyReports, entry => entry.Author.Id == owner.Id && entry.Date == monday);
    }

    [Fact]
    public async Task DailyReportsRequireLoginAndAntiforgeryAndAreVisibleAfterSubmission()
    {
        var token = TestContext.Current.CancellationToken;
        using var anonymous = factory.CreateClient();
        var preview = await LoadAsync(anonymous, token);
        Assert.Null(preview.UserId);
        Assert.Null(preview.RequestToken);
        Assert.NotEmpty(preview.FollowUp);
        var model = new SubmitDailyReportModel(preview.Today, "  核对进度  ", "回访客户");
        using var unauthorized = await anonymous.PostAsJsonAsync(SubmitUrl, model, token);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);

        var (userClient, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = userClient;
        var workspace = await LoadAsync(client, token);
        Assert.Equal(user.Id, workspace.UserId);
        Assert.DoesNotContain(workspace.DailyReports, report => report.Author.Id == user.Id);
        Assert.Equal(preview.FollowUp, workspace.FollowUp);
        using var missingToken = await client.PostAsJsonAsync(SubmitUrl, model, token);
        Assert.Equal(HttpStatusCode.BadRequest, missingToken.StatusCode);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", workspace.RequestToken);

        foreach (var invalidModel in new[]
        {
            model with { Date = workspace.Today.AddDays(1) },
            model with { TodayGoal = " ", TomorrowGoal = null },
            model with { TodayGoal = new string('x', 4001) }
        })
        {
            using var invalid = await client.PostAsJsonAsync(SubmitUrl, invalidModel, token);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        }

        // The same user and date must only be inserted once, even under concurrent submission.
        var submissions = await Task.WhenAll(Enumerable.Range(0, 2)
            .Select(_ => client.PostAsJsonAsync(SubmitUrl, model, token)));
        try
        {
            var created = Assert.Single(submissions, response => response.StatusCode == HttpStatusCode.Created);
            Assert.Single(submissions, response => response.StatusCode == HttpStatusCode.Conflict);
            var report = Assert.IsType<DailyReportModel>(await created.Content.ReadJsonAsync<DailyReportModel>());
            Assert.Equal(user.Id, report.Author.Id);
            Assert.Equal(model.Date, report.Date);
            Assert.Equal("核对进度", report.TodayGoal);
            Assert.Equal(model.TomorrowGoal, report.TomorrowGoal);
            Assert.Equal(report, Assert.Single((await LoadAsync(client, token)).DailyReports,
                entry => entry.Author.Id == user.Id));
            Assert.Empty((await LoadAsync(anonymous, token)).DailyReports);
        }
        finally
        {
            foreach (var submission in submissions)
                submission.Dispose();
        }
    }
}
