using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed partial class MarketingPlansTests(WebApplicationTestFactory factory)
{
    private const string Url = "/api/marketing-plans";
    private const string EntriesUrl = Url + "/entries";
    private const string Csrf = "X-CSRF-TOKEN";
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static MarketingPlanInput Week => new("week", "2025-01-01", 0, 0, [], [], []);
    private sealed record Envelope(string RequestToken, MarketingPlanModel? Plan, decimal? ParentAmount);
    private sealed record Session(HttpClient Client, Guid Id) : IDisposable
    {
        public void Dispose() => Client.Dispose();
    }

    private static async Task<Envelope> Get(HttpClient client, string kind = "week", string date = "2025-01-01") =>
        (await client.GetFromJsonAsync<Envelope>($"{Url}?kind={kind}&date={date}", Token))!;

    private static void Only(JsonElement element, params string[] names) =>
        Assert.Equal(names.Order(), element.EnumerateObject().Select(p => p.Name).Order());

    private static MarketingPlanEntry ReadEntry(JsonElement item)
    {
        Only(item, "id", "kind", "start", "end", "version", "opportunityCount", "opportunityAmount", "completedAmount");
        var version = item.GetProperty("version").GetInt64();
        var completed = item.GetProperty("completedAmount");
        Assert.Equal(version == 0 ? JsonValueKind.Null : JsonValueKind.Number, completed.ValueKind);
        return new(item.GetProperty("id").GetGuid(), item.GetProperty("kind").GetString()!,
            item.GetProperty("start").Deserialize<DateOnly>(), item.GetProperty("end").Deserialize<DateOnly>(),
            version, item.GetProperty("opportunityCount").GetInt32(), item.GetProperty("opportunityAmount").GetDecimal(),
            completed.Deserialize<decimal?>());
    }

    private static async Task<(string RequestToken, MarketingPlanEntry[] Items)> Entries(HttpClient client)
    {
        var result = await client.GetFromJsonAsync<JsonElement>(EntriesUrl, Token);
        Only(result, "requestToken", "items");
        return (result.GetProperty("requestToken").GetString()!, result.GetProperty("items").EnumerateArray().Select(ReadEntry).ToArray());
    }

    private async Task<Session> Login(Role role = Role.Admin)
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, role);
        if (role == Role.Admin) client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        return new(client, user.Id);
    }

    // The default test week spans New Year, but its entire parent chain belongs to December 2024.
    private async Task SeedWeekParents(params Session[] owners)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        foreach (var owner in owners)
            foreach (var (kind, month) in new[] { ("year", 1), ("quarter", 10), ("month", 12) })
                db.MarketingPlans.Add(new() { UserId = owner.Id, Kind = kind, Start = new(2024, month, 1), Version = 1 });
        await db.SaveChangesAsync(Token);
    }

    private static async Task<MarketingPlanModel> Save(HttpClient client, object input, Guid? id = null)
    {
        using var response = id == null ? await client.PostAsJsonAsync(Url, input, Token) :
            await client.PutAsJsonAsync($"{Url}/{id}", input, Token);
        Assert.True(response.StatusCode == (id == null ? HttpStatusCode.Created : HttpStatusCode.OK),
            $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Token)}");
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        foreach (var project in json.GetProperty("projects").EnumerateArray())
            Only(project, "id", "name", "followUpDate");
        return json.Deserialize<MarketingPlanModel>(JsonSerializerOptions.Web)!;
    }

    private static async Task<MarketingPlanModel> CreateJanuary(HttpClient client, decimal opportunityAmount)
    {
        foreach (var kind in new[] { "year", "quarter" })
            await Save(client, new { kind, date = "2025-01-01", opportunityAmount });
        return await Save(client, new { kind = "month", date = "2025-01-31", opportunityAmount });
    }

    private static async Task MissingParent(Task<HttpResponseMessage> request, string expected)
    {
        using var response = await request;
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Contains(expected, json.GetProperty("message").GetString());
    }

    private static async Task Expect(HttpStatusCode expected, Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.Equal(expected, response.StatusCode);
    }

    private static Customer Customer() => new() { FullName = $"市场计划客户{Guid.NewGuid():N}" };
    private static Channel Channel() => new() { FullName = $"渠道{Guid.NewGuid():N}", ChannelType = "Core" };
    private static SalesProject Project(Customer customer, Guid owner, string name, decimal amount, DateTimeOffset created) =>
        new() { CustomerId = customer.Id, OwnerId = owner, Name = name, OpportunityAmount = amount, CreatedAt = created };

    [Fact]
    public async Task EmptyEntriesRequireProjectAccessAndOnlyOneFirstFillCanSaveExplicitZeroGoals()
    {
        using var anonymous = factory.CreateClient();
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(EntriesUrl, Token));
        using var admin = await Login();
        using var sales = await Login(Role.User);
        var client = sales.Client;
        var input = new { Week.Kind, Week.Date };
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(EntriesUrl, Token));
        var grant = await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        var (requestToken, items) = await Entries(client);
        Assert.Empty(items);
        await SeedWeekParents(sales);
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, input, Token));
        client.DefaultRequestHeaders.Add(Csrf, requestToken);

        var creates = await Task.WhenAll(client.PostAsJsonAsync(EntriesUrl, input, Token),
            client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date = "2025-01-05" }, Token));
        using var created = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Created);
        using var duplicate = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Conflict);
        var entry = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        Assert.Equal(new MarketingPlanEntry(entry.Id, "week", new(2024, 12, 30), new(2025, 1, 5), 0, 0, 0, null), entry);
        Assert.Equal(entry, Assert.Single((await Entries(client)).Items, p => p.Kind == "week"));
        Assert.Empty((await Entries(admin.Client)).Items);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, Week, Token));
        var plan = (await Get(client)).Plan!;
        Assert.Equal(entry.Id, plan.Id);
        Assert.Equal(0, plan.Version);
        Assert.Empty(plan.Projects);
        Assert.Empty(plan.Channels);
        Assert.Empty(plan.Tasks);

        var url = $"{Url}/{entry.Id}";
        var fill = Week with { Version = 0 };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PutAsJsonAsync(url, fill, Token));
        var edits = await Task.WhenAll(client.PutAsJsonAsync(url, fill, Token), client.PutAsJsonAsync(url, fill, Token));
        using var updated = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal(1, (await updated.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!.Version);
        Assert.Equal(entry with { Version = 1, CompletedAmount = 0m },
            Assert.Single((await Entries(client)).Items, p => p.Kind == "week"));

        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(EntriesUrl, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(EntriesUrl, input, Token));
    }

    [Fact]
    public async Task EntriesSumEachFullPeriodIndependentlyAndOrderByStartThenKindDescending()
    {
        using var sales = await Login();
        var client = sales.Client;
        var customer = Customer();
        // February and Q2 have no plans, but their projects still count toward the enclosing periods.
        var midnight = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.FromHours(8));
        SalesProject At(string name, decimal amount, DateTimeOffset time) =>
            Project(customer, sales.Id, name, amount, time.ToUniversalTime());
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, At("上年末", 32, midnight.AddTicks(-10)), At("待填写周", 1.01m, midnight),
            At("第二周", 2.02m, midnight.AddDays(7)), At("二月", 4.04m, midnight.AddMonths(1)),
            At("第二季度", 8.08m, midnight.AddMonths(3)), At("下年初", 16, midnight.AddYears(1)));
        await db.SaveChangesAsync(Token);

        const string date = "2024-01-07";
        var year = await Save(client, new { kind = "year", date, opportunityAmount = 100 });
        var quarter = await Save(client, new { kind = "quarter", date, opportunityAmount = 30 });
        var month = await Save(client, new { kind = "month", date, opportunityAmount = 10 });
        using var created = await client.PostAsJsonAsync(EntriesUrl, new { kind = "week", date }, Token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var week = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        var start = new DateOnly(2024, 1, 1);
        Assert.Equal(new MarketingPlanEntry(week.Id, "week", start, new(2024, 1, 7), 0, 0, 0, null), week);
        var latest = await Save(client, Week with { Date = "2024-01-08", OpportunityCount = 3, OpportunityAmount = 12.34m,
            Tasks = [new("拜访", true)] });
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date = "2024-01-14" }, Token));
        Assert.Equal([new MarketingPlanEntry(latest.Id, "week", latest.Start, latest.End, 1, 3, 12.34m, 2.02m),
            new MarketingPlanEntry(year.Id, "year", start, new(2024, 12, 31), 1, 0, 100, 15.15m),
            week,
            new MarketingPlanEntry(quarter.Id, "quarter", start, new(2024, 3, 31), 1, 0, 30, 7.07m),
            new MarketingPlanEntry(month.Id, "month", start, new(2024, 1, 31), 1, 0, 10, 3.03m)], (await Entries(client)).Items);
    }

    [Fact]
    public async Task BothCreateRoutesRequireTheOwnersExactHierarchyAndParentAmountFollowsMonday()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        await SeedWeekParents(other);
        await CreateJanuary(client, 500);
        var entry = new { kind = "week", date = "2025-01-05" };
        var quarter = new { kind = "quarter", date = "2024-11-15", opportunityAmount = 9999999999.99m };
        var month = new { kind = "month", date = "2024-12-31", opportunityAmount = 12.34m };
        Assert.Null((await Get(client)).ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, quarter, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "年计划（2024 年）");

        var year = await Save(client, new { kind = "year", date = "2024-02-29", opportunityAmount = 0 });
        Assert.Equal(new DateOnly(2024, 1, 1), year.Start);
        Assert.Equal(new DateOnly(2024, 12, 31), year.End);
        var raw = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind=year&date=2024-12-31", Token);
        Only(raw, "requestToken", "plan", "parentAmount");
        Assert.Equal(JsonValueKind.Null, raw.GetProperty("parentAmount").ValueKind);
        var preview = await Get(client, quarter.kind, quarter.date);
        Assert.Null(preview.Plan);
        Assert.Equal(0m, preview.ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, month, Token), "季度计划（2024 年第 4 季度）");
        var q4 = await Save(client, quarter);
        Assert.Equal(new DateOnly(2024, 10, 1), q4.Start);
        Assert.Equal(year.End, q4.End);
        Assert.Equal(quarter.opportunityAmount, (await Get(client, month.kind, month.date)).ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "月计划（2024 年 12 月）");
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "月计划（2024 年 12 月）");
        var december = await Save(client, month);
        Assert.Equal(month.opportunityAmount, (await Get(client, date: entry.date)).ParentAmount);
        await Save(client, Week);
        Assert.Equal(month.opportunityAmount, (await Get(client)).ParentAmount);
        Assert.Equal(500m, (await Get(client, date: "2025-01-06")).ParentAmount);

        var update = new { month.kind, date = "2024-12-01", opportunityAmount = 0, december.Version };
        var edited = await Save(client, update, december.Id);
        Assert.Equal(2, edited.Version);
        Assert.Equal(0m, (await Get(client)).ParentAmount);
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, quarter, Token));
        await Expect(HttpStatusCode.NotFound, other.Client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
    }

    [Fact]
    public async Task AmountOnlyPlansRejectExtraGoalsInvalidMoneyAndMissingEditVersions()
    {
        using var sales = await Login();
        var client = sales.Client;
        const string date = "2025-07-01";
        foreach (var kind in new[] { "year", "quarter", "month" })
        {
            object[] invalid =
            [
                new { kind, date }, new { kind, date, opportunityAmount = (decimal?)null },
                new { kind, date, opportunityAmount = "1" }, new { kind, date, opportunityAmount = -0.01m },
                new { kind, date, opportunityAmount = 0.001m }, new { kind, date, opportunityAmount = 10000000000m },
                new { kind, date, opportunityAmount = 1, opportunityCount = 0 },
                new { kind, date, opportunityAmount = 1, opportunityCount = 10 },
                new { kind, date, opportunityAmount = 1, projectIds = new[] { Guid.NewGuid() } },
                new { kind, date, opportunityAmount = 1, channelIds = new[] { Guid.NewGuid() } },
                new { kind, date, opportunityAmount = 1, tasks = new[] { new MarketingTask("不允许夹带", false) } },
                new { kind, date, opportunityAmount = 1, ratio = 50 },
                new { kind, date, opportunityAmount = 1, completedAmount = 5 }
            ];
            foreach (var body in invalid) await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, new { kind, date }, Token));
            var input = new { kind, date, opportunityAmount = 0.01m };
            var plan = await Save(client, input);
            Assert.Equal(1, plan.Version);
            Assert.Equal(0.01m, plan.OpportunityAmount);
            var url = $"{Url}/{plan.Id}";
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input, Token));
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url,
                new { kind, date, opportunityAmount = 2, plan.Version, opportunityCount = 1 }, Token));
            Assert.Equal(plan.Version, (await Get(client, kind, date)).Plan!.Version);
        }
    }

    [Fact]
    public async Task OrphanMonthsRemainEditableButCannotUnlockWeeksAndNeverExposeOrEraseLegacyWork()
    {
        using var sales = await Login();
        var client = sales.Client;
        var legacy = new MarketingPlan
        {
            UserId = sales.Id, Kind = "month", Start = new(2024, 12, 1), Version = 2, OpportunityCount = 9, OpportunityAmount = 25,
            Content = $$"""
                {"projects":[{"id":"{{Guid.NewGuid()}}"}],"channels":[{"id":"{{Guid.NewGuid()}}","name":"旧渠道"}],
                 "tasks":[{"title":"旧任务","completed":true}]}
                """
        };
        var pending = new MarketingPlan { UserId = sales.Id, Kind = "month", Start = new(2025, 1, 1) };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(legacy, pending);
        await db.SaveChangesAsync(Token);

        const string date = "2024-12-15";
        var view = await Get(client, "month", date);
        Assert.Null(view.ParentAmount);
        Assert.Equal(25m, (await Get(client)).ParentAmount);
        Assert.Null((await Get(client, date: "2025-01-06")).ParentAmount);
        var entries = (await Entries(client)).Items;
        var legacyEntry = Assert.Single(entries, p => p.Id == legacy.Id);
        Assert.Equal(0, legacyEntry.OpportunityCount);
        Assert.Equal(0m, legacyEntry.CompletedAmount);
        Assert.Null(Assert.Single(entries, p => p.Id == pending.Id).CompletedAmount);
        var edited = await Save(client, new { kind = "month", date, opportunityAmount = 12.34m, legacy.Version }, legacy.Id);
        foreach (var plan in new[] { view.Plan!, edited })
        {
            Assert.Equal(0, plan.OpportunityCount);
            Assert.Empty(plan.Projects);
            Assert.Empty(plan.Channels);
            Assert.Empty(plan.Tasks);
        }
        var stored = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == legacy.Id, Token);
        Assert.Equal(legacy.Content, stored.Content);
        Assert.Equal(legacy.OpportunityCount, stored.OpportunityCount);
        Assert.Equal(12.34m, stored.OpportunityAmount);
        Assert.Equal(new MarketingBoardMetrics(new(0, 0, 0, 12.34m), new(0, 0), new(0, 0), new(0, 0)),
            Assert.Single((await Board(client, "personal", "month", date)).Items).Metrics);
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(
            $"{DetailsUrl}?kind=month&date={date}&scope=personal&dimension=execution", Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, new { kind = "month", date, opportunityAmount = 1 }, Token));

        var entry = new { Week.Kind, Week.Date };
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "年计划");
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "年计划");
        await Save(client, new { kind = "year", date, opportunityAmount = 100 });
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "季度计划");
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "季度计划");
        await Save(client, new { kind = "quarter", date, opportunityAmount = 50 });
        await Expect(HttpStatusCode.Created, client.PostAsJsonAsync(EntriesUrl, entry, Token));
        var filled = await Save(client, new { kind = "month", date = "2025-01-05", opportunityAmount = 0, pending.Version }, pending.Id);
        Assert.Equal(1, filled.Version);
        Assert.Equal(0m, (await Get(client, date: "2025-01-06")).ParentAmount);
    }

    [Fact]
    public async Task OpportunitiesUseChinaMidnightsCurrentOwnerAndAmountIncludingConvertedAndCompletedProjects()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        var start = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(7);
        var customer = Customer();
        var lead = new SalesLead { CustomerId = customer.Id, OwnerId = other.Id, Name = "线索" };
        var converted = Project(customer, sales.Id, "线索转入", 12.34m, start);
        converted.LeadId = lead.Id;
        var closed = Project(customer, sales.Id, "已完结", 9999999999.99m, until.AddTicks(-10));
        closed.Stage = 6;
        closed.Result = "won";
        closed.CompletedDate = new(2025, 1, 5);
        var before = Project(customer, sales.Id, "上周日", 1, start.AddTicks(-10));
        var after = Project(customer, sales.Id, "下周一", 2, until);
        var team = Project(customer, other.Id, "同事项目", 3, start);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, lead, converted, closed, before, after, team);
        await db.SaveChangesAsync(Token);

        await SeedWeekParents(sales);
        Assert.Null((await Get(client)).Plan);
        var plan = await Save(client, Week with { Date = "2025-01-05", OpportunityCount = 999999, OpportunityAmount = 9999999999.99m });
        Assert.Equal(new DateOnly(2024, 12, 30), plan.Start);
        Assert.Equal(new DateOnly(2025, 1, 5), plan.End);
        Assert.Equal(1, plan.Version);
        Assert.Equal([new MarketingOpportunity(closed.Id, closed.Name, closed.OpportunityAmount, plan.End),
            new MarketingOpportunity(converted.Id, converted.Name, 12.34m, plan.Start)], plan.Opportunities);
        var raw = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2024-12-30", Token);
        Assert.NotEmpty(raw.GetProperty("requestToken").GetString()!);
        var json = raw.GetProperty("plan");
        Assert.Equal(plan.Id, json.GetProperty("id").GetGuid());
        Assert.Equal("week", json.GetProperty("kind").GetString());
        Assert.Equal("2024-12-30", json.GetProperty("start").GetString());
        Assert.Equal("2025-01-05", json.GetProperty("end").GetString());
        Assert.Equal(9999999999.99m, json.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(999999, json.GetProperty("opportunityCount").GetInt32());
        Assert.Equal(12.34m, json.GetProperty("opportunities")[1].GetProperty("amount").GetDecimal());
        Assert.Equal("2024-12-30", json.GetProperty("opportunities")[1].GetProperty("date").GetString());
        Assert.Null((await Get(client, date: "2025-01-06")).Plan);
        Assert.Null((await Get(other.Client)).Plan);
        var entries = (await Entries(client)).Items;
        Assert.Equal(10000000012.33m, Assert.Single(entries, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(13.34m, Assert.Single(entries, e => e.Kind == "month").CompletedAmount);

        var month = await CreateJanuary(client, 0);
        Assert.Equal(new DateOnly(2025, 1, 1), month.Start);
        Assert.Equal(new DateOnly(2025, 1, 31), month.End);
        Assert.Equal([after.Id, closed.Id], month.Opportunities.Select(p => p.Id));
        Assert.Equal(month.Id, (await Get(client, "month")).Plan!.Id);
        await Save(client, new { kind = "quarter", date = "2024-03-31", opportunityAmount = 10 });
        var leap = await Save(client, new { kind = "month", date = "2024-02-29", opportunityAmount = 0 });
        Assert.Equal(new DateOnly(2024, 2, 29), leap.End);

        converted.OpportunityAmount = 45.67m;
        closed.OwnerId = other.Id;
        team.OwnerId = sales.Id;
        await db.SaveChangesAsync(Token);
        var refreshed = (await Get(client)).Plan!;
        Assert.Equal(2, refreshed.Opportunities.Length);
        Assert.Equal(48.67m, refreshed.Opportunities.Sum(p => p.Amount));
        Assert.Equal(plan.Version, refreshed.Version);
        var updated = (await Entries(client)).Items;
        Assert.Equal(48.67m, Assert.Single(updated, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(2m, Assert.Single(updated, e => e.Id == month.Id).CompletedAmount);
    }

    [Fact]
    public async Task TargetsKeepOnlyTheLatestInPeriodFollowUpByAnyActor()
    {
        using var sales = await Login();
        using var coworker = await Login();
        var customer = Customer();
        var created = new DateTimeOffset(2024, 11, 1, 0, 0, 0, TimeSpan.Zero);
        var selected = Project(customer, coworker.Id, "团队项目", 100.01m, created);
        var waiting = Project(customer, sales.Id, "待跟进", 20, created);
        var channel = Channel();
        var other = Channel();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, selected, waiting, channel, other);
        await db.SaveChangesAsync(Token);

        async Task Follow(Guid projectId, long version, Guid channelId, string date)
        {
            await Expect(HttpStatusCode.OK, coworker.Client.PostAsJsonAsync($"/api/sales-projects/{projectId}/follow-ups",
                new { version, date, content = "同事登记" }, Token));
            await Expect(HttpStatusCode.Created, coworker.Client.PostAsJsonAsync($"/api/channels/{channelId}/follow-ups",
                new { date, content = "同事登记" }, Token));
        }
        await Follow(waiting.Id, 1, other.Id, "2024-12-29");
        await Follow(waiting.Id, 2, other.Id, "2025-01-06");
        await Follow(selected.Id, 1, channel.Id, "2024-12-30");
        var input = Week with
        {
            ProjectIds = [selected.Id, waiting.Id, selected.Id], ChannelIds = [channel.Id, channel.Id, other.Id],
            Tasks = [new("  核对资料\t", false), new("回访", true)]
        };
        await SeedWeekParents(sales);
        var plan = await Save(sales.Client, input);
        Assert.Empty(plan.Opportunities);
        Assert.Equal([new MarketingProject(selected.Id, selected.Name, plan.Start),
            new MarketingProject(waiting.Id, waiting.Name, null)], plan.Projects);
        Assert.Equal([new MarketingChannel(channel.Id, channel.FullName, plan.Start, false),
            new MarketingChannel(other.Id, other.FullName, null, false)], plan.Channels);
        Assert.Equal([new MarketingTask("核对资料", false), new MarketingTask("回访", true)], plan.Tasks);

        await Follow(selected.Id, 2, channel.Id, "2025-01-05");
        await Follow(selected.Id, 3, channel.Id, "2025-01-05");
        await Follow(selected.Id, 4, channel.Id, "2025-01-06");
        await db.SalesProjects.Where(p => p.Id == selected.Id).ExecuteUpdateAsync(set => set
            .SetProperty(p => p.Stage, 6).SetProperty(p => p.Result, "won").SetProperty(p => p.CompletedDate, plan.End), Token);
        var update = input with { Date = "2024-12-31", Version = plan.Version, Tasks = [new("核对资料", true), new("回访", true)] };
        var checkedOff = await Save(sales.Client, update, plan.Id);
        Assert.Equal([plan.Projects[0] with { FollowUpDate = plan.End }, plan.Projects[1]], checkedOff.Projects);
        Assert.Equal(plan.End, Assert.Single(checkedOff.Channels, c => c.FollowUpDate != null).FollowUpDate);
        var json = (await sales.Client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2025-01-01", Token)).GetProperty("plan");
        foreach (var project in json.GetProperty("projects").EnumerateArray())
            Only(project, "id", "name", "followUpDate");
        Assert.Equal("2025-01-05", json.GetProperty("projects")[0].GetProperty("followUpDate").GetString());
        Assert.Equal("2025-01-05", json.GetProperty("channels")[0].GetProperty("followUpDate").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("channels")[1].GetProperty("followUpDate").ValueKind);
        Assert.True(json.GetProperty("tasks")[0].GetProperty("completed").GetBoolean());

        await Expect(HttpStatusCode.NoContent, coworker.Client.DeleteAsync($"/api/channels/{channel.Id}", Token));
        var deleted = new MarketingChannel(channel.Id, channel.FullName, null, true);
        Assert.Equal(deleted, (await Get(sales.Client)).Plan!.Channels[0]);
        var kept = await Save(sales.Client, update with { Version = checkedOff.Version }, plan.Id);
        Assert.Equal(deleted, kept.Channels[0]);
        var cleared = await Save(sales.Client, Week with { Version = kept.Version }, plan.Id);
        Assert.Empty(cleared.Channels);
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync($"{Url}/{plan.Id}",
            Week with { ProjectIds = [selected.Id], Version = cleared.Version }, Token));
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync($"{Url}/{plan.Id}",
            Week with { ChannelIds = [channel.Id], Version = cleared.Version }, Token));
        var addedAgain = await Save(sales.Client, Week with { ProjectIds = [waiting.Id], Version = cleared.Version }, plan.Id);
        Assert.Equal(plan.Projects[1], Assert.Single(addedAgain.Projects));
    }

    [Fact]
    public async Task LegacyProjectAmountsAreIgnoredOnReadAndRemovedOnlyWhenThePlanIsSaved()
    {
        using var sales = await Login();
        var customer = Customer();
        var project = Project(customer, sales.Id, "原计划项目", 12.34m, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
        project.Stage = 6;
        project.Result = "won";
        project.CompletedDate = new(2025, 1, 2);
        var legacy = new MarketingPlan
        {
            UserId = sales.Id, Kind = Week.Kind, Start = new(2024, 12, 30), Version = 1,
            OpportunityCount = 2, OpportunityAmount = 50m,
            Content = $$"""{"projects":[{"id":"{{project.Id}}","amount":99.99}],"channels":[],"tasks":[]}"""
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, project, legacy);
        await db.SaveChangesAsync(Token);
        var stored = db.MarketingPlans.Where(p => p.Id == legacy.Id).Select(p => p.Content);

        var plan = (await Get(sales.Client)).Plan!;
        Assert.Equal(new MarketingProject(project.Id, project.Name, null), Assert.Single(plan.Projects));
        Assert.Equal(12.34m, Assert.Single(plan.Opportunities).Amount);
        var metrics = Assert.Single((await Board(sales.Client, "personal")).Items).Metrics!;
        Assert.Equal(new MarketingBoardAmounts(1, 2, 12.34m, 50m), metrics.Opportunities);
        Assert.Equal(new MarketingBoardCounts(0, 1), metrics.Projects);
        Assert.Equal(project.Id, Assert.Single(await Details(sales.Client, "personal", "projects")).Id);
        Assert.Equal(legacy.Content, await stored.SingleAsync(Token));

        var edited = await Save(sales.Client, Week with
        {
            Version = plan.Version, OpportunityCount = plan.OpportunityCount, OpportunityAmount = plan.OpportunityAmount,
            ProjectIds = [project.Id], Tasks = [new("补充任务", false)]
        }, plan.Id);
        Assert.Equal(plan.Version + 1, edited.Version);
        Assert.Equal(plan.Projects, edited.Projects);
        Assert.Equal(50m, edited.OpportunityAmount);
        using var content = JsonDocument.Parse(await stored.SingleAsync(Token));
        var target = Assert.Single(content.RootElement.GetProperty("projects").EnumerateArray());
        Only(target, "id");
        Assert.Equal(project.Id, target.GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task ConcurrentCreatesAndEditsHaveOneWinnerAndCannotMoveAcrossPeriods()
    {
        using var sales = await Login();
        var client = sales.Client;
        await SeedWeekParents(sales);
        var creates = await Task.WhenAll(client.PostAsJsonAsync(Url, Week with { Date = "2024-12-30" }, Token),
            client.PostAsJsonAsync(Url, Week with { Date = "2025-01-05" }, Token));
        using var created = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Created);
        using var duplicate = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Conflict);
        var plan = (await created.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        var url = $"{Url}/{plan.Id}";
        var input = Week with { Version = plan.Version, Tasks = [new("拜访", true)] };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input with { Date = "2025-01-06" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url,
            new { kind = "month", Week.Date, opportunityAmount = 5, input.Version }, Token));
        var edits = await Task.WhenAll(client.PutAsJsonAsync(url, input, Token),
            client.PutAsJsonAsync(url, input with { Tasks = [new("确认", false)], OpportunityCount = 5 }, Token));
        using var updated = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.Conflict);
        var winner = (await updated.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync(url, input, Token));
        var saved = (await Get(client)).Plan!;
        Assert.Equal(plan.Version + 1, saved.Version);
        Assert.Equal(winner.Tasks, saved.Tasks);
        Assert.Equal(winner.OpportunityCount, saved.OpportunityCount);
    }

    private static async Task<string> Grant(HttpClient admin, Guid userId, string permission)
    {
        const string roles = "/api/admin/roles";
        using var role = await admin.PostAsJsonAsync(roles, new { name = TestDataSeeder.RandomName(), permissions = new[] { permission } }, Token);
        role.EnsureSuccessStatusCode();
        var id = (await role.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!.Id;
        var url = $"{roles}/users/{userId}/{id}";
        using var assigned = await admin.PutAsync(url, null, Token);
        assigned.EnsureSuccessStatusCode();
        return url;
    }

    [Fact]
    public async Task PlansArePrivateEvenFromAdminsAndChannelRevocationHidesButPreservesSelections()
    {
        const string options = Url + "/options?type=channel";
        const string get = Url + "?kind=week&date=2025-01-01";
        using var anonymous = factory.CreateClient();
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(get, Token));
        using var admin = await Login();
        using var employee = await Login(Role.User);
        var client = employee.Client;
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(get, Token));
        var channels = await Grant(admin.Client, employee.Id, PermissionCatalog.ChannelsAccess);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(options, Token));
        var projects = await Grant(admin.Client, employee.Id, PermissionCatalog.ProjectsAccess);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var channel = Channel();
        var customer = Customer();
        var team = Project(customer, admin.Id, "其他销售的项目", 4, DateTimeOffset.UtcNow);
        db.AddRange(channel, customer, team);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(employee, admin);
        var input = Week with { ChannelIds = [channel.Id], ProjectIds = [team.Id] };
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, input, Token));
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        var plan = await Save(client, input);
        Assert.Equal(channel.Id, Assert.Single(plan.Channels).Id);
        Assert.Equal(team.Id, Assert.Single(plan.Projects).Id);
        Assert.Null((await Get(admin.Client)).Plan);
        var own = await Save(admin.Client, Week);
        var edit = $"{Url}/{plan.Id}";
        var update = input with { Version = plan.Version };
        await Expect(HttpStatusCode.NotFound, admin.Client.PutAsJsonAsync(edit, update, Token));
        await Expect(HttpStatusCode.NotFound, client.PutAsJsonAsync($"{Url}/{own.Id}", update, Token));
        client.DefaultRequestHeaders.Remove(Csrf);
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(edit, update, Token));
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);

        using var revoke = await admin.Client.DeleteAsync(channels, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(options, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(Url, input with { Date = "2024-12-23" }, Token));
        await Expect(HttpStatusCode.Forbidden, client.PutAsJsonAsync(edit, update, Token));
        var raw = await client.GetStringAsync(get, Token);
        Assert.DoesNotContain(channel.Id.ToString(), raw);
        Assert.DoesNotContain(channel.FullName, raw);
        Assert.Empty((await Get(client)).Plan!.Channels);
        var changed = await Save(client, update with { ChannelIds = [], Tasks = [new("确认", true)] }, plan.Id);
        Assert.Empty(changed.Channels);
        Assert.True(Assert.Single(changed.Tasks).Completed);
        using var restore = await admin.Client.PutAsync(channels, null, Token);
        restore.EnsureSuccessStatusCode();
        Assert.Equal(channel.Id, Assert.Single((await Get(client)).Plan!.Channels).Id);
        using var deny = await admin.Client.DeleteAsync(projects, Token);
        deny.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(get, Token));
        await Expect(HttpStatusCode.Forbidden, client.PutAsJsonAsync(edit, update with { Version = changed.Version }, Token));
    }

    [Fact]
    public async Task InvalidPeriodsMissingNumericGoalsOversizedSelectionsAndMalformedTasksCannotBeSaved()
    {
        using var sales = await Login();
        var client = sales.Client;
        foreach (var query in new[] { "?date=2025-01-01", "?kind=month", "?kind=week&date=2025-02-29", "?kind=week&date=2025-1-2",
            "?kind=day&date=2025-01-01", "?kind=week&date=9999-12-31", "?kind=year&date=9999-02-01",
            "?kind=quarter&date=9999-10-01", "?kind=year&date=0001-12-31", "?kind=quarter&date=0001-02-01",
            "/options?type=user", "/options?type=project&offset=-1" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(Url + query, Token));

        object[] invalidEntries =
        [
            new { Week.Kind }, new { Week.Date }, new { kind = "year", Week.Date }, new { kind = "quarter", Week.Date },
            new { kind = "month", Week.Date }, new { Week.Kind, date = "2025-02-29" },
            new { Week.Kind, Week.Date, userId = sales.Id }, new { Week.Kind, Week.Date, version = 0 },
            new { Week.Kind, Week.Date, completedAmount = 5 }, Week
        ];
        foreach (var body in invalidEntries)
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, body, Token));
        Assert.Empty((await Entries(client)).Items);

        await SeedWeekParents(sales);
        var title = new string('字', 200);
        var tasks = Enumerable.Repeat(new MarketingTask($" {title} ", false), 50).ToArray();
        object[] invalid =
        [
            new { Week.Kind, Week.Date, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds,
                tasks = new[] { new { title = "没有完成标志" } } },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds, Week.Tasks, userId = sales.Id },
            new { Week.Kind, Week.Date, Week.OpportunityAmount }, Week with { ProjectIds = null }, Week with { ChannelIds = null },
            Week with { Kind = "day" }, Week with { Date = "2025-02-29" }, Week with { Date = "0001-01-01" },
            Week with { OpportunityCount = -1 }, Week with { OpportunityCount = 1000000 },
            Week with { OpportunityAmount = -0.01m }, Week with { OpportunityAmount = 10000000000m },
            Week with { OpportunityAmount = 123.451m }, Week with { ProjectIds = [Guid.NewGuid()] },
            Week with { ChannelIds = [Guid.NewGuid()] }, Week with { Tasks = [new("  \t ", false)] },
            Week with { Tasks = [new(title + "字", false)] }, Week with { Tasks = [null!] },
            Week with { Tasks = [.. tasks, new("第51项", false)] }, Week with { Tasks = null! },
            Week with { ProjectIds = new Guid[101] }, Week with { ChannelIds = new Guid[101] }
        ];
        foreach (var body in invalid) await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
        Assert.Null((await Get(client)).Plan);
        var plan = await Save(client, Week with { Tasks = tasks });
        Assert.Equal(50, plan.Tasks.Length);
        Assert.All(plan.Tasks, task => Assert.Equal(title, task.Title));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync($"{Url}/{plan.Id}", Week with
            { Version = plan.Version, OpportunityAmount = 0.001m }, Token));
        Assert.Equal(plan.Tasks, (await Get(client)).Plan!.Tasks);
    }

    [Fact]
    public async Task ExistingDatabaseGainsPeriodConstraintsAndKeepsPlansAcrossRepeatedInitialization()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var owner = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            CREATE SCHEMA marketing_plan_upgrade;
            SET LOCAL search_path TO marketing_plan_upgrade, pg_catalog;
            CREATE TABLE "AspNetUsers" ("Id" uuid PRIMARY KEY);
            INSERT INTO "AspNetUsers" VALUES ({owner});
            CREATE TABLE "SalesProjects" ("OwnerId" uuid NOT NULL, "CreatedAt" timestamptz NOT NULL);
            INSERT INTO "SalesProjects" VALUES ({owner}, now());
            """, Token);
        await MarketingPlanSchema.EnsureAsync(db);
        // Reproduce the previous installation, including both obstacles to storing a quarter.
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "MarketingPlans" ALTER COLUMN "Kind" TYPE varchar(5);
            ALTER TABLE "MarketingPlans" DROP CONSTRAINT "CK_MarketingPlans_Period";
            ALTER TABLE "MarketingPlans" ADD CONSTRAINT "CK_MarketingPlans_Period" CHECK (
                ("Kind" = 'week' AND EXTRACT(ISODOW FROM "Start") = 1)
                OR ("Kind" = 'month' AND EXTRACT(DAY FROM "Start") = 1));
            """, Token);
        var plan = new MarketingPlan { UserId = owner, Kind = "month", Start = new(2025, 1, 1), Version = 1,
            OpportunityCount = 5, OpportunityAmount = 1.25m,
            Content = """{"projects":[],"channels":[],"tasks":[{"title":"原任务","completed":true}]}""" };
        db.MarketingPlans.Add(plan);
        await db.SaveChangesAsync(Token);
        await MarketingPlanSchema.EnsureAsync(db);
        db.AddRange(new MarketingPlan { UserId = owner, Kind = "year", Start = plan.Start, Version = 1 },
            new MarketingPlan { UserId = owner, Kind = "quarter", Start = plan.Start, Version = 1 });
        await db.SaveChangesAsync(Token);
        await MarketingPlanSchema.EnsureAsync(db);
        Assert.Equal(owner, await db.SalesProjects.Select(p => p.OwnerId).SingleAsync(Token));
        Assert.Equal(3, await db.MarketingPlans.CountAsync(Token));
        var saved = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == plan.Id, Token);
        Assert.Equal(plan.OpportunityCount, saved.OpportunityCount);
        Assert.Equal(plan.OpportunityAmount, saved.OpportunityAmount);
        Assert.Equal(plan.Content, saved.Content);
        foreach (var (kind, month, day) in new[] { ("year", 4, 1), ("quarter", 2, 1), ("quarter", 4, 2),
            ("month", 1, 2), ("week", 1, 1), ("day", 1, 1) })
        {
            var invalid = new MarketingPlan { UserId = owner, Kind = kind, Start = new(2025, month, day), Version = 1 };
            db.MarketingPlans.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal("CK_MarketingPlans_Period", Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
    }

    [Fact]
    public async Task OptionsSearchNamesAndCodesWithStablePagingAndExcludeCompletedProjects()
    {
        using var admin = await Login();
        using var employee = await Login(Role.User);
        await Grant(admin.Client, employee.Id, PermissionCatalog.ProjectsAccess);
        var prefix = $"市场Acme{Guid.NewGuid():N}";
        var customer = Customer();
        var created = DateTimeOffset.UtcNow;
        var projects = Enumerable.Range(0, 32).Select(i => Project(customer, admin.Id, $"{prefix}_{i}", i + .25m, created)).ToArray();
        for (var i = 0; i < projects.Length; i++) projects[i].UpdatedAt = created.AddSeconds(i);
        projects[0].Stage = 6;
        projects[0].Result = "lost";
        projects[0].CompletedDate = new(2025, 1, 1);
        var channel = new Channel { FullName = $"{prefix}%", ChannelType = "Core" };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, channel, new Channel { FullName = prefix, ChannelType = "Core" });
        db.SalesProjects.AddRange(projects);
        await db.SaveChangesAsync(Token);

        static async Task<MarketingOptions> Search(HttpClient client, string type, string term, int offset = 0)
        {
            var json = await client.GetFromJsonAsync<JsonElement>($"{Url}/options?type={type}&search={term}&offset={offset}", Token);
            foreach (var option in json.GetProperty("items").EnumerateArray()) Only(option, "id", "name", "code");
            return json.Deserialize<MarketingOptions>(JsonSerializerOptions.Web)!;
        }
        var first = await Search(employee.Client, "project", prefix.ToLowerInvariant());
        Assert.Equal(31, first.Total);
        Assert.Equal(30, first.Items.Length);
        Assert.Equal(projects[1..].Reverse().Take(30).Select(p => p.Id), first.Items.Select(p => p.Id));
        var last = await Search(employee.Client, "project", prefix, 30);
        Assert.Equal(31, last.Total);
        Assert.Equal(projects[1].Id, Assert.Single(last.Items).Id);
        var match = projects[4];
        Assert.Equal(new MarketingOption(match.Id, match.Name, match.Code),
            Assert.Single((await Search(employee.Client, "project", match.Code.ToLowerInvariant())).Items));
        var channels = await Search(admin.Client, "channel", $"{prefix}%25");
        Assert.Equal(new MarketingOption(channel.Id, channel.FullName, ""), Assert.Single(channels.Items));
    }
}
