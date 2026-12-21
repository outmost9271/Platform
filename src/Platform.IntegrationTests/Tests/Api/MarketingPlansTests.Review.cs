using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class MarketingPlansTests
{
    private sealed record ReviewEnvelope(string RequestToken, PlanReview Review, PlanEvidence? Live);
    private static string ReviewUrl(Guid id) => $"{Url}/{id}/review";
    private static PlanReviewInput ReviewInput(PlanReview review) => new(review.Evidence.Plan.Version, review.EvidenceKey,
        "已核对本期工作和业绩", "前期需求确认不足", "提前安排客户沟通", "本人复盘备注", []);

    private static async Task<ReviewEnvelope> Review(HttpClient client, Guid id)
    {
        var json = await client.GetFromJsonAsync<JsonElement>(ReviewUrl(id), Token);
        Only(json, "requestToken", "review", "live");
        Only(json.GetProperty("review"), "evidence", "evidenceKey", "closedAt", "userId", "userName", "input");
        var result = json.Deserialize<ReviewEnvelope>(IntegrationTestClient.JsonOptions)!;
        Assert.False(string.IsNullOrWhiteSpace(result.RequestToken));
        Assert.Equal(id, result.Review.Evidence.Plan.Id);
        return result;
    }

    private static async Task<PlanReview> ClosePlan(HttpClient client, Guid id, PlanReviewInput input)
    {
        using var response = await client.PostAsJsonAsync(ReviewUrl(id), input, Token);
        Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Token));
        var review = (await response.Content.ReadJsonAsync<PlanReview>())!;
        Assert.NotNull(review.ClosedAt);
        Assert.Equal(input.EvidenceKey, review.EvidenceKey);
        Assert.Equal(input.Summary, review.Input!.Summary);
        Assert.Equal(input.Version, review.Evidence.Plan.Version);
        Assert.Null(review.Evidence.Plan.ClosedAt);
        return review;
    }

    [Fact]
    public async Task AllPeriodsFreezePersonalResultsAndParentAmountButKeepBoardAndReviewComparisonLive()
    {
        const string date = "2024-01-01"; // Monday, also the first day of all three parent periods.
        using var owner = await Login();
        var client = owner.Client;
        var year = await Save(client, NonWeekly("year", date, 500, 100));
        var quarter = await Save(client, NonWeekly("quarter", date, 200, 50));
        var month = await Save(client, NonWeekly("month", date, 100, 20));
        var week = await Save(client, Week with { Date = date });
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        var created = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var won = Project(customer, owner.Id, "归档时赢单", 70, created);
        Complete(won, week.Start, 12.34m);
        db.AddRange(customer, won, Project(customer, owner.Id, "同时创建的第二项", 30, created));
        await db.SaveChangesAsync(Token);

        var closed = new Dictionary<string, PlanReview>();
        foreach (var plan in new[] { week, month, quarter, year })
        {
            var preview = await Review(client, plan.Id);
            Assert.Null(preview.Live);
            Assert.Null(preview.Review.ClosedAt);
            Assert.Null(preview.Review.Input);
            Assert.Equal(owner.Id, preview.Review.UserId);
            Assert.False(string.IsNullOrWhiteSpace(preview.Review.UserName));
            Assert.Equal(preview.Review.EvidenceKey, (await Review(client, plan.Id)).Review.EvidenceKey);
            closed[plan.Kind] = await ClosePlan(client, plan.Id, ReviewInput(preview.Review));
        }

        won.OpportunityAmount = 80;
        var later = Project(customer, owner.Id, "补录赢单", 40, created);
        Complete(later, week.End, 30.01m);
        db.Add(later);
        await db.SaveChangesAsync(Token);
        var entries = (await Entries(client)).Items;
        var board = (await Overview(client, date: date)).Personal;
        foreach (var (kind, summary) in new[] { ("week", board.Week), ("month", board.Month),
            ("quarter", board.Quarter), ("year", board.Year) })
        {
            var archive = closed[kind];
            var entry = Assert.Single(entries, p => p.Kind == kind);
            Assert.Equal(archive.ClosedAt, entry.ClosedAt);
            Assert.Equal(archive.Evidence.Plan.Version, entry.Version);
            Assert.Equal(100m, entry.CompletedAmount);
            Assert.Equal(12.34m, entry.CompletedPerformance);
            var personal = await Get(client, kind, date);
            Assert.Equal(archive.ClosedAt, personal.Plan!.ClosedAt);
            Assert.Equal(archive.Evidence.ParentAmount, personal.ParentAmount);
            Assert.Equal(100m, personal.Plan.Opportunities.Sum(p => p.Amount));
            Assert.Equal(12.34m, personal.Plan.CompletedPerformance);
            var result = await Review(client, entry.Id);
            Assert.Equal(archive.EvidenceKey, result.Review.EvidenceKey);
            Assert.Equal(archive.ClosedAt, result.Review.ClosedAt);
            Assert.Equal(archive.Input!.Note, result.Review.Input!.Note);
            Assert.Equal(100m, result.Review.Evidence.Plan.Opportunities.Sum(p => p.Amount));
            Assert.Equal(150m, result.Live!.Plan.Opportunities.Sum(p => p.Amount));
            Assert.Equal(42.35m, result.Live.Plan.CompletedPerformance);
            Assert.Equal(archive.ClosedAt, summary.ClosedAt);
            Assert.Equal(150m, summary.Metrics!.Opportunities.Amount);
            Assert.Equal(42.35m, summary.Metrics.Performance.Amount);
        }

        var stored = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == year.Id, Token);
        var persisted = JsonSerializer.Deserialize<PlanReview>(stored.ReviewArchive!, JsonSerializerOptions.Web)!;
        Assert.Equal(stored.ClosedAt, persisted.ClosedAt);
        Assert.Equal(closed["year"].ClosedAt, persisted.ClosedAt);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
            persisted.Evidence, JsonSerializerOptions.Web))), persisted.EvidenceKey);
    }

    [Fact]
    public async Task DraftsLeaveReviewEvidenceUnchangedAndWithdrawalOnlyRemovesTheLiveWin()
    {
        using var owner = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        var week = await Save(client, Week);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        var won = Project(customer, owner.Id, "独立报价复盘", 500, new(2024, 12, 1, 0, 0, 0, TimeSpan.Zero));
        Complete(won, week.Start, 12.34m);
        db.AddRange(customer, won);
        await db.SaveChangesAsync(Token);

        var preview = (await Review(client, week.Id)).Review;
        var win = new ReviewWin(won.Id, won.Name, 12.34m, week.Start);
        Assert.Equal(win, Assert.Single(preview.Evidence.Wins));
        AddQuotes(won, Quote(12.34m, "draft"), Quote(55, "draft"));
        await db.SaveChangesAsync(Token);
        var closed = await ClosePlan(client, week.Id, ReviewInput(preview));
        Assert.Equal(win, Assert.Single(closed.Evidence.Wins));

        var content = won.Read();
        WithdrawQuote(content.Quotes.Single(q => q.Status == "approved"));
        won.Write(content);
        await db.SaveChangesAsync(Token);
        var result = await Review(client, week.Id);
        Assert.Equal(win, Assert.Single(result.Review.Evidence.Wins));
        Assert.Equal(12.34m, result.Review.Evidence.Plan.CompletedPerformance);
        Assert.Empty(result.Live!.Wins);
        Assert.Equal(0m, result.Live.Plan.CompletedPerformance);
        Assert.Equal(0m, (await Overview(client)).Personal.Week.Metrics!.Performance.Amount);
    }

    [Fact]
    public async Task ReviewRequiresCurrentProjectAccessOwnerAndAntiforgeryEvenWithTeamReadAccess()
    {
        using var admin = await Login();
        using var owner = await Login(Role.User);
        var client = owner.Client;
        var grant = await Grant(admin.Client, owner.Id, PermissionCatalog.ProjectsAccess);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var group = Group(db, root.Id);
        var user = await db.Users.SingleAsync(u => u.Id == owner.Id, Token);
        user.PrimaryDepartmentId = group.Id;
        user.RealName = "王云";
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(owner);
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        var plan = await Save(client, Week);
        var url = ReviewUrl(plan.Id);
        using var anonymous = factory.CreateClient();
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(url, Token));
        client.DefaultRequestHeaders.Remove(Csrf);
        var preview = await Review(client, plan.Id);
        var input = ReviewInput(preview.Review);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PostAsJsonAsync(url, input, Token));
        client.DefaultRequestHeaders.Add(Csrf, preview.RequestToken);
        var archive = await ClosePlan(client, plan.Id, input);
        Assert.Equal(owner.Id, archive.UserId);
        Assert.Equal(user.RealName, archive.UserName);
        var member = Assert.Single((await Overview(admin.Client, group.Id)).Members);
        Assert.Equal(archive.ClosedAt, member.Week.ClosedAt);
        await Expect(HttpStatusCode.NotFound, admin.Client.GetAsync(url, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{plan.Id}", Week with { Version = plan.Version }, Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(url, input, Token));
    }

    [Fact]
    public async Task ReviewRejectsUnfinishedPeriodsStaleVersionsAndChangedEvidenceEvenWithoutPlanEdits()
    {
        using var owner = await Login();
        var client = owner.Client;
        var today = DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(8));
        var current = await Save(client, NonWeekly("year", $"{today:yyyy-MM-dd}", 0, 0));
        var currentInput = ReviewInput((await Review(client, current.Id)).Review);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(ReviewUrl(current.Id), currentInput, Token));

        await SeedWeekParents(owner);
        var week = await Save(client, Week with { PerformanceGoal = 500 });
        var url = ReviewUrl(week.Id);
        var input = ReviewInput((await Review(client, week.Id)).Review);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, input with { Version = 0 }, Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, input with { EvidenceKey = new string('0', 64) }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input with { Summary = " " }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input with { Reason = "" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input with { Improvement = "" }, Token));
        var parent = (await Get(client, "month", "2024-12-30")).Plan!;
        var edit = NonWeekly("month", "2024-12-30", 100, 0) with { Version = parent.Version };
        var updated = await Save(client, edit, parent.Id);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, input, Token));
        var refreshed = (await Review(client, week.Id)).Review;
        Assert.NotEqual(input.EvidenceKey, refreshed.EvidenceKey);
        Assert.Equal(week.Version, refreshed.Evidence.Plan.Version);
        Assert.Equal(100m, refreshed.Evidence.ParentAmount);
        await ClosePlan(client, week.Id, ReviewInput(refreshed));
        await Save(client, edit with { Version = updated.Version, OpportunityAmount = 200 }, parent.Id);
        Assert.Equal(100m, (await Get(client)).ParentAmount);
        Assert.Equal(200m, (await Review(client, week.Id)).Live!.ParentAmount);
    }

    [Fact]
    public async Task WeeklyReviewPreservesAmountsForPreviousTargetsAndCarriedItems()
    {
        using var owner = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        db.Customers.Add(customer);
        await db.SaveChangesAsync(Token);
        var original = Week with { OpportunityItems = [Opportunity(customer, "续约", 20_000)] };
        var plan = await Save(client, original);
        var edited = await Save(client, original with { Version = plan.Version,
            OpportunityItems = [Opportunity(customer, "续约", 50_000)] }, plan.Id);
        var review = (await Review(client, plan.Id)).Review;
        var previous = Assert.Single(review.Evidence.Revisions!);
        Assert.Equal(20_000m, previous.OpportunityAmount);
        Assert.Contains("20000 元", Assert.Single(previous.Opportunities));
        await ClosePlan(client, plan.Id, ReviewInput(review) with
        {
            Decisions = [new("opportunities", 0, [], "", "carry", "下期确认预算")]
        });
        var archive = (await Review(client, plan.Id)).Review;
        Assert.Equal("carry", Assert.Single(archive.Input!.Decisions).Action);
        Assert.Equal(50_000m, archive.Evidence.Plan.OpportunityAmount);
        Assert.Equal(50_000L, Assert.Single(archive.Evidence.Plan.OpportunityItems).Amount);
        Assert.Equal(edited.OpportunityItems, (await Get(client)).Plan!.OpportunityItems);
        Assert.Equal(50_000m, Assert.Single((await Entries(client)).Items, e => e.Id == plan.Id).OpportunityAmount);
        Assert.Equal(50_000m, (await Overview(client)).Personal.Week.Metrics!.Opportunities.AmountGoal);
    }

    [Fact]
    public async Task UnreportedWeekClosesExactlyOnceWithoutBecomingFilledOrAcceptingStaleFirstFill()
    {
        using var owner = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        using var created = await client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token);
        var entry = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        var url = ReviewUrl(entry.Id);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stale = await db.MarketingPlans.SingleAsync(p => p.Id == entry.Id, Token);
        var customer = Customer();
        db.AddRange(customer, Project(customer, owner.Id, "未填报周期商机", 25, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero)));
        await db.SaveChangesAsync(Token);
        var input = ReviewInput((await Review(client, entry.Id)).Review);
        Assert.Equal(0, input.Version);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input with { Reason = "" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, input with { Improvement = "" }, Token));
        var results = await Task.WhenAll(client.PostAsJsonAsync(url, input, Token), client.PostAsJsonAsync(url, input, Token));
        using var success = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        var archive = (await success.Content.ReadJsonAsync<PlanReview>())!;
        Assert.NotNull(archive.ClosedAt);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{entry.Id}", Week with { Version = 0 }, Token));
        stale.Version = 1;
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Token));
        Assert.Equal(entry with { ClosedAt = archive.ClosedAt }, Assert.Single((await Entries(client)).Items, p => p.Id == entry.Id));
        var plan = (await Get(client)).Plan!;
        Assert.Equal(archive.ClosedAt, plan.ClosedAt);
        Assert.Equal(0, plan.Version);
        Assert.Null(plan.CompletedPerformance);
        Assert.Equal(new MarketingBoardSummary("pending", null, archive.ClosedAt), (await Overview(client)).Personal.Week);
    }

    [Fact]
    public async Task EditAndClosureFromTheSamePlanVersionHaveExactlyOneWinner()
    {
        using var owner = await Login();
        var client = owner.Client;
        var original = NonWeekly("year", "2024-01-01", 0, 0);
        var plan = await Save(client, original);
        var input = ReviewInput((await Review(client, plan.Id)).Review);
        var edit = original with { Version = plan.Version, PerformanceGoal = 25 };
        var results = await Task.WhenAll(client.PutAsJsonAsync($"{Url}/{plan.Id}", edit, Token),
            client.PostAsJsonAsync(ReviewUrl(plan.Id), input, Token));
        using var success = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        var saved = (await Get(client, plan.Kind, original.Date)).Plan!;
        Assert.Equal(success == results[0] ? plan.Version + 1 : plan.Version, saved.Version);
        Assert.Equal(success == results[0] ? 25m : 0m, saved.PerformanceGoal);
        Assert.Equal(success == results[1], saved.ClosedAt != null);
    }

    [Fact]
    public async Task PeriodEndLocksAnOnTimePlanAndKeepsPriorGoalsForTheOwnersReview()
    {
        using var owner = await Login();
        var client = owner.Client;
        var original = NonWeekly("year", "2024-01-01", 200, 100);
        var plan = await Save(client, original);
        Assert.True(plan.LateEntry);
        var updated = await Save(client, original with { Version = plan.Version, PerformanceGoal = 120 }, plan.Id);
        var previous = Assert.Single((await Review(client, plan.Id)).Review.Evidence.Revisions!);
        Assert.Equal(100m, previous.PerformanceGoal);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var entity = await db.MarketingPlans.SingleAsync(p => p.Id == plan.Id, Token);
        entity.CreatedAt = new DateTimeOffset(2024, 1, 1, 1, 0, 0, TimeSpan.Zero);
        await db.SaveChangesAsync(Token);
        var beforeClose = (await Review(client, plan.Id)).Review;
        Assert.False(beforeClose.Evidence.Plan.LateEntry);
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{plan.Id}", original with { Version = updated.Version }, Token));
        await ClosePlan(client, plan.Id, ReviewInput(beforeClose));
    }

    [Fact]
    public async Task DatabaseRequiresPairedClosureAndArchiveAndTotalsOnlyForClosedFilledPlans()
    {
        using var owner = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var plan = new MarketingPlan { UserId = owner.Id, Kind = "week", Start = new(2024, 1, 1) };
        db.Add(plan);
        async Task Reject()
        {
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal("CK_MarketingPlans_Review", Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
        }
        plan.ClosedAt = DateTimeOffset.UtcNow;
        await Reject();
        plan.ClosedAt = null;
        plan.ReviewArchive = "{}";
        await Reject();
        plan.ClosedAt = DateTimeOffset.UtcNow;
        plan.ArchivedAmount = 0;
        await Reject();
        plan.Version = 1;
        await Reject();
    }
}
