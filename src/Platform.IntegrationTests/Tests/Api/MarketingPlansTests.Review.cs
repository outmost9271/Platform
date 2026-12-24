using System.Net;
using System.Net.Http.Json;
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
    private sealed record ReviewEnvelope(string RequestToken, PlanReview Review);
    private static string ReviewUrl(Guid id) => $"{Url}/{id}/review";
    private static PlanReviewInput ReviewInput(PlanReview review, params ReviewDecision[] decisions) =>
        new(review.Evidence.Plan.Version, review.EvidenceKey, decisions);

    private static async Task<ReviewEnvelope> Review(HttpClient client, Guid id)
    {
        var json = await client.GetFromJsonAsync<JsonElement>(ReviewUrl(id), Token);
        Only(json, "requestToken", "review");
        var review = json.GetProperty("review");
        Only(review, "evidence", "evidenceKey", "input");
        Only(review.GetProperty("evidence"), "plan", "deals");
        AssertPlanShape(review.GetProperty("evidence").GetProperty("plan"));
        var input = review.GetProperty("input");
        if (input.ValueKind != JsonValueKind.Null)
        {
            Only(input, "version", "evidenceKey", "decisions");
            foreach (var row in input.GetProperty("decisions").EnumerateArray())
                Only(row, "kind", "index", "projectId", "action", "reason");
        }
        var result = json.Deserialize<ReviewEnvelope>(IntegrationTestClient.JsonOptions)!;
        Assert.False(string.IsNullOrWhiteSpace(result.RequestToken));
        Assert.Equal(id, result.Review.Evidence.Plan.Id);
        return result;
    }

    private static async Task<PlanReview> SaveReview(HttpClient client, Guid id, PlanReviewInput input)
    {
        using var response = await client.PostAsJsonAsync(ReviewUrl(id), input, Token);
        Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Token));
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Only(json, "evidence", "evidenceKey", "input");
        var review = json.Deserialize<PlanReview>(IntegrationTestClient.JsonOptions)!;
        Assert.NotNull(review.Evidence.Plan.ReviewedAt);
        Assert.NotEqual(input.EvidenceKey, review.EvidenceKey);
        Assert.Equal(review.EvidenceKey, review.Input!.EvidenceKey);
        Assert.Equal(input.Decisions, review.Input.Decisions);
        Assert.Equal(input.Version, review.Evidence.Plan.Version);
        return review;
    }

    [Fact]
    public async Task CurrentAndPastPeriodsAllowRepeatedReviewsWithoutFreezingPersonalResults()
    {
        using var owner = await Login();
        var client = owner.Client;
        var current = await Save(client, NonWeekly("year", $"{BeijingToday:yyyy-MM-dd}", 500, 100));
        var first = await SaveReview(client, current.Id, ReviewInput((await Review(client, current.Id)).Review));
        var next = await SaveReview(client, current.Id, first.Input!);
        Assert.True(next.Evidence.Plan.ReviewedAt > first.Evidence.Plan.ReviewedAt);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(ReviewUrl(current.Id), first.Input, Token));

        const string date = "2024-01-01";
        var year = await Save(client, NonWeekly("year", date, 500, 100));
        var quarter = await Save(client, NonWeekly("quarter", date, 200, 50));
        var month = await Save(client, NonWeekly("month", date, 100, 20));
        var week = await Save(client, Week with { Date = date });
        var reviews = new List<PlanReview>();
        foreach (var plan in new[] { week, month, quarter, year })
        {
            var preview = (await Review(client, plan.Id)).Review;
            Assert.Null(preview.Input);
            Assert.Null(preview.Evidence.Plan.ReviewedAt);
            var saved = await SaveReview(client, plan.Id, ReviewInput(preview));
            Assert.Equal(saved.EvidenceKey, (await Review(client, plan.Id)).Review.EvidenceKey);
            reviews.Add(saved);
        }

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        var won = Project(customer, owner.Id, "补录赢单", 70, new(2024, 1, 1, 0, 0, 0, TimeSpan.Zero));
        Complete(won, week.Start, 12.34m);
        db.AddRange(customer, won);
        await db.SaveChangesAsync(Token);
        var entries = (await Entries(client)).Items;
        foreach (var saved in reviews)
        {
            var plan = saved.Evidence.Plan;
            var entry = Assert.Single(entries, e => e.Id == plan.Id);
            Assert.Equal(plan.ReviewedAt, entry.ReviewedAt);
            Assert.Equal(70m, entry.CompletedAmount);
            Assert.Equal(12.34m, entry.CompletedPerformance);
            Assert.Equal(4.34m, entry.CompletedGrossProfit);
            var details = (await Get(client, plan.Kind, date)).Plan!;
            Assert.Equal(won.Id, Assert.Single(details.Opportunities).Id);
            Assert.Equal(12.34m, details.CompletedPerformance);
            Assert.Equal(4.34m, details.CompletedGrossProfit);
            var latest = (await Review(client, plan.Id)).Review;
            Assert.Equal(won.Id, Assert.Single(latest.Evidence.Deals).Id);
            Assert.Equal(12.34m, latest.Evidence.Plan.CompletedPerformance);
            Assert.Equal(plan.GrossProfitGoal, latest.Evidence.Plan.GrossProfitGoal);
            Assert.Equal(4.34m, latest.Evidence.Plan.CompletedGrossProfit);
            Assert.NotEqual(saved.EvidenceKey, latest.EvidenceKey);
            await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(ReviewUrl(plan.Id), saved.Input, Token));
            await SaveReview(client, plan.Id, latest.Input!);
        }
    }

    [Fact]
    public async Task ReviewRequiresCurrentProjectAccessOwnerAndAntiforgeryEvenWithTeamReadAccess()
    {
        using var admin = await Login();
        using var owner = await Login(Role.User);
        var client = owner.Client;
        var grant = await Grant(admin.Client, owner.Id, PermissionCatalog.ProjectsAccess);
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
        var saved = await SaveReview(client, plan.Id, input);
        await Expect(HttpStatusCode.NotFound, admin.Client.GetAsync(url, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PostAsJsonAsync(url, saved.Input, Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(url, saved.Input, Token));
    }

    [Fact]
    public async Task LiveCandidatesAndFollowUpsInvalidateStalePostsAndOnlyObsoleteDecisionsAreCleared()
    {
        using var owner = await Login();
        using var colleague = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        var other = Customer();
        var contact = SourceContact(customer);
        var created = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var deal = Project(customer, owner.Id, "本周新增", 50, created);
        var earlier = Project(customer, owner.Id, "上周项目", 30, created.AddSeconds(-1));
        var team = Project(customer, colleague.Id, "同事商机", 40, created);
        var unrelated = Project(other, owner.Id, "其他客户", 20, created);
        db.AddRange(customer, other, contact, deal, earlier, team, unrelated);
        await db.SaveChangesAsync(Token);
        var plan = await Save(client, Week with
        {
            OpportunityItems = [Opportunity(customer), Opportunity(customer, "续约")],
            Projects = [Promotion(earlier)], Breakthroughs = [Breakthrough(customer, contact)]
        });
        var url = ReviewUrl(plan.Id);
        var preview = (await Review(client, plan.Id)).Review;
        Assert.Equal(new[] { deal.Id, unrelated.Id }.Order(), preview.Evidence.Deals.Select(d => d.Id));
        var match = new ReviewDecision("opportunities", 0, deal.Id, "", "");
        var stop = new ReviewDecision("opportunities", 1, null, "stop", "不再续约");
        var project = new ReviewDecision("projects", 0, null, "", "等待采购");
        var visit = new ReviewDecision("breakthroughs", 0, null, "", "待拜访");
        var input = ReviewInput(preview, match, stop, project, visit);
        foreach (var id in new[] { earlier.Id, team.Id, unrelated.Id })
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url,
                input with { Decisions = [match with { ProjectId = id }, stop, project, visit] }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url,
            input with { Decisions = [match, match with { Index = 1 }, project, visit] }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url,
            new { input.Version, input.EvidenceKey, input.Decisions, summary = "旧字段" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, new
        {
            input.Version, input.EvidenceKey,
            decisions = new object[] { new { match.Kind, match.ProjectId, match.Action, match.Reason }, stop, project, visit }
        }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, new
        {
            input.Version, input.EvidenceKey,
            decisions = new object[] { match, stop, project, new { visit.Kind, visit.Index, visit.ProjectId, visit.Action, visit.Reason, outcome = "other" } }
        }, Token));
        var before = await Completion(client, "personal");
        Assert.Equal(4, before.Length);
        Assert.All(before, item => Assert.False(item.Completed || item.Explained));
        var saved = await SaveReview(client, plan.Id, input);
        var completion = await Completion(client, "personal");
        Assert.Equal(deal.Name, Assert.Single(completion, item => item.Completed).Name);
        Assert.Equal("stop", completion[1].Category);
        Assert.Equal(3, completion.Count(item => item.Explained));
        await RecordBreakthrough(colleague.Client, customer, Week.Date, contact);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, saved.Input, Token));
        var covered = (await Review(client, plan.Id)).Review;
        Assert.Empty(covered.Input!.Decisions[3].Reason);
        Assert.Equal(match, covered.Input.Decisions[0]);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, covered.Input with { Decisions = input.Decisions }, Token));
        deal.OwnerId = colleague.Id;
        await db.SaveChangesAsync(Token);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(url, covered.Input, Token));
        var latest = (await Review(client, plan.Id)).Review;
        var rows = latest.Input!.Decisions;
        Assert.Null(rows[0].ProjectId);
        Assert.Equal(stop, rows[1]);
        Assert.Equal(project, rows[2]);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(url, latest.Input, Token));
        var updated = await Completion(client, "personal");
        Assert.Equal("unmatched", updated[0].Category);
        Assert.False(updated[0].Explained);
        Assert.True(updated[3].Completed);
        Assert.False(updated[3].Explained);
        rows[0] = new("opportunities", 0, null, "adjust", "变更负责人");
        await SaveReview(client, plan.Id, latest.Input);
        Assert.Equal("adjust", (await Completion(client, "personal"))[0].Category);

        await Save(client, NonWeekly("year", "2025-01-01", 50, 20) with
        {
            Projects = [Promotion(earlier)], Breakthroughs = [Breakthrough(customer, contact)]
        });
        var annual = await Completion(client, "personal", "year");
        Assert.Equal(2, annual.Length);
        Assert.Equal("noFollowUp", annual[0].Category);
        Assert.True(annual[1].Completed);
    }

    [Fact]
    public async Task EditingReviewedWorkRetainsOnlyMatchingDecisionsAndRejectsThePreviousVersion()
    {
        using var owner = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        db.Add(customer);
        await db.SaveChangesAsync(Token);
        var original = Week with { OpportunityItems = [Opportunity(customer, "扩容"), Opportunity(customer, "续约")] };
        var plan = await Save(client, original);
        var preview = (await Review(client, plan.Id)).Review;
        var input = ReviewInput(preview, new("opportunities", 1, null, "stop", "不再续约"), new("opportunities", 0, null, "adjust", "预算变更"));
        var saved = await SaveReview(client, plan.Id, input);
        var edit = original with { Version = plan.Version, OpportunityItems = [Opportunity(customer, "续约"), Opportunity(customer, "新项目")] };
        var edited = await Save(client, edit, plan.Id);
        Assert.Null(edited.ReviewedAt);
        var stored = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == plan.Id, Token);
        var previous = JsonSerializer.Deserialize<PlanReview>(stored.ReviewJson!, JsonSerializerOptions.Web)!;
        Assert.Equal(saved.EvidenceKey, previous.EvidenceKey);
        using var revisions = JsonDocument.Parse(stored.Revisions);
        Assert.Equal(plan.Version, Assert.Single(revisions.RootElement.EnumerateArray()).GetProperty("version").GetInt64());
        var latest = (await Review(client, plan.Id)).Review;
        Assert.Equal(edited.Version, latest.Input!.Version);
        Assert.Equal(input.Decisions[0] with { Index = 0 }, latest.Input.Decisions[0]);
        Assert.Empty(latest.Input.Decisions[1].Reason);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(ReviewUrl(plan.Id), saved.Input, Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(ReviewUrl(plan.Id), latest.Input with { Version = plan.Version }, Token));
        latest.Input.Decisions[1] = new("opportunities", 1, null, "adjust", "另约拜访");
        await SaveReview(client, plan.Id, latest.Input);
    }

    [Fact]
    public async Task ConcurrentReviewsHaveOneWinnerAndAStalePlanEditCannotOverwriteIt()
    {
        using var owner = await Login();
        var client = owner.Client;
        var plan = await Save(client, NonWeekly("year", "2024-01-01", 0, 0));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stale = await db.MarketingPlans.SingleAsync(p => p.Id == plan.Id, Token);
        var url = ReviewUrl(plan.Id);
        var input = ReviewInput((await Review(client, plan.Id)).Review);
        var results = await Task.WhenAll(client.PostAsJsonAsync(url, input, Token), client.PostAsJsonAsync(url, input, Token));
        using var success = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        var saved = (await success.Content.ReadJsonAsync<PlanReview>())!;
        stale.Version++;
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => db.SaveChangesAsync(Token));
        Assert.Equal(saved.EvidenceKey, (await Review(client, plan.Id)).Review.EvidenceKey);
        await SaveReview(client, plan.Id, saved.Input!);
    }

    [Fact]
    public async Task AllFourEmptyPeriodKindsAreValidButCannotStoreReviewsUntilPlanned()
    {
        using var owner = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var plans = new[] { "year", "quarter", "month", "week" }.Select(kind =>
            new MarketingPlan { UserId = owner.Id, Kind = kind, Start = new(2024, 1, 1) }).ToArray();
        db.MarketingPlans.AddRange(plans);
        await db.SaveChangesAsync(Token);
        foreach (var plan in plans)
        {
            var preview = (await Review(owner.Client, plan.Id)).Review;
            Assert.Equal(0, preview.Evidence.Plan.Version);
            Assert.Null(preview.Input);
            await Expect(HttpStatusCode.BadRequest, owner.Client.PostAsJsonAsync(ReviewUrl(plan.Id), ReviewInput(preview), Token));
        }

        async Task Reject(string constraint)
        {
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
        }
        var year = plans[0];
        year.PerformanceGoal = 1;
        await Reject("CK_MarketingPlans_Goals");
        year.PerformanceGoal = 0;
        year.ReviewJson = "{}";
        await Reject("CK_MarketingPlans_Review");
        year.ReviewJson = null;
        year.Version = 1;
        year.GrossProfitGoal = 1;
        year.ReviewedAt = DateTimeOffset.UtcNow;
        await Reject("CK_MarketingPlans_Review");
    }
}
