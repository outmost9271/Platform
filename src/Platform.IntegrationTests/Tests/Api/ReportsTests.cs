using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Request.Reports;
using Platform.Web.Utils;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class ReportsTests(WebApplicationTestFactory factory)
{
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
        var model = new SubmitDailyReportModel(workspace.Today, "初始目标", null);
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

        foreach (var invalid in new[]
        {
            model with { WeekStart = monday.AddDays(-1) },
            model with { WeekStart = monday.AddDays(7) },
            model with { ThisWeekGoal = " ", NextWeekGoal = null },
            model with { NextWeekGoal = new string('x', 4001) }
        })
        {
            using var rejected = await author.PostAsJsonAsync(weeklyUrl, invalid, token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }

        using var daily = await author.PostAsJsonAsync(SubmitUrl, new SubmitDailyReportModel(monday, "独立日报", null), token);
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
