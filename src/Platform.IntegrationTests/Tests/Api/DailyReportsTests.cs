using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.DailyReports;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class DailyReportsTests(WebApplicationTestFactory factory)
{
    private const string Url = "/api/daily-reports";
    private const string Csrf = "X-CSRF-TOKEN";
    private static readonly DateOnly Day = new(2024, 1, 1);
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
    private static DailyReportInput Submit(Guid id) => new(id, Day, 0, "", "完成拜访", "确认需求", true);
    private sealed record Person(Guid Id, string Name);
    private sealed record Marker(DateOnly Date, bool Submitted);
    private sealed record Report(long Version, string OtherWork, string Review, string Tomorrow, DateTimeOffset? SubmittedAt, DateTimeOffset UpdatedAt);
    private sealed record Page(DateOnly Today, DateOnly Date, Guid SelfId, Guid UserId, Person[] Users, Marker[] Days,
        Report? Report, DailyReportFollowUp[] FollowUps, bool CanEdit, string RequestToken);
    private sealed record Saved(Report Report, bool CanEdit, DailyReportFollowUp[] FollowUps, DateOnly Today);
    private sealed record Session(HttpClient Client, Guid Id) : IDisposable
    {
        public void Dispose() => Client.Dispose();
    }

    private async Task<Session> Login(Role role = Role.User)
    {
        var (client, actor, _) = await IntegrationTestClient.CreateUserClientAsync(factory, role);
        var page = await Get(client);
        Assert.Equal(actor.Id, page.SelfId);
        Assert.Equal(actor.Id, page.UserId);
        Assert.Contains(page.Users, u => u.Id == actor.Id && u.Name == actor.UserName);
        Assert.True(page.CanEdit);
        Assert.Null(page.Report);
        Assert.Empty(page.Days);
        client.DefaultRequestHeaders.Add(Csrf, page.RequestToken);
        return new(client, actor.Id);
    }

    private static string Query(DateOnly date, Guid? userId = null, bool editing = false) =>
        $"{Url}?date={date:O}&editing={editing}" + (userId == null ? "" : $"&userId={userId}");

    private static async Task<Page> Get(HttpClient client, DateOnly? date = null, Guid? userId = null, bool editing = false) =>
        (await client.GetFromJsonAsync<Page>(Query(date ?? Day, userId, editing), IntegrationTestClient.JsonOptions, Token))!;

    private static async Task<Saved> Save(HttpClient client, DailyReportInput input)
    {
        using var response = await client.PutAsJsonAsync(Url, input, Token);
        Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Token));
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        var report = json.GetProperty("report");
        Assert.Equal(JsonValueKind.String, report.GetProperty("updatedAt").ValueKind);
        Assert.Equal(input.Submit ? JsonValueKind.String : JsonValueKind.Null, report.GetProperty("submittedAt").ValueKind);
        var saved = json.Deserialize<Saved>(IntegrationTestClient.JsonOptions)!;
        Assert.True(saved.CanEdit);
        Assert.Equal(input.Version + 1, saved.Report.Version);
        Assert.Equal(saved.Today, DateOnly.FromDateTime(saved.Report.UpdatedAt.UtcDateTime.AddHours(8)));
        return saved;
    }

    private static async Task Expect(HttpStatusCode expected, Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task RequiresLoginAntiforgeryValidBusinessDatesAndPlainText()
    {
        using var owner = await Login();
        var client = owner.Client;
        var input = Submit(owner.Id);
        using var anonymous = factory.CreateClient();
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(Query(Day), Token));
        await Expect(HttpStatusCode.Unauthorized, anonymous.PutAsJsonAsync(Url, input, Token));
        var future = Today.AddDays(2);
        foreach (var date in new[] { "2024-02-31", "2024-1-1", "0001-01-01", future.ToString("O") })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync($"{Url}?date={date}", Token));
        var limit = new string('字', 4000);
        var draft = input with { Submit = false };
        object[] invalid =
        [
            draft with { Date = future }, input with { Date = future }, input with { Date = DateOnly.MinValue },
            input with { Version = -1 }, new { input.UserId, input.Date, input.Submit, input.Review, input.Tomorrow },
            new { input.UserId, input.Date, input.Version, input.Submit, input.Review, input.Tomorrow, submittedAt = DateTimeOffset.UtcNow },
            new { input.UserId, input.Date, input.Version, input.Submit, input.Review, input.Tomorrow, followUps = Array.Empty<object>() },
            draft with { OtherWork = limit + "字" }, draft with { Review = limit + "字" }, input with { Tomorrow = limit + "字" },
            draft with { OtherWork = "空\0字符" }, input with { Review = "\n \t" }, input with { Tomorrow = "　" }
        ];
        foreach (var body in invalid) await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(Url, body, Token));
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync(Url, input with { Version = 1 }, Token));
        Assert.Empty((await Get(client)).Days);
        var saved = await Save(client, input with { Date = Today, OtherWork = limit, Review = "  复盘\n内容  ", Tomorrow = "  目标  " });
        Assert.Equal(limit, saved.Report.OtherWork);
        Assert.Equal("复盘\n内容", saved.Report.Review);
        Assert.Equal("目标", saved.Report.Tomorrow);
        client.DefaultRequestHeaders.Remove(Csrf);
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(Url, input, Token));
    }

    [Fact]
    public async Task DraftsAndUnsubmittedWorkArePrivateEvenFromAdminsAndCalendarSpansAllMonths()
    {
        using var owner = await Login();
        using var admin = await Login(Role.Admin);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Users.Where(u => u.Id == owner.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.RealName, "程敏"), Token);
        var customer = new Customer { FullName = $"日报客户{Guid.NewGuid():N}" };
        db.AddRange(customer, Source(customer, owner.Id, Day));
        await db.SaveChangesAsync(Token);
        var draft = Submit(owner.Id) with { Submit = false, OtherWork = "内部草稿", Review = null, Tomorrow = "" };
        var saved = await Save(owner.Client, draft);
        Assert.Empty(saved.FollowUps);
        Assert.Single((await Get(owner.Client)).FollowUps);
        Assert.DoesNotContain((await Get(admin.Client)).Users, u => u.Id == owner.Id);
        foreach (var id in new[] { owner.Id, Guid.NewGuid() })
        {
            await Expect(HttpStatusCode.NotFound, admin.Client.GetAsync(Query(Day, id, true), Token));
            await Expect(HttpStatusCode.Forbidden, admin.Client.PutAsJsonAsync(Url, draft with { UserId = id, Version = 1 }, Token));
        }

        var otherMonth = Day.AddDays(-1);
        var submitted = await Save(owner.Client, Submit(owner.Id) with { Date = otherMonth });
        var mine = await Get(owner.Client);
        Assert.Equal(saved.Report, mine.Report);
        Assert.Equal([new Marker(otherMonth, true), new Marker(Day, false)], mine.Days);
        var hidden = await Get(admin.Client, Day, owner.Id, true);
        Assert.Equal(owner.Id, hidden.UserId);
        Assert.Equal(admin.Id, hidden.SelfId);
        Assert.Equal("程敏", Assert.Single(hidden.Users, u => u.Id == owner.Id).Name);
        Assert.Equal(new Marker(otherMonth, true), Assert.Single(hidden.Days));
        Assert.Null(hidden.Report);
        Assert.Empty(hidden.FollowUps);
        Assert.False(hidden.CanEdit);
        await Expect(HttpStatusCode.Forbidden, admin.Client.PutAsJsonAsync(Url, Submit(owner.Id) with { Date = otherMonth, Version = 1 }, Token));
        await Save(admin.Client, Submit(admin.Id));
        Assert.Equal(saved.Report, (await Get(owner.Client)).Report);

        Assert.Equal(1, await db.Users.Where(u => u.Id == owner.Id).ExecuteDeleteAsync(Token));
        var archive = await Get(admin.Client, otherMonth, owner.Id);
        Assert.Equal("程敏", Assert.Single(archive.Users, u => u.Id == owner.Id).Name);
        Assert.Equal(submitted.Report, archive.Report);
    }

    private static CustomerFollowUp Source(Customer customer, Guid id, DateOnly date) => new()
    {
        CustomerId = customer.Id, Date = date, FollowUpType = CustomerFollowUp.OpportunitySource,
        AuthorId = id, AuthorName = "程敏", ContactIds = [Guid.NewGuid()], ContactNames = ["采购"],
        ChannelIds = [Guid.NewGuid()], ChannelNames = ["保密渠道"], ChannelContactIds = [Guid.NewGuid()],
        ChannelContactNames = ["渠道经理"], Content = "确认项目来源"
    };

    [Fact]
    public async Task SubmissionFreezesSourcesAndOnlyOwnerEditingRefreshesThemWithViewerSpecificChannelAccess()
    {
        using var owner = await Login();
        using var admin = await Login(Role.Admin);
        using var reader = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = new Customer { FullName = $"汇报客户{Guid.NewGuid():N}" };
        var source = Source(customer, owner.Id, Day);
        var project = new SalesProject
        {
            CustomerId = customer.Id, Name = "验收项目", OwnerId = owner.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["采购"],
            ProjectStatus = "committed", ProjectType = "initialContact", OpportunityAmount = 10000, EstimatedGrossProfit = 2500,
            CreatedAt = new DateTimeOffset(2023, 12, 30, 0, 0, 0, TimeSpan.Zero), ExpectedSigningDate = Day.AddMonths(1)
        };
        var content = project.Read();
        content.FollowUps.Add(new(Guid.NewGuid(), Day, "确认项目需求", "安排演示", owner.Id, "程敏", DateTimeOffset.UtcNow,
            [new(project.ContactIds[0], "采购")], []));
        project.Write(content);
        db.AddRange(customer, project, source, Source(customer, reader.Id, Day), Source(customer, owner.Id, Day.AddDays(-1)));
        await db.SaveChangesAsync(Token);
        var live = (await Get(owner.Client)).FollowUps;
        Assert.Equal(2, live.Length);
        Assert.Contains(live, f => f.ProjectId == project.Id && f.Content == "确认项目需求");
        Assert.Empty(Assert.Single(live, f => f.Id == source.Id).Channels);
        await Save(owner.Client, Submit(owner.Id) with { Submit = false });
        var submitted = await Save(owner.Client, Submit(owner.Id) with { Version = 1 });
        Assert.Equal(2, submitted.FollowUps.Length);
        Assert.All(submitted.FollowUps, f => Assert.Empty(f.Channels));
        source.Content = "新补充的客户情况";
        await db.SaveChangesAsync(Token);

        var frozen = await Get(admin.Client, Day, owner.Id, true);
        Assert.False(frozen.CanEdit);
        var original = Assert.Single(frozen.FollowUps, f => f.Id == source.Id);
        Assert.Equal("确认项目来源", original.Content);
        Assert.Contains(original.Channels, channel => channel.Contains("保密渠道"));
        var restricted = await Get(reader.Client, Day, owner.Id, true);
        Assert.Equal(original.Content, Assert.Single(restricted.FollowUps, f => f.Id == source.Id).Content);
        Assert.All(restricted.FollowUps, f => Assert.Empty(f.Channels));
        Assert.Equal(original.Content, Assert.Single((await Get(owner.Client)).FollowUps, f => f.Id == source.Id).Content);
        var preview = await Get(owner.Client, editing: true);
        Assert.Equal(source.Content, Assert.Single(preview.FollowUps, f => f.Id == source.Id).Content);
        Assert.All(preview.FollowUps, f => Assert.Empty(f.Channels));
        var edit = Submit(owner.Id) with { Version = 2, Review = "修订复盘" };
        await Expect(HttpStatusCode.Conflict, owner.Client.PutAsJsonAsync(Url, edit with { Submit = false }, Token));
        var updated = await Save(owner.Client, edit);
        Assert.NotNull(submitted.Report.SubmittedAt);
        Assert.Equal(submitted.Report.SubmittedAt, updated.Report.SubmittedAt);
        Assert.Equal(source.Content, Assert.Single((await Get(reader.Client, Day, owner.Id)).FollowUps, f => f.Id == source.Id).Content);
    }

    [Fact]
    public async Task FirstSubmissionLocksAfterTheNextBeijingDateRegardlessOfReportDateOrLatestEdit()
    {
        using var owner = await Login();
        var yesterday = Today.AddDays(-1);
        var midnight = new DateTimeOffset(yesterday.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(8)).ToUniversalTime();
        var expired = Day.AddDays(-1);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = new Customer { FullName = $"时限客户{Guid.NewGuid():N}" };
        db.AddRange(customer, Source(customer, owner.Id, expired),
            new DailyReport { UserId = owner.Id, Date = Day, Review = "复盘", Tomorrow = "目标", SubmittedAt = midnight },
            new DailyReport { UserId = owner.Id, Date = expired, Review = "复盘", Tomorrow = "目标", SubmittedAt = midnight.AddMilliseconds(-1), UpdatedAt = midnight });
        await db.SaveChangesAsync(Token);
        Assert.True((await Get(owner.Client)).CanEdit);
        var edit = Submit(owner.Id) with { Version = 1 };
        Assert.Equal(midnight, (await Save(owner.Client, edit)).Report.SubmittedAt);
        var locked = await Get(owner.Client, expired, editing: true);
        Assert.False(locked.CanEdit);
        Assert.Empty(locked.FollowUps);
        using var response = await owner.Client.PutAsJsonAsync(Url, edit with { Date = expired }, Token);
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Contains("超过修改期限", (await response.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("message").GetString());
        Assert.Equal(locked.Report, (await Get(owner.Client, expired)).Report);
    }

    [Fact]
    public async Task ConcurrentCreatesAndEditsHaveOneWinnerAndDatabaseRejectsInvalidRecords()
    {
        using var owner = await Login();
        var input = Submit(owner.Id);
        foreach (var version in new long[] { 0, 1 })
        {
            var writes = await Task.WhenAll(owner.Client.PutAsJsonAsync(Url, input with { Version = version, Review = "甲" }, Token),
                owner.Client.PutAsJsonAsync(Url, input with { Version = version, Review = "乙" }, Token));
            using var success = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
            using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
            var winner = (await success.Content.ReadJsonAsync<Saved>())!.Report;
            Assert.Equal(version + 1, winner.Version);
            Assert.Equal(winner, (await Get(owner.Client)).Report);
        }

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        async Task Rejected(DailyReport invalid, string constraint)
        {
            invalid.UserId = owner.Id;
            db.DailyReports.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await Rejected(new() { Date = Day }, "IX_DailyReports_UserId_Date");
        await Rejected(new() { Date = Day.AddDays(-1), Version = 0 }, "CK_DailyReports_Version");
        await Rejected(new() { Date = Today.AddDays(2) }, "CK_DailyReports_Date");
        await Rejected(new() { Date = Day.AddDays(-1), SubmittedAt = DateTimeOffset.UtcNow, Review = "复盘", Tomorrow = "\t" }, "CK_DailyReports_Submission");
    }
}
