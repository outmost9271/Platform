using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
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
    private static MarketingPlanInput Week => new("week", "2025-01-01", OpportunityCount: 0, OpportunityAmount: 0,
        PerformanceTarget: 1, ProjectIds: [], ChannelIds: [], Tasks: []);
    private sealed record Envelope(string RequestToken, MarketingPlanModel? Plan, decimal? ParentAmount);
    private sealed record Session(HttpClient Client, Guid Id) : IDisposable
    {
        public void Dispose() => Client.Dispose();
    }

    private static async Task<Envelope> Get(HttpClient client, string kind = "week", string date = "2025-01-01")
    {
        var json = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind={kind}&date={date}", Token);
        var plan = json.GetProperty("plan");
        if (plan.ValueKind != JsonValueKind.Null) AssertPerformanceFields(plan);
        return json.Deserialize<Envelope>(JsonSerializerOptions.Web)!;
    }

    private static void Only(JsonElement element, params string[] names) =>
        Assert.Equal(names.Order(), element.EnumerateObject().Select(p => p.Name).Order());

    private static void AssertPerformanceFields(JsonElement plan)
    {
        var pending = plan.GetProperty("version").GetInt64() == 0;
        var target = plan.GetProperty("performanceTarget").GetInt64();
        if (pending) Assert.Equal(0L, target);
        else Assert.InRange(target, 1L, 9_999_999_999L);
        Assert.Equal(pending ? JsonValueKind.Null : JsonValueKind.Number, plan.GetProperty("completedPerformance").ValueKind);
    }

    private static MarketingPlanEntry ReadEntry(JsonElement item)
    {
        Only(item, "id", "kind", "start", "end", "version", "opportunityCount", "opportunityAmount", "completedAmount",
            "performanceTarget", "completedPerformance");
        AssertPerformanceFields(item);
        Assert.Equal(JsonValueKind.Number, item.GetProperty("opportunityCount").ValueKind);
        Assert.Equal(JsonValueKind.Number, item.GetProperty("opportunityAmount").ValueKind);
        var version = item.GetProperty("version").GetInt64();
        Assert.Equal(version == 0 ? JsonValueKind.Null : JsonValueKind.Number, item.GetProperty("completedAmount").ValueKind);
        return item.Deserialize<MarketingPlanEntry>(JsonSerializerOptions.Web)!;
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
                db.MarketingPlans.Add(new() { UserId = owner.Id, Kind = kind, Start = new(2024, month, 1), Version = 1, PerformanceTarget = 100 });
        await db.SaveChangesAsync(Token);
    }

    private static async Task<MarketingPlanModel> Save(HttpClient client, object input, Guid? id = null)
    {
        using var response = id == null ? await client.PostAsJsonAsync(Url, input, Token) :
            await client.PutAsJsonAsync($"{Url}/{id}", input, Token);
        Assert.True(response.StatusCode == (id == null ? HttpStatusCode.Created : HttpStatusCode.OK),
            $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Token)}");
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        AssertPerformanceFields(json);
        foreach (var project in json.GetProperty("projects").EnumerateArray())
            Only(project, "id", "name", "followUpDate");
        return json.Deserialize<MarketingPlanModel>(JsonSerializerOptions.Web)!;
    }

    private static async Task<MarketingPlanModel> CreateJanuary(HttpClient client, decimal opportunityAmount)
    {
        await Save(client, new { kind = "year", date = "2025-01-01", opportunityAmount, performanceTarget = 1200 });
        await Save(client, new { kind = "quarter", date = "2025-01-01", opportunityAmount, performanceTarget = 300 });
        return await Save(client, new { kind = "month", date = "2025-01-31", opportunityAmount, performanceTarget = 100 });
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

    private static CustomerContact SourceContact(Customer customer) =>
        new() { CustomerId = customer.Id, Name = "采购", Phones = ["13800138000"] };

    private static ChannelContact SourceContact(Channel channel, string name = "渠道经理") =>
        new() { ChannelId = channel.Id, Name = name, Phones = ["13800138000"] };

    private static Task RecordSource(HttpClient client, CustomerContact buyer, string date, params ChannelContact[] partners) =>
        Expect(HttpStatusCode.Created, client.PostAsJsonAsync($"/api/customers/{buyer.CustomerId}/follow-ups", new
        {
            date, content = "客户确认商机来源", followUpType = CustomerFollowUp.OpportunitySource, contactIds = new[] { buyer.Id },
            channels = partners.GroupBy(p => p.ChannelId)
                .Select(group => new CustomerFollowUpChannelInput(group.Key, [.. group.Select(p => p.Id)]))
        }, Token));

    private static Customer Customer() => new() { FullName = $"市场计划客户{Guid.NewGuid():N}" };
    private static Channel Channel() => new() { FullName = $"渠道{Guid.NewGuid():N}", ChannelType = "Core" };
    private static SalesProject Project(Customer customer, Guid owner, string name, long amount, DateTimeOffset created) =>
        new()
        {
            CustomerId = customer.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"], OwnerId = owner, Name = name,
            ProjectStatus = "committed", ProjectType = "initialContact",
            ExpectedSigningDate = DateOnly.FromDateTime(created.UtcDateTime.AddHours(8)).AddMonths(1),
            OpportunityAmount = amount, CreatedAt = created
        };

    private static ProjectQuote ApprovedQuote(decimal total, int revision = 1) => new()
    {
        Revision = revision, Status = "approved", Total = total, Lines = [new("含税报价", "", 1, "项", total)],
        Steps = [new() { Status = "approved" }, new() { Status = "approved" }]
    };

    private static void Complete(SalesProject project, DateOnly date, decimal total, string result = "won")
    {
        project.Stage = 6;
        project.Result = result;
        project.CompletedDate = date;
        var content = project.Read();
        content.Quotes.Add(ApprovedQuote(total, content.Quotes.Count + 1));
        project.Write(content);
    }

    private static CustomerContact ProjectContact(SalesProject project) => new()
    {
        Id = project.ContactIds.Single(), CustomerId = project.CustomerId, Name = project.ContactNames.Single(), Phones = ["13800138000"]
    };

    private static async Task FollowProjectAndRecordSource(HttpClient client, SalesProject project, long version,
        CustomerContact buyer, ChannelContact partner, string date)
    {
        await Expect(HttpStatusCode.OK, client.PostAsJsonAsync($"/api/sales-projects/{project.Id}/follow-ups",
            new { version, date, content = "他人登记项目进度", project.ContactIds }, Token));
        await RecordSource(client, buyer, date, partner);
    }

    [Fact]
    public async Task EmptyEntriesRequireProjectAccessAndOnlyOneFirstFillCanSaveExplicitZeroOpportunityGoals()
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
        Assert.Equal(new MarketingPlanEntry(entry.Id, "week", new(2024, 12, 30), new(2025, 1, 5), 0, 0, 0,
            CompletedAmount: null, PerformanceTarget: 0, CompletedPerformance: null), entry);
        Assert.Equal(entry, Assert.Single((await Entries(client)).Items, p => p.Kind == "week"));
        Assert.Empty((await Entries(admin.Client)).Items);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, Week, Token));
        var plan = (await Get(client)).Plan!;
        Assert.Equal(entry.Id, plan.Id);
        Assert.Equal(0, plan.Version);
        Assert.Equal(0L, plan.PerformanceTarget);
        Assert.Null(plan.CompletedPerformance);
        Assert.Empty(plan.Projects);
        Assert.Empty(plan.Channels);
        Assert.Empty(plan.Tasks);

        var url = $"{Url}/{entry.Id}";
        var fill = Week with { Version = 0 };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, fill with { PerformanceTarget = 0 }, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PutAsJsonAsync(url, fill, Token));
        var edits = await Task.WhenAll(client.PutAsJsonAsync(url, fill, Token), client.PutAsJsonAsync(url, fill, Token));
        using var updated = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal(1, (await updated.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!.Version);
        Assert.Equal(entry with { Version = 1, PerformanceTarget = 1, CompletedAmount = 0m, CompletedPerformance = 0m },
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
        SalesProject At(string name, long amount, DateTimeOffset time) =>
            Project(customer, sales.Id, name, amount, time.ToUniversalTime());
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, At("上年末", 32, midnight.AddTicks(-10)), At("待填写周", 1, midnight),
            At("第二周", 2, midnight.AddDays(7)), At("二月", 4, midnight.AddMonths(1)),
            At("第二季度", 8, midnight.AddMonths(3)), At("下年初", 16, midnight.AddYears(1)));
        await db.SaveChangesAsync(Token);

        const string date = "2024-01-07";
        var year = await Save(client, new { kind = "year", date, opportunityAmount = 100, performanceTarget = 50 });
        var quarter = await Save(client, new { kind = "quarter", date, opportunityAmount = 30, performanceTarget = 15 });
        var month = await Save(client, new { kind = "month", date, opportunityAmount = 10, performanceTarget = 5 });
        using var created = await client.PostAsJsonAsync(EntriesUrl, new { kind = "week", date }, Token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var week = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        var start = new DateOnly(2024, 1, 1);
        Assert.Equal(new MarketingPlanEntry(week.Id, "week", start, new(2024, 1, 7), 0, 0, 0,
            CompletedAmount: null, PerformanceTarget: 0, CompletedPerformance: null), week);
        var latest = await Save(client, Week with { Date = "2024-01-08", OpportunityCount = 3, OpportunityAmount = 12.34m,
            Tasks = [new("拜访", true)] });
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date = "2024-01-14" }, Token));
        Assert.Equal([
            new MarketingPlanEntry(latest.Id, "week", latest.Start, latest.End, 1, 3, 12.34m,
                CompletedAmount: 2, PerformanceTarget: 1, CompletedPerformance: 0),
            new MarketingPlanEntry(year.Id, "year", start, new(2024, 12, 31), 1, 0, 100,
                CompletedAmount: 15, PerformanceTarget: 50, CompletedPerformance: 0),
            week,
            new MarketingPlanEntry(quarter.Id, "quarter", start, new(2024, 3, 31), 1, 0, 30,
                CompletedAmount: 7, PerformanceTarget: 15, CompletedPerformance: 0),
            new MarketingPlanEntry(month.Id, "month", start, new(2024, 1, 31), 1, 0, 10,
                CompletedAmount: 3, PerformanceTarget: 5, CompletedPerformance: 0)], (await Entries(client)).Items);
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
        var quarter = new { kind = "quarter", date = "2024-11-15", opportunityAmount = 9999999999.99m, performanceTarget = 25 };
        var month = new { kind = "month", date = "2024-12-31", opportunityAmount = 12.34m, performanceTarget = 10 };
        Assert.Null((await Get(client)).ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, quarter, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "年计划（2024 年）");

        var year = await Save(client, new { kind = "year", date = "2024-02-29", opportunityAmount = 0, performanceTarget = 100 });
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

        var update = new { month.kind, date = "2024-12-01", opportunityAmount = 0, performanceTarget = 5, december.Version };
        var edited = await Save(client, update, december.Id);
        Assert.Equal(2, edited.Version);
        Assert.Equal(0m, (await Get(client)).ParentAmount);
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, quarter, Token));
        await Expect(HttpStatusCode.NotFound, other.Client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
    }

    [Fact]
    public async Task EveryPeriodRequiresAWholeYuanPerformanceTargetAndRejectsSubmittedActuals()
    {
        using var sales = await Login();
        var client = sales.Client;
        const string date = "2024-01-01"; // Monday: create the whole chain without changing dates.
        foreach (var kind in new[] { "year", "quarter", "month", "week" })
        {
            var body = kind == "week" ? JsonSerializer.SerializeToNode(Week with { Date = date }, JsonSerializerOptions.Web)!.AsObject()
                : new JsonObject { ["kind"] = kind, ["date"] = date, ["opportunityAmount"] = 0 };
            body.Remove("performanceTarget");
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
            foreach (var invalid in new JsonNode?[] { null, 0, -1, 1.25m, "1", 10_000_000_000L })
            {
                body["performanceTarget"] = invalid;
                await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
            }

            body["performanceTarget"] = 1;
            var created = await Save(client, body);
            Assert.Equal(1L, created.PerformanceTarget);
            Assert.Equal(0m, created.CompletedPerformance);
            var url = $"{Url}/{created.Id}";
            body["version"] = created.Version;
            body.Remove("performanceTarget");
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, body, Token));
            body["performanceTarget"] = 9_999_999_999L;
            body["completedPerformance"] = 5;
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, body, Token));
            body.Remove("completedPerformance");
            var edited = await Save(client, body, created.Id);
            Assert.Equal(9_999_999_999L, edited.PerformanceTarget);
            Assert.Equal(edited.PerformanceTarget, (await Get(client, kind, date)).Plan!.PerformanceTarget);
            Assert.Equal(edited.PerformanceTarget, Assert.Single((await Entries(client)).Items, p => p.Id == created.Id).PerformanceTarget);
        }
    }

    [Fact]
    public async Task AmountOnlyPlansRejectExtraGoalsInvalidMoneyAndMissingEditVersions()
    {
        using var sales = await Login();
        var client = sales.Client;
        const string date = "2025-07-01";
        const long performanceTarget = 1;
        foreach (var kind in new[] { "year", "quarter", "month" })
        {
            object[] invalid =
            [
                new { kind, date, performanceTarget }, new { kind, date, performanceTarget, opportunityAmount = (decimal?)null },
                new { kind, date, performanceTarget, opportunityAmount = "1" }, new { kind, date, performanceTarget, opportunityAmount = -0.01m },
                new { kind, date, performanceTarget, opportunityAmount = 0.001m }, new { kind, date, performanceTarget, opportunityAmount = 10000000000m },
                new { kind, date, performanceTarget, opportunityAmount = 1, opportunityCount = 0 },
                new { kind, date, performanceTarget, opportunityAmount = 1, opportunityCount = 10 },
                new { kind, date, performanceTarget, opportunityAmount = 1, projectIds = Array.Empty<Guid>() },
                new { kind, date, performanceTarget, opportunityAmount = 1, channelIds = Array.Empty<Guid>() },
                new { kind, date, performanceTarget, opportunityAmount = 1, tasks = Array.Empty<MarketingTask>() },
                new { kind, date, performanceTarget, opportunityAmount = 1, projectIds = new[] { Guid.NewGuid() } },
                new { kind, date, performanceTarget, opportunityAmount = 1, channelIds = new[] { Guid.NewGuid() } },
                new { kind, date, performanceTarget, opportunityAmount = 1, tasks = new[] { new MarketingTask("不允许夹带", false) } },
                new { kind, date, performanceTarget, opportunityAmount = 1, ratio = 50 },
                new { kind, date, performanceTarget, opportunityAmount = 1, completedAmount = 5 }
            ];
            foreach (var body in invalid) await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, new { kind, date }, Token));
            var input = new { kind, date, performanceTarget, opportunityAmount = 0.01m };
            var plan = await Save(client, input);
            Assert.Equal(1, plan.Version);
            Assert.Equal(0.01m, plan.OpportunityAmount);
            var url = $"{Url}/{plan.Id}";
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input, Token));
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url,
                new { kind, date, performanceTarget, opportunityAmount = 2, plan.Version, opportunityCount = 1 }, Token));
            Assert.Equal(plan.Version, (await Get(client, kind, date)).Plan!.Version);
        }
    }

    [Fact]
    public async Task FirstFillAndEditsRequireTheCompleteHierarchyEvenWhenTheDirectParentExists()
    {
        using var sales = await Login();
        var client = sales.Client;
        await SeedWeekParents(sales);
        await Expect(HttpStatusCode.Created, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        var pending = (await Get(client)).Plan!;
        var month = (await Get(client, "month", "2024-12-01")).Plan!;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var year = await db.MarketingPlans.SingleAsync(p => p.UserId == sales.Id && p.Kind == "year", Token);
        db.MarketingPlans.Remove(year);
        await db.SaveChangesAsync(Token);
        try
        {
            await MissingParent(client.PutAsJsonAsync($"{Url}/{pending.Id}", Week with { Version = 0 }, Token), "年计划（2024 年）");
            await MissingParent(client.PutAsJsonAsync($"{Url}/{month.Id}",
                new { month.Kind, date = "2024-12-01", opportunityAmount = 10, month.PerformanceTarget, month.Version }, Token), "年计划（2024 年）");
        }
        finally
        {
            db.MarketingPlans.Add(year);
            await db.SaveChangesAsync(Token);
        }
        Assert.Equal(0, (await Get(client)).Plan!.Version);
        Assert.Equal(month.Version, (await Get(client, "month", "2024-12-01")).Plan!.Version);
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
        var converted = Project(customer, sales.Id, "线索转入", 12, start);
        converted.LeadId = lead.Id;
        var closed = Project(customer, sales.Id, "已完结", 9_999_999_999L, until.AddTicks(-10));
        Complete(closed, new(2025, 1, 5), 543.21m);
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
            new MarketingOpportunity(converted.Id, converted.Name, 12m, plan.Start)], plan.Opportunities);
        var raw = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2024-12-30", Token);
        Assert.NotEmpty(raw.GetProperty("requestToken").GetString()!);
        var json = raw.GetProperty("plan");
        Assert.Equal(plan.Id, json.GetProperty("id").GetGuid());
        Assert.Equal("week", json.GetProperty("kind").GetString());
        Assert.Equal("2024-12-30", json.GetProperty("start").GetString());
        Assert.Equal("2025-01-05", json.GetProperty("end").GetString());
        Assert.Equal(9999999999.99m, json.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(999999, json.GetProperty("opportunityCount").GetInt32());
        Assert.Equal(12m, json.GetProperty("opportunities")[1].GetProperty("amount").GetDecimal());
        Assert.Equal("2024-12-30", json.GetProperty("opportunities")[1].GetProperty("date").GetString());
        Assert.Null((await Get(client, date: "2025-01-06")).Plan);
        Assert.Null((await Get(other.Client)).Plan);
        var entries = (await Entries(client)).Items;
        Assert.Equal(543.21m, plan.CompletedPerformance);
        Assert.Equal(543.21m, Assert.Single(entries, e => e.Id == plan.Id).CompletedPerformance);
        Assert.Equal(0m, Assert.Single(entries, e => e.Kind == "month").CompletedPerformance);
        Assert.Equal(10_000_000_011m, Assert.Single(entries, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(13m, Assert.Single(entries, e => e.Kind == "month").CompletedAmount);

        var month = await CreateJanuary(client, 0);
        Assert.Equal(new DateOnly(2025, 1, 1), month.Start);
        Assert.Equal(new DateOnly(2025, 1, 31), month.End);
        Assert.Equal([after.Id, closed.Id], month.Opportunities.Select(p => p.Id));
        Assert.Equal(month.Id, (await Get(client, "month")).Plan!.Id);
        Assert.Equal(543.21m, month.CompletedPerformance);
        await Save(client, new { kind = "quarter", date = "2024-03-31", opportunityAmount = 10, performanceTarget = 5 });
        var leap = await Save(client, new { kind = "month", date = "2024-02-29", opportunityAmount = 0, performanceTarget = 1 });
        Assert.Equal(new DateOnly(2024, 2, 29), leap.End);

        converted.OpportunityAmount = 45;
        closed.OwnerId = other.Id;
        team.OwnerId = sales.Id;
        await db.SaveChangesAsync(Token);
        var refreshed = (await Get(client)).Plan!;
        Assert.Equal(2, refreshed.Opportunities.Length);
        Assert.Equal(48m, refreshed.Opportunities.Sum(p => p.Amount));
        Assert.Equal(plan.Version, refreshed.Version);
        var updated = (await Entries(client)).Items;
        Assert.Equal(0m, refreshed.CompletedPerformance);
        Assert.Equal(0m, Assert.Single(updated, e => e.Id == plan.Id).CompletedPerformance);
        Assert.Equal(0m, Assert.Single(updated, e => e.Id == month.Id).CompletedPerformance);
        Assert.Equal(48m, Assert.Single(updated, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(2m, Assert.Single(updated, e => e.Id == month.Id).CompletedAmount);
    }

    [Fact]
    public async Task TargetsKeepOnlyTheLatestInPeriodFollowUpByAnyActor()
    {
        using var sales = await Login();
        using var coworker = await Login();
        var customer = Customer();
        var created = new DateTimeOffset(2024, 11, 1, 0, 0, 0, TimeSpan.Zero);
        var selected = Project(customer, coworker.Id, "团队项目", 100, created);
        var waiting = Project(customer, sales.Id, "待跟进", 20, created);
        var channel = Channel();
        var other = Channel();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var buyer = SourceContact(customer);
        var partner = SourceContact(channel);
        var otherPartner = SourceContact(other);
        var assistant = SourceContact(other, "渠道助理");
        partner.Id = other.Id; // A channel contact ID must never count as a selected channel.
        db.AddRange(customer, selected, waiting, ProjectContact(selected), ProjectContact(waiting),
            channel, other, buyer, partner, otherPartner, assistant,
            new CustomerChannel { CustomerId = customer.Id, ChannelId = channel.Id },
            new CustomerChannel { CustomerId = customer.Id, ChannelId = other.Id });
        await db.SaveChangesAsync(Token);

        await FollowProjectAndRecordSource(coworker.Client, waiting, 1, buyer, otherPartner, "2024-12-29");
        await FollowProjectAndRecordSource(coworker.Client, waiting, 2, buyer, otherPartner, "2025-01-06");
        await FollowProjectAndRecordSource(coworker.Client, selected, 1, buyer, partner, "2024-12-30");
        await RecordSource(coworker.Client, buyer, "2025-01-02");
        var input = Week with
        {
            ProjectIds = [selected.Id, waiting.Id, selected.Id], ChannelIds = [channel.Id, channel.Id, other.Id],
            Tasks = [new("  核对资料\t", false), new("回访", true)]
        };
        await SeedWeekParents(sales);
        var plan = await Save(sales.Client, input);
        Assert.Empty(plan.Opportunities);
        var stored = await db.MarketingPlans.Where(p => p.Id == plan.Id).Select(p => p.Content).SingleAsync(Token);
        using var content = JsonDocument.Parse(stored);
        foreach (var target in content.RootElement.GetProperty("projects").EnumerateArray()) Only(target, "id");
        Assert.Equal([new MarketingProject(selected.Id, selected.Name, plan.Start),
            new MarketingProject(waiting.Id, waiting.Name, null)], plan.Projects);
        Assert.Equal([new MarketingChannel(channel.Id, channel.FullName, plan.Start, false),
            new MarketingChannel(other.Id, other.FullName, null, false)], plan.Channels);
        Assert.Equal([new MarketingTask("核对资料", false), new MarketingTask("回访", true)], plan.Tasks);

        await FollowProjectAndRecordSource(coworker.Client, selected, 2, buyer, partner, "2025-01-05");
        await FollowProjectAndRecordSource(coworker.Client, selected, 3, buyer, partner, "2025-01-05");
        await FollowProjectAndRecordSource(coworker.Client, selected, 4, buyer, partner, "2025-01-06");
        await db.Entry(selected).ReloadAsync(Token);
        Complete(selected, plan.End, 88.50m);
        await db.SaveChangesAsync(Token);
        var update = input with { Date = "2024-12-31", Version = plan.Version, Tasks = [new("核对资料", true), new("回访", true)] };
        var checkedOff = await Save(sales.Client, update, plan.Id);
        Assert.Equal(0m, checkedOff.CompletedPerformance); // Following a colleague's project does not transfer the win.
        Assert.Equal([plan.Projects[0] with { FollowUpDate = plan.End }, plan.Projects[1]], checkedOff.Projects);
        Assert.Equal(plan.End, Assert.Single(checkedOff.Channels, c => c.FollowUpDate != null).FollowUpDate);
        var json = (await sales.Client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2025-01-01", Token)).GetProperty("plan");
        foreach (var project in json.GetProperty("projects").EnumerateArray())
            Only(project, "id", "name", "followUpDate");
        Assert.Equal("2025-01-05", json.GetProperty("projects")[0].GetProperty("followUpDate").GetString());
        Assert.Equal("2025-01-05", json.GetProperty("channels")[0].GetProperty("followUpDate").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("channels")[1].GetProperty("followUpDate").ValueKind);
        Assert.True(json.GetProperty("tasks")[0].GetProperty("completed").GetBoolean());

        // Both sources prevent unlinking, and two contacts on one channel still complete only one target.
        await RecordSource(coworker.Client, buyer, "2025-01-04", otherPartner, assistant, partner);
        await Expect(HttpStatusCode.Conflict, coworker.Client.PutAsJsonAsync($"/api/customers/{customer.Id}/channels",
            new { channelIds = Array.Empty<Guid>() }, Token));
        var refreshed = (await Get(sales.Client)).Plan!;
        Assert.Equal([plan.Channels[0] with { FollowUpDate = plan.End },
            plan.Channels[1] with { FollowUpDate = new DateOnly(2025, 1, 4) }], refreshed.Channels);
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
            new { kind = "month", Week.Date, opportunityAmount = 5, input.PerformanceTarget, input.Version }, Token));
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

        await SeedWeekParents(sales);
        object[] invalidEntries =
        [
            new { Week.Kind }, new { Week.Date }, new { kind = "year", Week.Date }, new { kind = "quarter", Week.Date },
            new { kind = "month", Week.Date }, new { Week.Kind, date = "2025-02-29" },
            new { Week.Kind, Week.Date, userId = sales.Id }, new { Week.Kind, Week.Date, version = 0 },
            new { Week.Kind, Week.Date, completedAmount = 5 }, new { Week.Kind, Week.Date, completedPerformance = 5 },
            new { Week.Kind, Week.Date, Week.PerformanceTarget }, Week
        ];
        foreach (var body in invalidEntries)
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, body, Token));
        Assert.DoesNotContain((await Entries(client)).Items, p => p.Kind == "week");

        var title = new string('字', 200);
        var tasks = Enumerable.Repeat(new MarketingTask($" {title} ", false), 50).ToArray();
        object[] invalid =
        [
            new { Week.Kind, Week.Date, Week.PerformanceTarget, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.PerformanceTarget, Week.OpportunityCount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.PerformanceTarget, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds,
                Week.ChannelIds, tasks = new[] { new { title = "没有完成标志" } } },
            new { Week.Kind, Week.Date, Week.PerformanceTarget, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds,
                Week.ChannelIds, Week.Tasks, userId = sales.Id },
            new { Week.Kind, Week.Date, Week.PerformanceTarget, Week.OpportunityAmount },
            Week with { ProjectIds = null }, Week with { ChannelIds = null },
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
    public async Task NewDatabaseEnforcesPeriodStartsAmountOnlyGoalsAndEmptyWeeklyEntries()
    {
        using var owner = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.True(await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'MarketingPlans' AND column_name = 'PerformanceTarget'
                AND data_type = 'bigint' AND is_nullable = 'NO') AS "Value"
            """).SingleAsync(Token));
        var wonIndex = await db.Database.SqlQueryRaw<string>("""
            SELECT indexdef AS "Value" FROM pg_indexes WHERE schemaname = current_schema()
                AND tablename = 'SalesProjects' AND indexname = 'IX_SalesProjects_OwnerId_CompletedDate'
            """).SingleAsync(Token);
        Assert.Contains("(\"OwnerId\", \"CompletedDate\")", wonIndex);
        Assert.Matches("""WHERE .*"Result".*= 'won'""", wonIndex);

        async Task Reject(MarketingPlan invalid, string constraint = "CK_MarketingPlans_Goals")
        {
            invalid.UserId = owner.Id;
            db.MarketingPlans.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }

        foreach (var (kind, month, day) in new[] { ("year", 4, 1), ("quarter", 2, 1), ("quarter", 4, 2),
            ("month", 1, 2), ("week", 1, 1), ("day", 1, 1) })
            await Reject(new() { Kind = kind, Start = new(2025, month, day), Version = 1, PerformanceTarget = 1 }, "CK_MarketingPlans_Period");

        const string work = """{"projects":[],"channels":[],"tasks":[{"title":"拜访","completed":true}]}""";
        var start = new DateOnly(2024, 1, 1); // A Monday shared by all four periods.
        foreach (var kind in new[] { "year", "quarter", "month" })
        {
            await Reject(new() { Kind = kind, Start = start, Version = 0 });
            await Reject(new() { Kind = kind, Start = start, Version = 1, PerformanceTarget = 1, OpportunityCount = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 1, PerformanceTarget = 1, Content = work });
        }
        foreach (var kind in new[] { "year", "quarter", "month", "week" })
            foreach (var target in new[] { -1L, 0L, 10_000_000_000L })
                await Reject(new() { Kind = kind, Start = start, Version = 1, PerformanceTarget = target });
        await Reject(new() { Kind = "week", Start = start, Version = -1, PerformanceTarget = 1 });
        await Reject(new() { Kind = "week", Start = start, Version = 0, PerformanceTarget = 1 });
        await Reject(new() { Kind = "week", Start = start, Version = 0, OpportunityAmount = 1 });
        await Reject(new() { Kind = "week", Start = start, Version = 0, OpportunityCount = 1 });
        await Reject(new() { Kind = "week", Start = start, Version = 0, Content = work });
        await Reject(new() { Kind = "week", Start = start, Version = 1, PerformanceTarget = 1, OpportunityAmount = -0.01m });
        await Reject(new() { Kind = "week", Start = start, Version = 1, PerformanceTarget = 1, OpportunityCount = 1000000 });
    }

    [Fact]
    public async Task OptionsSearchNamesAndCodesWithStablePagingAndExcludeCompletedProjects()
    {
        using var admin = await Login();
        using var employee = await Login(Role.User);
        await Grant(admin.Client, employee.Id, PermissionCatalog.ProjectsAccess);
        var prefix = $"市场Acme{Guid.NewGuid():N}";
        var customer = Customer();
        var created = new DateTimeOffset(2024, 12, 29, 0, 0, 0, TimeSpan.Zero);
        var projects = Enumerable.Range(0, 32).Select(i => Project(customer, admin.Id, $"{prefix}_{i}", i + 1, created)).ToArray();
        for (var i = 0; i < projects.Length; i++) projects[i].UpdatedAt = created.AddSeconds(i);
        Complete(projects[0], new(2025, 1, 1), 1, "lost");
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
