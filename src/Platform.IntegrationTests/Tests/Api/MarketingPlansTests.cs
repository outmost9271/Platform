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
    private static DateOnly BeijingToday => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
    private static readonly int[] StandardPath = [1, 2, 3, 4, 5, 6];
    private static readonly int[] SimplifiedPath = [1, 4, 6];
    private static MarketingPlanInput Week => new("week", "2025-01-01", PerformanceGoal: 0, GrossProfitGoal: 1,
        OpportunityItems: [], Projects: [], Breakthroughs: []);
    private static MarketingPlanInput NonWeekly(string kind, string date, decimal opportunityAmount, decimal performanceGoal) =>
        new(kind, date, opportunityAmount, performanceGoal, GrossProfitGoal: 1, Projects: [], Breakthroughs: []);
    private static MarketingOpportunityInput Opportunity(Customer customer, string name = "新增商机", decimal amount = 10_000) =>
        new(customer.Id, name, "确认需求", amount);
    private static MarketingProjectInput Promotion(SalesProject project, int targetStage = 7) =>
        new(project.Id, project.Stage, targetStage, "推进项目");
    private static MarketingBreakthroughInput Breakthrough(Customer customer, params CustomerContact[] contacts) =>
        new(customer.Id, [.. contacts.Select(c => c.Id)], "安排拜访");
    private sealed record Envelope(string RequestToken, MarketingPlanModel? Plan, decimal? ParentAmount);
    private sealed record Session(HttpClient Client, Guid Id) : IDisposable
    {
        public void Dispose() => Client.Dispose();
    }

    private static async Task<Envelope> Get(HttpClient client, string kind = "week", string date = "2025-01-01")
    {
        var json = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind={kind}&date={date}", Token);
        var plan = json.GetProperty("plan");
        if (plan.ValueKind != JsonValueKind.Null) AssertPlanShape(plan);
        return json.Deserialize<Envelope>(IntegrationTestClient.JsonOptions)!;
    }

    private static void Only(JsonElement element, params string[] names) =>
        Assert.Equal(names.Order(), element.EnumerateObject().Select(p => p.Name).Order());

    private static void AssertPerformanceFields(JsonElement plan)
    {
        var pending = plan.GetProperty("version").GetInt64() == 0;
        var goal = plan.GetProperty("performanceGoal").GetDecimal();
        if (pending) Assert.Equal(0m, goal);
        else Assert.InRange(goal, 0m, 9_999_999_999.99m);
        Assert.Equal(decimal.Round(goal, 2), goal);
        Assert.Equal(pending ? JsonValueKind.Null : JsonValueKind.Number, plan.GetProperty("completedPerformance").ValueKind);
        var profitGoal = plan.GetProperty("grossProfitGoal").GetInt64();
        if (pending) Assert.Equal(0L, profitGoal);
        else Assert.InRange(profitGoal, 1L, 9_999_999_999L);
        Assert.Equal(pending ? JsonValueKind.Null : JsonValueKind.Number, plan.GetProperty("completedGrossProfit").ValueKind);
    }

    private static MarketingPlanEntry ReadEntry(JsonElement item)
    {
        Only(item, "id", "kind", "start", "end", "version", "opportunityCount", "opportunityAmount", "performanceGoal",
            "grossProfitGoal", "completedAmount", "completedPerformance", "completedGrossProfit", "reviewedAt");
        AssertPerformanceFields(item);
        Assert.Equal(JsonValueKind.Number, item.GetProperty("opportunityCount").ValueKind);
        Assert.Equal(JsonValueKind.Number, item.GetProperty("opportunityAmount").ValueKind);
        var pending = item.GetProperty("version").GetInt64() == 0;
        Assert.Equal(pending ? JsonValueKind.Null : JsonValueKind.Number, item.GetProperty("completedAmount").ValueKind);
        return item.Deserialize<MarketingPlanEntry>(IntegrationTestClient.JsonOptions)!;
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
                db.MarketingPlans.Add(new() { UserId = owner.Id, Kind = kind, Start = new(2024, month, 1), Version = 1,
                    PerformanceGoal = 0, GrossProfitGoal = 1, OpportunityAmount = 0 });
        await db.SaveChangesAsync(Token);
    }

    private static async Task<MarketingPlanModel> Save(HttpClient client, object input, Guid? id = null)
    {
        using var response = id == null ? await client.PostAsJsonAsync(Url, input, Token) :
            await client.PutAsJsonAsync($"{Url}/{id}", input, Token);
        Assert.True(response.StatusCode == (id == null ? HttpStatusCode.Created : HttpStatusCode.OK),
            $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Token)}");
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        AssertPlanShape(json);
        return json.Deserialize<MarketingPlanModel>(IntegrationTestClient.JsonOptions)!;
    }

    private static void AssertPlanShape(JsonElement plan)
    {
        Only(plan, "id", "kind", "start", "end", "version", "opportunityCount", "opportunityAmount", "performanceGoal",
            "grossProfitGoal", "completedPerformance", "completedGrossProfit", "opportunities", "opportunityItems", "projects",
            "breakthroughs", "reviewedAt", "lateEntry");
        AssertPerformanceFields(plan);
        var items = plan.GetProperty("opportunityItems");
        Assert.Equal(items.GetArrayLength(), plan.GetProperty("opportunityCount").GetInt32());
        if (plan.GetProperty("kind").GetString() == "week")
            Assert.Equal(items.EnumerateArray().Sum(i => i.GetProperty("amount").GetDecimal()), plan.GetProperty("opportunityAmount").GetDecimal());
        else Assert.Empty(items.EnumerateArray());
        foreach (var item in items.EnumerateArray())
        {
            Only(item, "customerId", "customerName", "name", "description", "amount");
            var amount = item.GetProperty("amount").GetDecimal();
            Assert.InRange(amount, 0m, 9_999_999_999.99m);
            Assert.Equal(decimal.Round(amount, 2), amount);
        }
        foreach (var project in plan.GetProperty("projects").EnumerateArray())
            Only(project, "id", "name", "followUpDate", "currentStage", "targetStage", "stagePath", "description", "actualStage", "completed");
        foreach (var item in plan.GetProperty("breakthroughs").EnumerateArray())
        {
            Only(item, "customerId", "customerName", "contacts", "description", "followUpDate");
            foreach (var contact in item.GetProperty("contacts").EnumerateArray()) Only(contact, "id", "name");
        }
    }

    private static async Task<MarketingPlanModel> CreateJanuary(HttpClient client, decimal opportunityAmount)
    {
        await Save(client, NonWeekly("year", "2025-01-01", opportunityAmount, 1200));
        await Save(client, NonWeekly("quarter", "2025-01-01", opportunityAmount, 300));
        return await Save(client, NonWeekly("month", "2025-01-31", opportunityAmount, 100));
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

    private static CustomerContact SourceContact(Customer customer, string name = "采购") =>
        new() { CustomerId = customer.Id, Name = name, Phones = ["13800138000"] };

    private static ChannelContact SourceContact(Channel channel, string name = "渠道经理") =>
        new() { ChannelId = channel.Id, Name = name, Phones = ["13800138000"] };

    private static Task RecordSource(HttpClient client, CustomerContact buyer, string date, params ChannelContact[] partners) =>
        Expect(HttpStatusCode.Created, client.PostAsJsonAsync($"/api/customers/{buyer.CustomerId}/follow-ups", new
        {
            date, content = "客户确认商机来源", followUpType = CustomerFollowUp.OpportunitySource, contactIds = new[] { buyer.Id },
            channels = partners.GroupBy(p => p.ChannelId)
                .Select(group => new CustomerFollowUpChannelInput(group.Key, [.. group.Select(p => p.Id)]))
        }, Token));

    private static Task RecordBreakthrough(HttpClient client, Customer customer, string date, params CustomerContact[] contacts) =>
        RecordBreakthroughResult(client, customer, date, true, contacts);

    private static Task RecordBreakthroughResult(HttpClient client, Customer customer, string date, bool achieved,
        params CustomerContact[] contacts) =>
        Expect(HttpStatusCode.Created, client.PostAsJsonAsync($"/api/customers/{customer.Id}/follow-ups", new
        {
            date, content = "拜访关键人", followUpType = CustomerFollowUp.KeyContactBreakthrough,
            breakthroughAchieved = achieved, contactIds = contacts.Select(c => c.Id)
        }, Token));

    private static Customer Customer() => new() { FullName = $"市场计划客户{Guid.NewGuid():N}" };
    private static Channel Channel() => new() { FullName = $"渠道{Guid.NewGuid():N}", ChannelType = "Core" };
    private static SalesProject Project(Customer customer, Guid owner, string name, decimal amount, DateTimeOffset created) =>
        new()
        {
            CustomerId = customer.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"], OwnerId = owner, Name = name,
            ProjectStatus = "committed", ProjectType = "initialContact",
            ExpectedSigningDate = DateOnly.FromDateTime(created.UtcDateTime.AddHours(8)).AddMonths(1),
            OpportunityAmount = amount, EstimatedGrossProfit = 0.01m, CreatedAt = created
        };

    private static ProjectQuote Quote(decimal total, string status = "approved", decimal cost = 8) => new()
    {
        Status = status, Total = total, CostTotal = cost, Pricing = new("discount", 0, 0, 0, 0, new(1, 1, 0.5m)),
        CompanyRoles = ["售前支持"], WinningTier = 1, Partners = [new(Guid.NewGuid(), "集成商", 500, ["实施交付"])],
        Lines = [new(1, "项目服务", "service", "含税报价", "", 1, "项", cost, total, total, "6%", "")],
        Steps = status == "draft" ? [] : [new() { Status = "approved" },
            new() { Status = status == "withdrawn" ? "approved" : status }]
    };

    private static void WithdrawQuote(ProjectQuote quote)
    {
        quote.Status = "withdrawn";
        quote.WithdrawnBy = quote.SubmittedBy;
        quote.WithdrawnByName = quote.SubmittedByName;
        quote.WithdrawnAt = DateTimeOffset.UtcNow;
    }

    private static void AddQuotes(SalesProject project, params ProjectQuote[] quotes)
    {
        var content = project.Read();
        foreach (var input in quotes)
        {
            var quote = content.CreateQuote(input);
            if (input.Status == "draft") continue;
            quote.Status = input.Status;
            quote.Steps = input.Steps;
            quote.ProjectName = project.Name;
            quote.SubmittedBy = project.OwnerId;
            quote.SubmittedByName = "报价提交人";
            quote.SubmittedAt = project.CreatedAt;
            if (quote.Status == "withdrawn") WithdrawQuote(quote);
        }
        project.Write(content);
    }

    private static void Complete(SalesProject project, DateOnly date, decimal total, string result = "won", decimal cost = 8)
    {
        project.Stage = 7;
        project.Result = result;
        project.CompletedDate = date;
        AddQuotes(project, Quote(total, cost: cost));
    }

    private static CustomerContact ProjectContact(SalesProject project) => new()
    {
        Id = project.ContactIds.Single(), CustomerId = project.CustomerId, Name = project.ContactNames.Single(), Phones = ["13800138000"]
    };

    private static Task FollowProject(HttpClient client, SalesProject project, long version, string date) =>
        Expect(HttpStatusCode.OK, client.PostAsJsonAsync($"/api/sales-projects/{project.Id}/follow-ups",
            new { version, date, content = "他人登记项目进度", project.ContactIds }, Token));

    [Fact]
    public async Task EmptyEntriesRequireProjectAccessAndOnlyOneFirstFillCanSaveTargets()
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
            PerformanceGoal: 0, GrossProfitGoal: 0, CompletedAmount: null, CompletedPerformance: null, CompletedGrossProfit: null), entry);
        Assert.Equal(entry, Assert.Single((await Entries(client)).Items, p => p.Kind == "week"));
        Assert.Empty((await Entries(admin.Client)).Items);
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, Week, Token));
        var plan = (await Get(client)).Plan!;
        Assert.Equal(entry.Id, plan.Id);
        Assert.Equal(0, plan.Version);
        Assert.Equal(0m, plan.PerformanceGoal);
        Assert.Null(plan.CompletedPerformance);
        Assert.Equal(0m, plan.OpportunityAmount);
        Assert.Empty(plan.Projects);
        Assert.Empty(plan.OpportunityItems);
        Assert.Empty(plan.Breakthroughs);

        var url = $"{Url}/{entry.Id}";
        var fill = Week with { Version = 0 };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.NotFound, admin.Client.PutAsJsonAsync(url, fill, Token));
        var edits = await Task.WhenAll(client.PutAsJsonAsync(url, fill, Token), client.PutAsJsonAsync(url, fill, Token));
        using var updated = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal(1, (await updated.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!.Version);
        Assert.Equal(entry with
        {
            Version = 1, GrossProfitGoal = 1, CompletedAmount = 0m, CompletedPerformance = 0m, CompletedGrossProfit = 0m
        }, Assert.Single((await Entries(client)).Items, p => p.Kind == "week"));

        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(EntriesUrl, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(EntriesUrl, input, Token));
    }

    [Fact]
    public async Task AllPeriodsCanStartPendingAndBeFilledBeforeTheirParents()
    {
        using var owner = await Login();
        var client = owner.Client;
        const string date = "2024-01-07";
        var start = new DateOnly(2024, 1, 1);
        var pending = new List<MarketingPlanEntry>();
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, new { kind = "quarter", date }, Token), "年计划");
        foreach (var kind in new[] { "year", "quarter", "month", "week" })
        {
            using var created = await client.PostAsJsonAsync(EntriesUrl, new { kind, date }, Token);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var entry = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
            pending.Add(entry);
            var details = await Get(client, kind, date);
            Assert.Null(details.ParentAmount);
            Assert.Equal((entry.Id, kind, start, 0L), (details.Plan!.Id, details.Plan.Kind, details.Plan.Start, details.Plan.Version));
            Assert.Empty(details.Plan.Projects);
            Assert.Empty(details.Plan.Breakthroughs);
            Assert.Empty(details.Plan.OpportunityItems);
            await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(EntriesUrl, new { kind, date = "2024-01-01" }, Token));
            var full = kind == "week" ? Week with { Date = date } : NonWeekly(kind, date, 1, 2);
            await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, full, Token));
        }
        Assert.Equal(pending.OrderByDescending(e => e.Kind), (await Entries(client)).Items);
        var board = (await Overview(client, date: date)).Personal;
        Assert.All(new[] { board.Year, board.Quarter, board.Month, board.Week },
            s => Assert.Equal(new MarketingBoardSummary("pending", null), s));
        foreach (var entry in pending.AsEnumerable().Reverse())
        {
            var input = entry.Kind == "week" ? Week with { Date = date } : NonWeekly(entry.Kind, date, 0, 0);
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync($"{Url}/{entry.Id}",
                input with { Version = 0, GrossProfitGoal = 0 }, Token));
            var filled = await Save(client, input with { Version = 0, GrossProfitGoal = 9_999_999_999 }, entry.Id);
            Assert.Equal(1, filled.Version);
            Assert.Equal(9_999_999_999L, filled.GrossProfitGoal);
            var edited = await Save(client, input with { Version = filled.Version }, entry.Id);
            Assert.Equal(1L, edited.GrossProfitGoal);
            Assert.Null((await Get(client, entry.Kind, date)).ParentAmount);
        }
        Assert.Equal(0m, (await Get(client, "quarter", date)).ParentAmount);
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
        db.AddRange(customer, At("上年末", 32, midnight.AddTicks(-10)), At("待填写周", 1, midnight),
            At("第二周", 2, midnight.AddDays(7)), At("二月", 4, midnight.AddMonths(1)),
            At("第二季度", 8, midnight.AddMonths(3)), At("下年初", 16, midnight.AddYears(1)));
        await db.SaveChangesAsync(Token);

        const string date = "2024-01-07";
        var year = await Save(client, NonWeekly("year", date, 100, 90));
        var quarter = await Save(client, NonWeekly("quarter", date, 30, 25));
        var month = await Save(client, NonWeekly("month", date, 10, 8));
        using var created = await client.PostAsJsonAsync(EntriesUrl, new { kind = "week", date }, Token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var week = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        var start = new DateOnly(2024, 1, 1);
        Assert.Equal(new MarketingPlanEntry(week.Id, "week", start, new(2024, 1, 7), 0, 0, 0,
            PerformanceGoal: 0, GrossProfitGoal: 0, CompletedAmount: null, CompletedPerformance: null, CompletedGrossProfit: null), week);
        var latest = await Save(client, Week with { Date = "2024-01-08", PerformanceGoal = 12.34m,
            OpportunityItems = [Opportunity(customer, "甲"), Opportunity(customer, "乙"), Opportunity(customer, "丙")] });
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date = "2024-01-14" }, Token));
        Assert.Equal([
            new MarketingPlanEntry(latest.Id, "week", latest.Start, latest.End, 1, 3, 30_000,
                PerformanceGoal: 12.34m, GrossProfitGoal: 1, CompletedAmount: 2, CompletedPerformance: 0, CompletedGrossProfit: 0),
            new MarketingPlanEntry(year.Id, "year", start, new(2024, 12, 31), 1, 0, 100,
                PerformanceGoal: 90, GrossProfitGoal: 1, CompletedAmount: 15, CompletedPerformance: 0, CompletedGrossProfit: 0),
            week,
            new MarketingPlanEntry(quarter.Id, "quarter", start, new(2024, 3, 31), 1, 0, 30,
                PerformanceGoal: 25, GrossProfitGoal: 1, CompletedAmount: 7, CompletedPerformance: 0, CompletedGrossProfit: 0),
            new MarketingPlanEntry(month.Id, "month", start, new(2024, 1, 31), 1, 0, 10,
                PerformanceGoal: 8, GrossProfitGoal: 1, CompletedAmount: 3, CompletedPerformance: 0, CompletedGrossProfit: 0)
        ], (await Entries(client)).Items);
    }

    [Fact]
    public async Task BothCreateRoutesRejectFuturePeriodsBeforeCheckingParents()
    {
        using var owner = await Login();
        var client = owner.Client;
        async Task Reject(string url, object input)
        {
            using var response = await client.PostAsJsonAsync(url, input, Token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Contains("未来周期", json.GetProperty("message").GetString());
        }

        // Keep all periods in the future even if the requests span Beijing midnight.
        var tomorrow = BeijingToday.AddDays(1);
        foreach (var input in new[] { NonWeekly("year", $"{tomorrow.AddYears(1):yyyy-MM-dd}", 0, 0),
            NonWeekly("quarter", $"{tomorrow.AddMonths(3):yyyy-MM-dd}", 0, 0),
            NonWeekly("month", $"{tomorrow.AddMonths(1):yyyy-MM-dd}", 0, 0), Week with { Date = $"{tomorrow.AddDays(7):yyyy-MM-dd}" } })
        {
            await Reject(Url, input);
            await Reject(EntriesUrl, new { input.Kind, input.Date });
        }
        Assert.Empty((await Entries(client)).Items);
    }

    [Fact]
    public async Task CreateUsesPeriodStartForCurrentAndHistoricalPlans()
    {
        using var owner = await Login();
        var client = owner.Client;
        var today = BeijingToday;
        var month = new DateOnly(today.Year, today.Month, 1);
        var quarter = month.AddMonths(-((today.Month - 1) % 3));
        await Save(client, NonWeekly("year", $"{today.Year}-12-31", 0, 0));
        await Save(client, NonWeekly("quarter", $"{quarter.AddMonths(3).AddDays(-1):yyyy-MM-dd}", 0, 0));
        await Save(client, NonWeekly("month", $"{month.AddMonths(1).AddDays(-1):yyyy-MM-dd}", 0, 0));
        var historical = await Save(client, NonWeekly("year", "2000-12-31", 0, 0));
        Assert.True(historical.LateEntry);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task BothCreateRoutesAcceptTheCurrentWeekThroughSunday(bool pending)
    {
        using var owner = await Login();
        var client = owner.Client;
        var today = BeijingToday;
        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        foreach (var kind in new[] { "year", "quarter", "month" })
            await Save(client, NonWeekly(kind, $"{monday:yyyy-MM-dd}", 0, 0));

        var date = $"{monday.AddDays(6):yyyy-MM-dd}";
        if (pending) await Expect(HttpStatusCode.Created, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date }, Token));
        else await Save(client, Week with { Date = date });
        var plan = (await Get(client, date: date)).Plan!;
        Assert.Equal(monday, plan.Start);
        Assert.Equal(pending ? 0 : 1, plan.Version);
    }

    [Fact]
    public async Task ExistingFuturePlansRemainReadableAndEditable()
    {
        using var owner = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var start = new DateOnly(BeijingToday.Year + 1, 1, 1);
        var plan = new MarketingPlan { UserId = owner.Id, Kind = "year", Start = start, Version = 1, GrossProfitGoal = 1 };
        db.MarketingPlans.Add(plan);
        await db.SaveChangesAsync(Token);

        var input = NonWeekly(plan.Kind, $"{start:yyyy-MM-dd}", 10, 20) with { Version = plan.Version };
        Assert.Equal(plan.Id, (await Get(owner.Client, input.Kind, input.Date)).Plan!.Id);
        Assert.Equal(2, (await Save(owner.Client, input, plan.Id)).Version);
        await Expect(HttpStatusCode.Conflict, owner.Client.PutAsJsonAsync($"{Url}/{plan.Id}", input, Token));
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
        var quarter = NonWeekly("quarter", "2024-11-15", 9999999999.99m, 100);
        var month = NonWeekly("month", "2024-12-31", 12.34m, 50);
        Assert.Null((await Get(client)).ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, quarter, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "年计划（2024 年）");
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "年计划（2024 年）");

        var year = await Save(client, NonWeekly("year", "2024-02-29", 0, 9999999999.99m));
        Assert.Equal(new DateOnly(2024, 1, 1), year.Start);
        Assert.Equal(new DateOnly(2024, 12, 31), year.End);
        var raw = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind=year&date=2024-12-31", Token);
        Only(raw, "requestToken", "plan", "parentAmount");
        Assert.Equal(JsonValueKind.Null, raw.GetProperty("parentAmount").ValueKind);
        var preview = await Get(client, quarter.Kind, quarter.Date);
        Assert.Null(preview.Plan);
        Assert.Equal(0m, preview.ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, month, Token), "季度计划（2024 年第 4 季度）");
        var q4 = await Save(client, quarter);
        Assert.Equal(new DateOnly(2024, 10, 1), q4.Start);
        Assert.Equal(year.End, q4.End);
        Assert.Equal(quarter.OpportunityAmount, (await Get(client, month.Kind, month.Date)).ParentAmount);
        await MissingParent(client.PostAsJsonAsync(Url, Week, Token), "月计划（2024 年 12 月）");
        await MissingParent(client.PostAsJsonAsync(EntriesUrl, entry, Token), "月计划（2024 年 12 月）");
        var december = await Save(client, month);
        Assert.Equal(month.OpportunityAmount, (await Get(client, date: entry.date)).ParentAmount);
        await Save(client, Week);
        Assert.Equal(month.OpportunityAmount, (await Get(client)).ParentAmount);
        Assert.Equal(500m, (await Get(client, date: "2025-01-06")).ParentAmount);

        var update = month with { Date = "2024-12-01", OpportunityAmount = 0, Version = december.Version };
        var edited = await Save(client, update, december.Id);
        Assert.Equal(2, edited.Version);
        Assert.Equal(0m, (await Get(client)).ParentAmount);
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(Url, quarter, Token));
        await Expect(HttpStatusCode.NotFound, other.Client.PutAsJsonAsync($"{Url}/{december.Id}", update, Token));
    }

    private static async Task RejectInvalidTargetFields(Session owner, MarketingPlanInput input)
    {
        var weekly = input.Kind == "week";
        Task Reject(JsonObject body) => Expect(HttpStatusCode.BadRequest, owner.Client.PostAsJsonAsync(Url, body, Token));
        foreach (var field in new[] { "performanceGoal", "grossProfitGoal", "projects", "breakthroughs",
            weekly ? "opportunityItems" : "opportunityAmount" })
        {
            var body = JsonSerializer.SerializeToNode(input, JsonSerializerOptions.Web)!.AsObject();
            Assert.True(body.Remove(field));
            await Reject(body);
            body[field] = null;
            await Reject(body);
        }
        var invalidProfit = JsonSerializer.SerializeToNode(input, JsonSerializerOptions.Web)!.AsObject();
        foreach (var raw in new[] { "\"1\"", "0", "-1", "1.0", "1.01", "1e2", "10000000000" })
        {
            invalidProfit["grossProfitGoal"] = JsonNode.Parse(raw);
            await Reject(invalidProfit);
        }
        foreach (var field in new[] { "opportunityCount", "completedAmount", "completedPerformance", "completedGrossProfit",
            "userId", "projectIds", "channelIds", "tasks", "ratio", weekly ? "opportunityAmount" : "opportunityItems" })
        {
            var body = JsonSerializer.SerializeToNode(input, JsonSerializerOptions.Web)!.AsObject();
            body[field] = field switch
            {
                "opportunityItems" or "opportunityAmount" => null,
                "opportunityCount" or "completedAmount" or "completedPerformance" or "completedGrossProfit" => JsonValue.Create(0),
                "ratio" => JsonValue.Create(50),
                "userId" => JsonValue.Create(owner.Id), _ => new JsonArray()
            };
            await Reject(body);
        }
    }

    private static async Task RejectInvalidPerformanceEdits(HttpClient client, string url, MarketingPlanInput edit)
    {
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, edit with { PerformanceGoal = null }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, edit with { GrossProfitGoal = 0 }, Token));
        foreach (var field in new[] { "completedPerformance", "completedGrossProfit" })
        {
            var body = JsonSerializer.SerializeToNode(edit, JsonSerializerOptions.Web)!.AsObject();
            body[field] = 5;
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, body, Token));
        }
    }

    [Fact]
    public async Task NonWeeklyPlansRequireAllAmountsAndWorkArraysAndRejectOpportunityInputsAndLegacyFields()
    {
        using var sales = await Login();
        var client = sales.Client;
        const string date = "2025-07-01";
        var customer = Customer();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(customer);
        await db.SaveChangesAsync(Token);
        Task Reject(object body) => Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
        foreach (var kind in new[] { "year", "quarter", "month" })
        {
            var input = NonWeekly(kind, date, 0.01m, 9999999999.99m);
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, new { kind, date, opportunityAmount = 0 }, Token));
            await Reject(new { kind, date, opportunityAmount = 1 });
            await Reject(input with { OpportunityItems = [] });
            await Reject(input with { OpportunityItems = [Opportunity(customer)] });
            await Reject(input with { Projects = [null!] });
            await Reject(input with { Breakthroughs = [null!] });
            await RejectInvalidTargetFields(sales, input);
            foreach (var amount in new object[] { "1", -0.01m, 0.001m, 10000000000m })
            {
                await Reject(new { kind, date, opportunityAmount = amount, input.PerformanceGoal, input.GrossProfitGoal,
                    input.Projects, input.Breakthroughs });
                await Reject(new { kind, date, input.OpportunityAmount, performanceGoal = amount, input.GrossProfitGoal,
                    input.Projects, input.Breakthroughs });
            }

            var plan = await Save(client, input);
            Assert.Equal(1, plan.Version);
            Assert.Equal(0.01m, plan.OpportunityAmount);
            Assert.Equal(9999999999.99m, plan.PerformanceGoal);
            var url = $"{Url}/{plan.Id}";
            var edit = input with { Version = plan.Version };
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input, Token));
            await RejectInvalidPerformanceEdits(client, url, edit);
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, new { kind, date, opportunityAmount = 2, plan.Version }, Token));
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, edit with { OpportunityItems = [] }, Token));
            await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, new { kind, date, plan.Version,
                input.OpportunityAmount, input.PerformanceGoal, input.GrossProfitGoal, input.Projects, input.Breakthroughs,
                opportunityCount = 1 }, Token));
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
                NonWeekly(month.Kind, "2024-12-01", 10, 20) with { Version = month.Version }, Token), "年计划（2024 年）");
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
    public async Task OpportunitiesUseChinaMidnightsCurrentOwnerAndAmountIncludingCompletedProjects()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        var start = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(7);
        var customer = Customer();
        var first = Project(customer, sales.Id, "周一零点建档", 12, start);
        var closed = Project(customer, sales.Id, "已完结", 9_999_999_999.99m, until.AddTicks(-10));
        Complete(closed, new(2025, 1, 5), 543.21m);
        var before = Project(customer, sales.Id, "上周日", 1, start.AddTicks(-10));
        var after = Project(customer, sales.Id, "下周一", 2, until);
        var team = Project(customer, other.Id, "同事项目", 3, start);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, first, closed, before, after, team);
        await db.SaveChangesAsync(Token);

        await SeedWeekParents(sales);
        Assert.Null((await Get(client)).Plan);
        var plan = await Save(client, Week with { Date = "2025-01-05", PerformanceGoal = 9999999999.99m,
            OpportunityItems = [Opportunity(customer)] });
        Assert.Equal(new DateOnly(2024, 12, 30), plan.Start);
        Assert.Equal(new DateOnly(2025, 1, 5), plan.End);
        Assert.Equal(1, plan.Version);
        Assert.Equal([new MarketingOpportunity(closed.Id, closed.Name, closed.OpportunityAmount, plan.End),
            new MarketingOpportunity(first.Id, first.Name, 12m, plan.Start)], plan.Opportunities);
        var raw = await client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2024-12-30", Token);
        Assert.NotEmpty(raw.GetProperty("requestToken").GetString()!);
        var json = raw.GetProperty("plan");
        Assert.Equal(plan.Id, json.GetProperty("id").GetGuid());
        Assert.Equal("week", json.GetProperty("kind").GetString());
        Assert.Equal("2024-12-30", json.GetProperty("start").GetString());
        Assert.Equal("2025-01-05", json.GetProperty("end").GetString());
        Assert.Equal(9999999999.99m, json.GetProperty("performanceGoal").GetDecimal());
        Assert.Equal(10_000m, json.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(1, json.GetProperty("opportunityCount").GetInt32());
        Assert.Equal("新增商机", json.GetProperty("opportunityItems")[0].GetProperty("name").GetString());
        Assert.Equal(12m, json.GetProperty("opportunities")[1].GetProperty("amount").GetDecimal());
        Assert.Equal("2024-12-30", json.GetProperty("opportunities")[1].GetProperty("date").GetString());
        Assert.Null((await Get(client, date: "2025-01-06")).Plan);
        Assert.Null((await Get(other.Client)).Plan);
        var entries = (await Entries(client)).Items;
        Assert.Equal(543.21m, plan.CompletedPerformance);
        Assert.Equal(535.21m, plan.CompletedGrossProfit);
        Assert.Equal(543.21m, Assert.Single(entries, e => e.Id == plan.Id).CompletedPerformance);
        Assert.Equal(0m, Assert.Single(entries, e => e.Kind == "month").CompletedPerformance);
        Assert.Equal(10_000_000_011.99m, Assert.Single(entries, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(13m, Assert.Single(entries, e => e.Kind == "month").CompletedAmount);

        var month = await CreateJanuary(client, 0);
        Assert.Equal(new DateOnly(2025, 1, 1), month.Start);
        Assert.Equal(new DateOnly(2025, 1, 31), month.End);
        Assert.Equal([after.Id, closed.Id], month.Opportunities.Select(p => p.Id));
        Assert.Equal(month.Id, (await Get(client, "month")).Plan!.Id);
        Assert.Equal(543.21m, month.CompletedPerformance);
        await Save(client, NonWeekly("quarter", "2024-03-31", 10, 0));
        var leap = await Save(client, NonWeekly("month", "2024-02-29", 0, 0));
        Assert.Equal(new DateOnly(2024, 2, 29), leap.End);

        first.OpportunityAmount = 45;
        closed.OwnerId = other.Id;
        team.OwnerId = sales.Id;
        await db.SaveChangesAsync(Token);
        var refreshed = (await Get(client)).Plan!;
        Assert.Equal(2, refreshed.Opportunities.Length);
        Assert.Equal(48m, refreshed.Opportunities.Sum(p => p.Amount));
        Assert.Equal(1, refreshed.OpportunityCount);
        Assert.Equal(9999999999.99m, refreshed.PerformanceGoal);
        Assert.Equal(10_000m, refreshed.OpportunityAmount);
        Assert.Equal(plan.Version, refreshed.Version);
        var updated = (await Entries(client)).Items;
        Assert.Equal(0m, refreshed.CompletedPerformance);
        Assert.Equal(0m, refreshed.CompletedGrossProfit);
        Assert.Equal(0m, Assert.Single(updated, e => e.Id == plan.Id).CompletedPerformance);
        Assert.Equal(0m, Assert.Single(updated, e => e.Id == month.Id).CompletedPerformance);
        Assert.Equal(48m, Assert.Single(updated, e => e.Id == plan.Id).CompletedAmount);
        Assert.Equal(2m, Assert.Single(updated, e => e.Id == month.Id).CompletedAmount);
    }

    [Theory]
    [InlineData("year", 1, 12)]
    [InlineData("quarter", 4, 6)]
    [InlineData("month", 5, 5)]
    public async Task NonWeeklyWorkKeepsSnapshotsAndCountsOnlyFollowUpsInsideTheFullPeriod(string kind, int firstMonth, int lastMonth)
    {
        using var sales = await Login();
        var client = sales.Client;
        const string date = "2024-05-15";
        var start = new DateOnly(2024, firstMonth, 1);
        var end = new DateOnly(2024, lastMonth, DateTime.DaysInMonth(2024, lastMonth));
        if (kind != "year") await Save(client, NonWeekly("year", date, 100, 50));
        if (kind == "month") await Save(client, NonWeekly("quarter", date, 80, 40));
        var customer = Customer();
        var other = Customer();
        var buyer = SourceContact(customer);
        var manager = SourceContact(customer, "负责人");
        var outside = SourceContact(customer, "助理");
        var foreign = SourceContact(other);
        var created = new DateTimeOffset(2023, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var first = Project(customer, sales.Id, "期初跟进", 1, created);
        var last = Project(customer, sales.Id, "期末跟进", 2, created);
        var waiting = Project(customer, sales.Id, "仅跨期跟进", 3, created);
        SetFollowUps(first, sales.Id, start, end.AddDays(1));
        SetFollowUps(last, sales.Id, end);
        SetFollowUps(waiting, sales.Id, start.AddDays(-1), end.AddDays(1));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, buyer, manager, outside, other, foreign, first, last, waiting);
        await db.SaveChangesAsync(Token);
        await RecordBreakthrough(client, customer, $"{start.AddDays(-1):yyyy-MM-dd}", outside);
        await RecordBreakthrough(client, customer, $"{start:yyyy-MM-dd}", buyer);
        await RecordBreakthrough(client, customer, $"{end.AddDays(1):yyyy-MM-dd}", manager, outside);

        var input = NonWeekly(kind, date, 0, 12.34m) with
        {
            Projects = [new(first.Id, 1, 3, "  立项 "), Promotion(last), Promotion(waiting)],
            Breakthroughs = [new(customer.Id, [buyer.Id, manager.Id], "  联合拜访 "), Breakthrough(customer, outside)]
        };
        foreach (var invalid in new[] { input with { Projects = [Promotion(first), Promotion(first)] },
            input with { Projects = [Promotion(first) with { Restart = true }] },
            input with { Breakthroughs = [Breakthrough(customer, foreign)] } })
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, invalid, Token));
        var plan = await Save(client, input);
        Assert.Equal((start, end), (plan.Start, plan.End));
        Assert.Empty(plan.Opportunities);
        Assert.Equal(3, await db.SalesProjects.CountAsync(p => p.OwnerId == sales.Id, Token));
        Assert.Equal(new DateOnly?[] { start, end, null }, plan.Projects.Select(p => p.FollowUpDate));
        Assert.All(plan.Projects, p => Assert.False(p.Completed));
        Assert.Equal("立项", plan.Projects[0].Description);
        Assert.Equal("联合拜访", plan.Breakthroughs[0].Description);
        Assert.All(plan.Breakthroughs, b => Assert.Null(b.FollowUpDate));
        var stored = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == plan.Id, Token);
        Assert.Equal((0, 0m, 12.34m), (stored.OpportunityCount, stored.OpportunityAmount, stored.PerformanceGoal));
        using var content = JsonDocument.Parse(stored.Content);
        Only(content.RootElement, "opportunityItems", "projects", "breakthroughs");
        Assert.Empty(content.RootElement.GetProperty("opportunityItems").EnumerateArray());

        await RecordBreakthrough(client, customer, $"{end:yyyy-MM-dd}", manager);
        var originalName = manager.Name;
        manager.Name = "更名后";
        first.Stage = 4;
        await db.SaveChangesAsync(Token);
        var refreshed = (await Get(client, kind, $"{end:yyyy-MM-dd}")).Plan!;
        Assert.True(refreshed.Projects[0].Completed);
        Assert.Equal(4, refreshed.Projects[0].ActualStage);
        var visit = refreshed.Breakthroughs[0];
        Assert.Equal(customer.FullName, visit.CustomerName);
        Assert.Equal([new MarketingContact(buyer.Id, buyer.Name), new MarketingContact(manager.Id, originalName)], visit.Contacts);
        Assert.Equal(end, visit.FollowUpDate);
        Assert.Null(refreshed.Breakthroughs[1].FollowUpDate);
        var edit = input with { Version = plan.Version, OpportunityAmount = 9999999999.99m, PerformanceGoal = 0,
            Projects = [new(first.Id, 1, 5, "争取签约")], Breakthroughs = [Breakthrough(customer, buyer)] };
        using var moved = await client.PutAsJsonAsync($"{Url}/{plan.Id}", edit with { Date = "2025-05-15" }, Token);
        Assert.Equal(HttpStatusCode.BadRequest, moved.StatusCode);
        Assert.Contains("不能更改计划所属周期", (await moved.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("message").GetString());
        var changed = await Save(client, edit, plan.Id);
        Assert.Equal(plan.Version + 1, changed.Version);
        Assert.Equal((9999999999.99m, 0m), (changed.OpportunityAmount, changed.PerformanceGoal));
        Assert.Equal(0m, (await Get(client, kind, date)).Plan!.PerformanceGoal);
        Assert.Equal(0m, Assert.Single((await Entries(client)).Items, p => p.Id == plan.Id).PerformanceGoal);
        var retained = Assert.Single(changed.Projects);
        Assert.Equal((1, 5, "争取签约"), (retained.CurrentStage, retained.TargetStage, retained.Description));
        Assert.Equal(StandardPath, retained.StagePath);
        Assert.False(retained.Completed);
        Assert.Equal(start, retained.FollowUpDate);
        Assert.Equal(start, Assert.Single(changed.Breakthroughs).FollowUpDate);
    }

    [Fact]
    public async Task WeeklyTargetsStoreOrderedSnapshotsAndOnlyShowMatchingInPeriodFollowUpsByAnyActor()
    {
        using var sales = await Login();
        using var coworker = await Login();
        var customer = Customer();
        var created = new DateTimeOffset(2024, 11, 1, 0, 0, 0, TimeSpan.Zero);
        var selected = Project(customer, coworker.Id, "团队项目", 100, created);
        var waiting = Project(customer, sales.Id, "待跟进", 20, created);
        var other = Customer();
        var buyer = SourceContact(customer);
        var manager = ProjectContact(selected);
        var assistant = SourceContact(customer, "助理");
        var otherBuyer = SourceContact(other);
        var otherManager = SourceContact(other, "负责人");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, selected, waiting, ProjectContact(waiting), buyer, manager, assistant, other, otherBuyer, otherManager);
        // A historical snapshot for another customer must not cover this customer's contact, even with the same ID.
        db.CustomerFollowUps.Add(new()
        {
            CustomerId = other.Id, Date = new(2025, 1, 5), FollowUpType = CustomerFollowUp.KeyContactBreakthrough,
            BreakthroughAchieved = true, ContactIds = [manager.Id], ContactNames = [manager.Name],
            Content = "其他客户拜访", AuthorId = sales.Id, AuthorName = "销售"
        });
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales);

        await FollowProject(coworker.Client, waiting, 1, "2024-12-29");
        await FollowProject(coworker.Client, waiting, 2, "2025-01-06");
        await FollowProject(coworker.Client, selected, 1, "2024-12-30");
        await RecordSource(coworker.Client, manager, "2025-01-02");
        await RecordBreakthrough(coworker.Client, customer, "2024-12-29", manager);
        await RecordBreakthrough(coworker.Client, customer, "2025-01-06", manager);
        await RecordBreakthrough(coworker.Client, customer, "2024-12-30", buyer);
        await RecordBreakthroughResult(coworker.Client, customer, "2025-01-05", false, manager);
        await RecordBreakthrough(coworker.Client, customer, "2025-01-05", assistant);
        await RecordBreakthrough(coworker.Client, other, "2024-12-30", otherBuyer, otherManager);
        var input = Week with
        {
            PerformanceGoal = 12.34m,
            OpportunityItems = [new(customer.Id, "  新签\t", " 确认需求 ", 50_000.01m), Opportunity(other, "续约")],
            Projects = [new(selected.Id, 1, 3, "  项目立项\t"), Promotion(waiting)],
            Breakthroughs = [new(customer.Id, [manager.Id, buyer.Id], "  联合拜访\t"), Breakthrough(other, otherBuyer, otherManager)]
        };
        var plan = await Save(sales.Client, input);
        Assert.Empty(plan.Opportunities);
        Assert.Equal([customer.Id, other.Id], plan.OpportunityItems.Select(i => i.CustomerId));
        Assert.Equal(customer.FullName, plan.OpportunityItems[0].CustomerName);
        Assert.Equal("新签", plan.OpportunityItems[0].Name);
        Assert.Equal("确认需求", plan.OpportunityItems[0].Description);
        Assert.Equal([selected.Id, waiting.Id], plan.Projects.Select(p => p.Id));
        Assert.Equal(selected.Name, plan.Projects[0].Name);
        Assert.Equal("项目立项", plan.Projects[0].Description);
        Assert.Equal(plan.Start, plan.Projects[0].FollowUpDate);
        Assert.False(plan.Projects[0].Completed);
        Assert.Null(plan.Projects[1].FollowUpDate);
        Assert.Equal([customer.Id, other.Id], plan.Breakthroughs.Select(b => b.CustomerId));
        var first = plan.Breakthroughs[0];
        Assert.Equal(customer.FullName, first.CustomerName);
        Assert.Equal("联合拜访", first.Description);
        Assert.Equal([(manager.Id, manager.Name), (buyer.Id, buyer.Name)], first.Contacts.Select(c => (c.Id, c.Name)));
        Assert.Null(first.FollowUpDate);
        Assert.Equal(plan.Start, plan.Breakthroughs[1].FollowUpDate);

        var stored = await db.MarketingPlans.AsNoTracking().SingleAsync(p => p.Id == plan.Id, Token);
        Assert.Equal(2, stored.OpportunityCount);
        Assert.Equal(12.34m, stored.PerformanceGoal);
        Assert.Equal(60_000.01m, stored.OpportunityAmount);
        using var content = JsonDocument.Parse(stored.Content);
        var targets = content.RootElement;
        Only(targets, "opportunityItems", "projects", "breakthroughs");
        var item = targets.GetProperty("opportunityItems")[0];
        Only(item, "customerId", "customerName", "name", "description", "amount");
        Assert.Equal(50_000.01m, item.GetProperty("amount").GetDecimal());
        Assert.Equal(customer.FullName, item.GetProperty("customerName").GetString());
        var project = targets.GetProperty("projects")[0];
        Only(project, "id", "currentStage", "targetStage", "stagePath", "description");
        Assert.Equal(1, project.GetProperty("currentStage").GetInt32());
        Assert.Equal(3, project.GetProperty("targetStage").GetInt32());
        Assert.Equal(StandardPath, project.GetProperty("stagePath").Deserialize<int[]>());
        var breakthrough = targets.GetProperty("breakthroughs")[0];
        Only(breakthrough, "customerId", "customerName", "contacts", "description");
        Only(breakthrough.GetProperty("contacts")[0], "id", "name");
        Assert.Equal(manager.Name, breakthrough.GetProperty("contacts")[0].GetProperty("name").GetString());

        await FollowProject(coworker.Client, selected, 2, "2025-01-05");
        await FollowProject(coworker.Client, selected, 3, "2025-01-05");
        await FollowProject(coworker.Client, selected, 4, "2025-01-06");
        await RecordBreakthrough(coworker.Client, customer, "2025-01-02", manager);
        await RecordBreakthrough(coworker.Client, customer, "2025-01-04", buyer, assistant);
        await db.Entry(selected).ReloadAsync(Token);
        Complete(selected, plan.End, 88.50m);
        await db.SaveChangesAsync(Token);
        var json = (await sales.Client.GetFromJsonAsync<JsonElement>($"{Url}?kind=week&date=2025-01-01", Token)).GetProperty("plan");
        AssertPlanShape(json);
        Assert.Equal(plan.Version, json.GetProperty("version").GetInt64());
        Assert.Equal("2025-01-05", json.GetProperty("projects")[0].GetProperty("followUpDate").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("projects")[1].GetProperty("followUpDate").ValueKind);
        Assert.Equal("2025-01-04", json.GetProperty("breakthroughs")[0].GetProperty("followUpDate").GetString());
        Assert.Equal("2024-12-30", json.GetProperty("breakthroughs")[1].GetProperty("followUpDate").GetString());
        var edited = await Save(sales.Client, input with { Date = "2024-12-31", Version = plan.Version, PerformanceGoal = 9999999999.99m,
            OpportunityItems = [Opportunity(other)], Breakthroughs = [Breakthrough(customer, manager)] }, plan.Id);
        Assert.Equal(9999999999.99m, edited.PerformanceGoal);
        Assert.Equal(1, edited.OpportunityCount);
        Assert.Equal(0m, edited.CompletedPerformance); // Following a colleague's project does not transfer the win.
        Assert.Equal(new DateOnly(2025, 1, 2), Assert.Single(edited.Breakthroughs).FollowUpDate);
        Assert.Equal(plan.End, edited.Projects[0].FollowUpDate);
        Assert.True(edited.Projects[0].Completed);
        Assert.Equal(7, edited.Projects[0].ActualStage);
        var entry = Assert.Single((await Entries(sales.Client)).Items, e => e.Id == plan.Id);
        Assert.Equal(1, entry.OpportunityCount);
        Assert.Equal(10_000m, entry.OpportunityAmount);
        Assert.Equal(edited.PerformanceGoal, entry.PerformanceGoal);
    }

    [Fact]
    public async Task ReviewedHistoricalPlansStayLiveAndOnlyWorkChangesInvalidateReviewTime()
    {
        using var owner = await Login();
        var client = owner.Client;
        await SeedWeekParents(owner);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        var buyer = SourceContact(customer);
        var project = Project(customer, owner.Id, "后续推进", 10.03m, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
        db.AddRange(customer, buyer, project);
        await db.SaveChangesAsync(Token);
        var input = Week with { OpportunityItems = [Opportunity(customer, amount: 0.01m)], Projects = [Promotion(project, 2)],
            Breakthroughs = [Breakthrough(customer, buyer)] };
        var saved = await Save(client, input);
        var review = ReviewInput((await Review(client, saved.Id)).Review,
            new("opportunities", 0, project.Id, "", ""), new("projects", 0, null, "", "等待采购"),
            new("breakthroughs", 0, null, "", "待联系"));
        await SaveReview(client, saved.Id, review);
        var stored = await db.MarketingPlans.SingleAsync(p => p.Id == saved.Id, Token);
        var reviewJson = stored.ReviewJson;
        var evidence = JsonSerializer.Deserialize<PlanReview>(reviewJson!, JsonSerializerOptions.Web)!.Evidence;
        Assert.Equal(0.01m, Assert.Single(evidence.Plan.OpportunityItems).Amount);
        Assert.Equal(10.03m, Assert.Single(evidence.Deals).Amount);
        stored.CreatedAt = project.CreatedAt;
        project.OpportunityAmount = 42.01m;
        project.Stage = 2;
        buyer.Name = "更新姓名";
        await db.SaveChangesAsync(Token);

        var current = (await Get(client)).Plan!;
        Assert.False(current.LateEntry);
        Assert.Equal(stored.ReviewedAt, current.ReviewedAt);
        Assert.Equal(42.01m, Assert.Single(current.Opportunities).Amount);
        var entry = Assert.Single((await Entries(client)).Items, e => e.Id == saved.Id);
        Assert.Equal(42.01m, entry.CompletedAmount);
        var metrics = (await Overview(client)).Personal.Week.Metrics!.Opportunities;
        Assert.Equal((42.01m, 0.01m), (metrics.Amount, metrics.AmountGoal));
        Assert.Equal(metrics.Amount, Assert.Single(await Details(client, "personal", "opportunities")).Amount);
        Assert.Equal(stored.ReviewedAt, entry.ReviewedAt);
        var unchanged = await Save(client, input with { Version = saved.Version }, saved.Id);
        Assert.Equal(stored.ReviewedAt, unchanged.ReviewedAt);
        var amounts = input with { Version = unchanged.Version, PerformanceGoal = 50, GrossProfitGoal = 27,
            OpportunityItems = [Opportunity(customer, amount: 20_000.02m)] };
        var edited = await Save(client, amounts, saved.Id);
        Assert.Equal(stored.ReviewedAt, edited.ReviewedAt);
        Assert.Equal(review.Decisions, (await Review(client, saved.Id)).Review.Input!.Decisions);
        Assert.Equal(1, Assert.Single(edited.Projects).CurrentStage);
        var changed = await Save(client, amounts with { Version = edited.Version, Projects = [Promotion(project, 3)] }, saved.Id);
        Assert.Null(changed.ReviewedAt);
        await db.Entry(stored).ReloadAsync(Token);
        Assert.Null(stored.ReviewedAt);
        Assert.Equal(reviewJson, stored.ReviewJson);
        var revisions = JsonNode.Parse(stored.Revisions)!.AsArray();
        Assert.Equal([1L, 2L, 3L], revisions.Select(r => r!["version"]!.GetValue<long>()));
        Assert.Equal([1L, 1L, 27L], revisions.Select(r => r!["grossProfitGoal"]!.GetValue<long>()));
        Assert.Equal([0.01m, 0.01m, 20_000.02m], revisions.Select(r => r!["opportunityAmount"]!.GetValue<decimal>()));
        Assert.Equal(20_000.02m, revisions[2]!["targets"]!["opportunityItems"]![0]!["amount"]!.GetValue<decimal>());
    }

    [Fact]
    public async Task ConcurrentCreatesAndEditsHaveOneWinnerAndCannotMoveAcrossPeriods()
    {
        using var sales = await Login();
        var client = sales.Client;
        await SeedWeekParents(sales);
        var customer = Customer();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(customer);
        await db.SaveChangesAsync(Token);
        var creates = await Task.WhenAll(client.PostAsJsonAsync(Url, Week with { Date = "2024-12-30" }, Token),
            client.PostAsJsonAsync(Url, Week with { Date = "2025-01-05" }, Token));
        using var created = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Created);
        using var duplicate = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Conflict);
        var plan = (await created.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        var url = $"{Url}/{plan.Id}";
        var input = Week with { Version = plan.Version, PerformanceGoal = 10, OpportunityItems = [Opportunity(customer, "拜访")] };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input with { Date = "2025-01-06" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url,
            NonWeekly("month", Week.Date, 5, 10) with { Version = input.Version }, Token));
        var alternative = input with { PerformanceGoal = 50,
            OpportunityItems = [Opportunity(customer, "确认"), Opportunity(customer, "回访")] };
        var edits = await Task.WhenAll(client.PutAsJsonAsync(url, input, Token), client.PutAsJsonAsync(url, alternative, Token));
        using var updated = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(edits, r => r.StatusCode == HttpStatusCode.Conflict);
        var winner = (await updated.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        await Expect(HttpStatusCode.Conflict, client.PutAsJsonAsync(url, input, Token));
        var saved = (await Get(client)).Plan!;
        Assert.Equal(plan.Version + 1, saved.Version);
        var expected = updated == edits[0] ? input : alternative;
        Assert.Equal(expected.OpportunityItems!.Select(item => item.Name), saved.OpportunityItems.Select(item => item.Name));
        Assert.Equal(expected.PerformanceGoal, saved.PerformanceGoal);
        Assert.Equal(expected.OpportunityItems!.Sum(o => o.Amount), saved.OpportunityAmount);
        Assert.Equal(saved.OpportunityItems.Length, saved.OpportunityCount);
        Assert.Equal(winner.OpportunityItems, saved.OpportunityItems);
        Assert.Equal(winner.PerformanceGoal, saved.PerformanceGoal);
        Assert.Equal(winner.OpportunityAmount, saved.OpportunityAmount);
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
    public async Task PlansArePrivateEvenFromAdminsAndWeeklyTargetsOnlyRequireProjectAccess()
    {
        const string options = Url + "/options?type=project";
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
        var customer = Customer();
        var contact = SourceContact(customer);
        var team = Project(customer, admin.Id, "其他销售的项目", 4, DateTimeOffset.UtcNow);
        db.AddRange(customer, contact, team);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(employee, admin);
        var input = Week with { OpportunityItems = [Opportunity(customer)], Projects = [Promotion(team)],
            Breakthroughs = [Breakthrough(customer, contact)] };
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, input, Token));
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        var plan = await Save(client, input);
        Assert.Equal(customer.Id, Assert.Single(plan.OpportunityItems).CustomerId);
        Assert.Equal(contact.Id, Assert.Single(Assert.Single(plan.Breakthroughs).Contacts).Id);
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
        await Expect(HttpStatusCode.OK, client.GetAsync(options, Token));
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(Url + "/options?type=channel", Token));
        var customers = await client.GetFromJsonAsync<JsonElement>($"/api/sales-projects/customers?search={customer.FullName}", Token);
        Assert.Equal(customer.Id, Assert.Single(customers.EnumerateArray()).GetProperty("id").GetGuid());
        var contacts = await client.GetFromJsonAsync<JsonElement>($"/api/sales-projects/contacts?customerId={customer.Id}", Token);
        Assert.Equal(contact.Id, Assert.Single(contacts.EnumerateArray()).GetProperty("id").GetGuid());
        await Save(client, input with { Date = "2024-12-23" });
        var changed = await Save(client, update with { PerformanceGoal = 1 }, plan.Id);
        Assert.Equal(team.Id, Assert.Single(changed.Projects).Id);
        Assert.Equal(contact.Name, Assert.Single(Assert.Single((await Get(client)).Plan!.Breakthroughs).Contacts).Name);
        using var deny = await admin.Client.DeleteAsync(projects, Token);
        deny.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(get, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(options, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(Url, input with { Date = "2024-12-16" }, Token));
        await Expect(HttpStatusCode.Forbidden, client.PutAsJsonAsync(edit, update with { Version = changed.Version }, Token));
    }

    [Fact]
    public async Task InvalidPeriodsIncompleteWeeksAndClientSuppliedTotalsCannotBeSaved()
    {
        using var sales = await Login();
        var client = sales.Client;
        foreach (var query in new[] { "?date=2025-01-01", "?kind=month", "?kind=week&date=2025-02-29", "?kind=week&date=2025-1-2",
            "?kind=day&date=2025-01-01", "?kind=week&date=9999-12-31", "?kind=year&date=9999-02-01",
            "?kind=quarter&date=9999-10-01", "?kind=year&date=0001-12-31", "?kind=quarter&date=0001-02-01",
            "/options?type=user", "/options?type=customer", "/options?type=contact", "/options?type=channel",
            "/options?type=project&offset=-1", "/options?type=project&search=%00" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(Url + query, Token));

        await SeedWeekParents(sales); // A missing hierarchy must not mask invalid entry fields.
        var parents = (await Entries(client)).Items;
        object[] invalidEntries =
        [
            new { Week.Kind }, new { Week.Date }, new { kind = "day", Week.Date }, new { Week.Kind, date = "2025-02-29" },
            new { kind = "year", Week.Date, projects = Array.Empty<object>() }, new { Week.Kind, Week.Date, reviewedAt = "2025-01-06" },
            new { Week.Kind, Week.Date, userId = sales.Id }, new { Week.Kind, Week.Date, version = 0 },
            new { Week.Kind, Week.Date, completedAmount = 5 }, new { Week.Kind, Week.Date, completedPerformance = 5 },
            new { Week.Kind, Week.Date, completedGrossProfit = 5 }, new { Week.Kind, Week.Date, Week.GrossProfitGoal },
            new { Week.Kind, Week.Date, Week.PerformanceGoal }, Week
        ];
        foreach (var body in invalidEntries)
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, body, Token));
        Assert.Equal(parents, (await Entries(client)).Items);

        await RejectInvalidTargetFields(sales, Week);
        object[] invalid =
        [
            new { Week.Kind, Week.Date, performanceGoal = "1", Week.GrossProfitGoal,
                Week.OpportunityItems, Week.Projects, Week.Breakthroughs },
            Week with { Kind = "day" }, Week with { Date = "2025-02-29" }, Week with { Date = "0001-01-01" },
            Week with { OpportunityAmount = 0 }, Week with { OpportunityAmount = 1, PerformanceGoal = null },
            Week with { PerformanceGoal = -0.01m }, Week with { PerformanceGoal = 10000000000m },
            Week with { PerformanceGoal = 123.451m }, Week with { OpportunityItems = [null!] },
            Week with { Projects = [null!] }, Week with { Breakthroughs = [null!] }
        ];
        foreach (var body in invalid) await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(Url, body, Token));
        Assert.Null((await Get(client)).Plan);
        var plan = await Save(client, new { Week.Kind, Week.Date, performanceGoal = 0.01m, Week.GrossProfitGoal,
            Week.OpportunityItems, Week.Projects, Week.Breakthroughs });
        var edit = Week with { Version = plan.Version };
        var url = $"{Url}/{plan.Id}";
        await RejectInvalidPerformanceEdits(client, url, edit);
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, edit with { PerformanceGoal = 0.001m }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, edit with { OpportunityAmount = 1 }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url,
            new { edit.Kind, edit.Date, edit.Version, edit.PerformanceGoal, edit.GrossProfitGoal, edit.OpportunityItems,
                edit.Projects, edit.Breakthroughs, opportunityCount = 1 }, Token));
        var unchanged = (await Get(client)).Plan!;
        Assert.Equal(plan.Version, unchanged.Version);
        Assert.Equal(0.01m, unchanged.PerformanceGoal);
        Assert.Equal(0m, unchanged.OpportunityAmount);
    }

    [Fact]
    public async Task WeeklyAmountsRequireExplicitNonnegativeCentsAndBoundTheSumOnCreateAndEdit()
    {
        using var owner = await Login();
        await SeedWeekParents(owner);
        var client = owner.Client;
        var customer = Customer();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(customer);
        await db.SaveChangesAsync(Token);

        var max = Opportunity(customer, "扩容", 9_999_999_999.99m);
        var zero = Opportunity(customer, "续约", 0);
        var input = Week with { OpportunityItems = [max, zero] };
        async Task RejectInvalidAmounts(MarketingPlanModel? saved)
        {
            var body = JsonSerializer.SerializeToNode(input with { Version = saved?.Version }, JsonSerializerOptions.Web)!;
            Task Reject() => Expect(HttpStatusCode.BadRequest, saved == null ? client.PostAsJsonAsync(Url, body, Token) :
                client.PutAsJsonAsync($"{Url}/{saved.Id}", body, Token));
            var row = body["opportunityItems"]![0]!.AsObject();
            row.Remove("amount");
            await Reject();
            foreach (var raw in new[] { "null", "\"0.01\"", "true", "-0.01", "0.001", "10000.019", "10000000000" })
            {
                row["amount"] = JsonNode.Parse(raw);
                await Reject();
            }
            row["amount"] = max.Amount;
            body["opportunityItems"]![1]!["amount"] = 0.01m;
            await Reject();
        }

        await RejectInvalidAmounts(null);
        var plan = await Save(client, input);
        Assert.Equal(max.Amount, plan.OpportunityAmount);
        Assert.Equal(0m, plan.OpportunityItems[1].Amount);
        await RejectInvalidAmounts(plan);
        var split = await Save(client, input with { Version = plan.Version,
            OpportunityItems = [max with { Amount = max.Amount - 0.01m }, zero with { Amount = 0.01m }] }, plan.Id);
        Assert.Equal(max.Amount, split.OpportunityAmount);
        Assert.Equal(0.01m, (await Get(client)).Plan!.OpportunityItems[1].Amount);
        var edited = await Save(client, input with { Version = split.Version, OpportunityItems = [zero] }, plan.Id);
        Assert.Equal(1, edited.OpportunityCount);
        Assert.Equal(0m, edited.OpportunityAmount);
    }

    [Fact]
    public async Task WeeklyRowsRejectInvalidReferencesTextAndClientSuppliedSnapshots()
    {
        using var sales = await Login();
        await SeedWeekParents(sales);
        var customer = Customer();
        var other = Customer();
        var buyer = SourceContact(customer);
        var foreign = SourceContact(other);
        var project = Project(customer, sales.Id, "待推进", 1, DateTimeOffset.UtcNow);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, other, buyer, foreign, project);
        await db.SaveChangesAsync(Token);

        var opportunity = Opportunity(customer);
        var promotion = Promotion(project);
        var visit = Breakthrough(customer, buyer);
        Task Reject(object body) => Expect(HttpStatusCode.BadRequest, sales.Client.PostAsJsonAsync(Url, body, Token));
        foreach (var id in new[] { Guid.Empty, Guid.NewGuid() })
        {
            await Reject(Week with { OpportunityItems = [opportunity with { CustomerId = id }] });
            await Reject(Week with { Projects = [promotion with { Id = id }] });
            await Reject(Week with { Breakthroughs = [visit with { CustomerId = id }] });
            await Reject(Week with { Breakthroughs = [visit with { ContactIds = [buyer.Id, id] }] });
        }
        await Reject(Week with { Breakthroughs = [visit with { ContactIds = null! }] });
        await Reject(Week with { Breakthroughs = [Breakthrough(customer)] });
        await Reject(Week with { Breakthroughs = [Breakthrough(customer, buyer, buyer)] });
        await Reject(Week with { Breakthroughs = [Breakthrough(customer, buyer, foreign)] });
        await Reject(Week with { Breakthroughs = [Breakthrough(customer, foreign), Breakthrough(other, buyer)] });
        await Reject(Week with { Projects = [promotion, promotion with { TargetStage = 2 }] });
        foreach (var text in new string[] { null!, "", " \t\n ", "内\0嵌" })
            await Reject(Week with { OpportunityItems = [opportunity with { Name = text }] });
        await Reject(Week with { OpportunityItems = [opportunity with { Name = new string('字', 201) }] });
        foreach (var text in new string[] { null!, "", " \t\n ", "内\0嵌", new string('字', 1001) })
        {
            await Reject(Week with { OpportunityItems = [opportunity with { Description = text }] });
            await Reject(Week with { Projects = [promotion with { Description = text }] });
            await Reject(Week with { Breakthroughs = [visit with { Description = text }] });
        }
        var valid = Week with { OpportunityItems = [opportunity], Projects = [promotion], Breakthroughs = [visit] };
        foreach (var (array, field) in new[] { ("opportunityItems", "customerName"), ("projects", "stagePath"),
            ("projects", "followUpDate"), ("projects", "actualStage"), ("projects", "completed"),
            ("breakthroughs", "contacts"), ("breakthroughs", "followUpDate") })
        {
            var body = JsonSerializer.SerializeToNode(valid, JsonSerializerOptions.Web)!;
            body[array]![0]![field] = field switch
            {
                "stagePath" => new JsonArray(1, 4, 6), "contacts" => new JsonArray(),
                "actualStage" => JsonValue.Create(2), "completed" => JsonValue.Create(true),
                "customerName" => JsonValue.Create(other.FullName), _ => JsonValue.Create("2025-01-02")
            };
            await Reject(body);
        }
        Assert.Null((await Get(sales.Client)).Plan);
        await Save(sales.Client, valid);
    }

    [Fact]
    public async Task LimitsApplyIndependentlyToEachArrayAndEachContactSelectionAfterTrimmingText()
    {
        using var sales = await Login();
        await SeedWeekParents(sales);
        var customer = Customer();
        var people = Enumerable.Range(1, 101).Select(i => SourceContact(customer, $"联系人{i}")).ToArray();
        var rows = Enumerable.Range(1, 101).Select(i => Project(customer, sales.Id, $"项目{i}", i, DateTimeOffset.UtcNow)).ToArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(customer);
        db.CustomerContacts.AddRange(people);
        db.SalesProjects.AddRange(rows);
        await db.SaveChangesAsync(Token);

        var opportunities = rows.Select(p => Opportunity(customer, p.Name)).ToArray();
        var projects = rows.Select(p => Promotion(p)).ToArray();
        var visits = people.Select(c => Breakthrough(customer, c)).ToArray();
        var year = NonWeekly("year", Week.Date, 1, 2);
        foreach (var oversized in new[] { Week with { OpportunityItems = opportunities }, Week with { Projects = projects },
            Week with { Breakthroughs = visits }, Week with { Breakthroughs = [Breakthrough(customer, people)] },
            year with { Projects = projects }, year with { Breakthroughs = visits },
            year with { Breakthroughs = [Breakthrough(customer, people)] } })
            await Expect(HttpStatusCode.BadRequest, sales.Client.PostAsJsonAsync(Url, oversized, Token));

        var title = new string('名', 200);
        var description = new string('字', 1000);
        opportunities[0] = new(customer.Id, $" {title}\t", $" {description}\t", 0);
        projects[0] = projects[0] with { Description = $" {description}\t" };
        visits[0] = visits[0] with { Description = $" {description}\t" };
        var annual = await Save(sales.Client, year with { Projects = projects[..100], Breakthroughs = visits[..100] });
        Assert.Equal(100, annual.Projects.Length);
        Assert.Equal(100, annual.Breakthroughs.Length);
        var saved = await Save(sales.Client, Week with { OpportunityItems = opportunities[..100], Projects = projects[..100],
            Breakthroughs = visits[..100] });
        Assert.Equal(100, saved.OpportunityCount);
        Assert.Equal(990_000m, saved.OpportunityAmount);
        Assert.Equal(title, saved.OpportunityItems[0].Name);
        Assert.Equal(description, saved.OpportunityItems[0].Description);
        Assert.Equal(rows[..100].Select(p => p.Id), saved.Projects.Select(p => p.Id));
        Assert.Equal(description, saved.Projects[0].Description);
        Assert.Equal(people[..100].Select(c => c.Id), saved.Breakthroughs.Select(b => Assert.Single(b.Contacts).Id));
        Assert.Equal(description, saved.Breakthroughs[0].Description);
        var edit = Week with { Version = saved.Version, Breakthroughs = [Breakthrough(customer, people[..100])] };
        var updated = await Save(sales.Client, edit, saved.Id);
        Assert.Equal(0, updated.OpportunityCount);
        Assert.Equal(0m, updated.OpportunityAmount);
        Assert.Empty(updated.Projects);
        Assert.Equal(people[..100].Select(c => c.Id), Assert.Single(updated.Breakthroughs).Contacts.Select(c => c.Id));
    }

    [Fact]
    public async Task ProjectGoalsUseTheLockedStageAndRetainTheOriginalPathUntilRemovedOrRestarted()
    {
        using var sales = await Login();
        await SeedWeekParents(sales);
        var customer = Customer();
        var standard = Project(customer, sales.Id, "标准流程", 100, new(2024, 12, 1, 0, 0, 0, TimeSpan.Zero));
        standard.Stage = 3;
        var simple = Project(customer, sales.Id, "简化流程", 10, DateTimeOffset.UtcNow);
        simple.ProjectType = "under100k";
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, standard, simple);
        await db.SaveChangesAsync(Token);

        // The project may advance or roll back after selection. The submitted stage is display-only.
        var advance = Promotion(standard, 5) with { CurrentStage = 2 };
        var quote = Promotion(simple, 4);
        foreach (var invalid in new[] { advance with { CurrentStage = 0 }, advance with { CurrentStage = 7 },
            advance with { TargetStage = 2 }, advance with { TargetStage = 0 }, advance with { Restart = true },
            advance with { TargetStage = 8 }, quote with { TargetStage = 2 }, quote with { TargetStage = 5 } })
            await Expect(HttpStatusCode.BadRequest, sales.Client.PostAsJsonAsync(Url, Week with { Projects = [invalid] }, Token));
        var input = Week with { Projects = [advance, quote] };
        var saved = await Save(sales.Client, input with { Projects = [advance with { CurrentStage = 4, TargetStage = 3 }, quote] });
        Assert.Equal(StandardPath, saved.Projects[0].StagePath);
        Assert.Equal(SimplifiedPath, saved.Projects[1].StagePath);
        Assert.Equal((3, 3), (saved.Projects[0].CurrentStage, saved.Projects[0].TargetStage));
        Assert.Equal((1, 4), (saved.Projects[1].CurrentStage, saved.Projects[1].TargetStage));

        // A live project can advance, or change its workflow before its first transition.
        standard.Stage = 5;
        simple.ProjectType = "other";
        await db.SaveChangesAsync(Token);
        var edit = input with { Version = saved.Version };
        var url = $"{Url}/{saved.Id}";
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync(url,
            edit with { Projects = [advance, quote with { TargetStage = 2 }] }, Token));
        var retained = await Save(sales.Client, edit, saved.Id);
        Assert.Equal(3, retained.Projects[0].CurrentStage);
        Assert.Equal(SimplifiedPath, retained.Projects[1].StagePath);
        Assert.All(retained.Projects, p => Assert.Null(p.FollowUpDate));
        Assert.Equal(5, retained.Projects[0].ActualStage);
        Assert.False(retained.Projects[0].Completed);
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync(url, edit with { Version = retained.Version,
            Projects = [advance with { Restart = true, TargetStage = 4 }] }, Token));
        Complete(standard, saved.End, 98.76m);
        await db.SaveChangesAsync(Token);
        var closed = await Save(sales.Client, edit with { Version = retained.Version, PerformanceGoal = 123 }, saved.Id);
        Assert.Equal(98.76m, closed.CompletedPerformance);
        Assert.Equal((3, 5), (closed.Projects[0].CurrentStage, closed.Projects[0].TargetStage));
        Assert.Null(closed.Projects[0].FollowUpDate);
        Assert.Equal(SimplifiedPath, (await Get(sales.Client)).Plan!.Projects[1].StagePath);
        var changed = await Save(sales.Client, edit with { Version = closed.Version,
            Projects = [quote with { TargetStage = 6, Description = "进入项目完结" }, advance] }, saved.Id);
        Assert.Equal(simple.Id, changed.Projects[0].Id);
        Assert.Equal(6, changed.Projects[0].TargetStage);
        Assert.Equal("进入项目完结", changed.Projects[0].Description);
        Assert.Equal(SimplifiedPath, changed.Projects[0].StagePath);
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync(url, edit with { Version = changed.Version,
            Projects = [advance with { Restart = true, TargetStage = 7 }] }, Token));
        simple.Stage = 2;
        await db.SaveChangesAsync(Token);
        var restarted = await Save(sales.Client, edit with { Version = changed.Version,
            Projects = [quote with { Restart = true, TargetStage = 2 }] }, saved.Id);
        var fresh = Assert.Single(restarted.Projects);
        Assert.Equal((2, 2), (fresh.CurrentStage, fresh.TargetStage));
        Assert.Equal(StandardPath, fresh.StagePath);
        var cleared = await Save(sales.Client, Week with { Version = restarted.Version }, saved.Id);
        Assert.Empty(cleared.Projects);
        Assert.Equal(98.76m, cleared.CompletedPerformance);
        await Expect(HttpStatusCode.BadRequest, sales.Client.PutAsJsonAsync(url,
            Week with { Version = cleared.Version, Projects = [advance] }, Token));
        simple.Stage = 3;
        await db.SaveChangesAsync(Token);
        var reselected = await Save(sales.Client, Week with { Version = cleared.Version, Projects = [quote] }, saved.Id);
        Assert.Equal(3, Assert.Single(reselected.Projects).CurrentStage);
    }

    [Fact]
    public async Task NewDatabaseEnforcesPeriodStartsIndependentAmountsWorkShapesAndEmptyEntries()
    {
        using var owner = await Login();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.True(await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'MarketingPlans' AND column_name = 'PerformanceGoal'
                AND data_type = 'numeric' AND is_nullable = 'NO') AS "Value"
            """).SingleAsync(Token));
        Assert.True(await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                AND table_name = 'MarketingPlans' AND column_name = 'GrossProfitGoal'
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
            await Reject(new() { Kind = kind, Start = new(2025, month, day), Version = 1, GrossProfitGoal = 1 },
                "CK_MarketingPlans_Period");

        static string Work(int current, int target, string path) => $$"""
            {"opportunityItems":[],"projects":[{"id":"00000000-0000-0000-0000-000000000001",
             "currentStage":{{current}},"targetStage":{{target}},"stagePath":{{path}},"description":"推进"}],"breakthroughs":[]}
            """;
        const string opportunity = """
            {"opportunityItems":[{"customerId":"00000000-0000-0000-0000-000000000001",
             "customerName":"客户","name":"商机","description":"确认需求","amount":0}],"projects":[],"breakthroughs":[]}
            """;
        var start = new DateOnly(2024, 1, 1); // A Monday shared by all four periods.
        foreach (var kind in new[] { "year", "quarter", "month", "week" })
        {
            foreach (var invalid in new[] { -0.01m, 0.001m, 10000000000m })
            {
                await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = 1, PerformanceGoal = invalid });
                await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = 1, OpportunityAmount = invalid });
            }
            foreach (var invalid in new[] { -1L, 0L, 10_000_000_000L })
                await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = invalid });
            await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = 1, OpportunityCount = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = 1, Content = opportunity });
            await Reject(new() { Kind = kind, Start = start, Version = -1, GrossProfitGoal = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 0, GrossProfitGoal = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 0, PerformanceGoal = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 0, OpportunityAmount = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 0, OpportunityCount = 1 });
            await Reject(new() { Kind = kind, Start = start, Version = 0, Content = Work(1, 4, "[1,4,6]") });
            if (kind != "week") await Reject(new() { Kind = kind, Start = start, Version = 1, GrossProfitGoal = 1,
                OpportunityCount = 1, Content = opportunity });
        }
        foreach (var invalid in new[]
        {
            Work(1, 4, "[1,4]"), Work(1, 6, "[1,4,6,7]"), Work(7, 7, "[1,4,6]"),
            Work(6, 4, "[1,4,6]"), Work(1, 5, "[1,4,6]"), Work(1, 8, "[1,2,3,4,5,6]")
        })
            await Reject(new() { Kind = "week", Start = start, Version = 1, GrossProfitGoal = 1, Content = invalid });
        await Reject(new() { Kind = "week", Start = start, Version = 1, GrossProfitGoal = 1, OpportunityAmount = 1 });
        await Reject(new() { Kind = "week", Start = start, Version = 1, GrossProfitGoal = 1, OpportunityCount = -1 });
        await Reject(new() { Kind = "week", Start = start, Version = 1, GrossProfitGoal = 1, OpportunityCount = 101 });
        foreach (var (items, total) in new (string Items, decimal Total)[]
        {
            ("[{}]", 0), ("""[{"amount":null}]""", 0), ("""[{"amount":"10000"}]""", 10_000),
            ("""[{"amount":[10000]}]""", 10_000), ("""[{"amount":0.01}]""", 0),
            ("""[{"amount":0.001},{"amount":0.009}]""", 0.01m),
            ("""[{"amount":-0.01},{"amount":0.02}]""", 0.01m),
            ("""[{"amount":10000},{"amount":20000}]""", 20_000),
            ("""[{"amount":9999990000},{"amount":10000}]""", 10_000_000_000m)
        })
        {
            await Reject(new() { Kind = "week", Start = start, Version = 1, GrossProfitGoal = 1, OpportunityAmount = total,
                OpportunityCount = JsonNode.Parse(items)!.AsArray().Count,
                Content = $$"""{"opportunityItems":{{items}},"projects":[],"breakthroughs":[]}""" });
        }
        var overflow = Enumerable.Repeat(new { id = Guid.NewGuid() }, 101);
        foreach (var content in new[]
        {
            """{"projects":[],"breakthroughs":[]}""",
            """{"opportunityItems":[],"projects":null,"breakthroughs":[]}""",
            """{"opportunityItems":[],"projects":[],"breakthroughs":[null]}""",
            """{"opportunityItems":[],"projects":[],"breakthroughs":[],"tasks":[]}""",
            JsonSerializer.Serialize(new { opportunityItems = Array.Empty<object>(), projects = overflow, breakthroughs = Array.Empty<object>() }),
            JsonSerializer.Serialize(new { opportunityItems = Array.Empty<object>(), projects = Array.Empty<object>(), breakthroughs = overflow })
        })
            await Reject(new() { Kind = "month", Start = start, Version = 1, GrossProfitGoal = 1, Content = content });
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
        projects[1].ProjectType = "other";
        projects[4].ProjectType = "renewal";
        projects[4].Stage = 6;
        projects[2].Name += "%";
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(customer);
        db.SalesProjects.AddRange(projects);
        await db.SaveChangesAsync(Token);

        async Task<MarketingOptions> Search(string term, int offset = 0)
        {
            var url = $"{Url}/options?type=project&search={Uri.EscapeDataString(term)}&offset={offset}";
            var json = await employee.Client.GetFromJsonAsync<JsonElement>(url, Token);
            Only(json, "items", "total");
            foreach (var option in json.GetProperty("items").EnumerateArray()) Only(option, "id", "name", "code", "currentStage", "stagePath");
            return json.Deserialize<MarketingOptions>(JsonSerializerOptions.Web)!;
        }
        var first = await Search(prefix.ToLowerInvariant());
        Assert.Equal(31, first.Total);
        Assert.Equal(30, first.Items.Length);
        Assert.Equal(projects[1..].Reverse().Take(30).Select(p => p.Id), first.Items.Select(p => p.Id));
        var last = await Search(prefix, 30);
        Assert.Equal(31, last.Total);
        var standard = Assert.Single(last.Items);
        Assert.Equal(projects[1].Id, standard.Id);
        Assert.Equal(1, standard.CurrentStage);
        Assert.Equal(StandardPath, standard.StagePath);
        var match = projects[4];
        var simplified = Assert.Single((await Search(match.Code.ToLowerInvariant())).Items);
        Assert.Equal((match.Id, match.Name, match.Code, 6), (simplified.Id, simplified.Name, simplified.Code, simplified.CurrentStage));
        Assert.Equal(SimplifiedPath, simplified.StagePath);
        Assert.Equal(projects[2].Id, Assert.Single((await Search(projects[2].Name)).Items).Id);

        await SeedWeekParents(employee);
        employee.Client.DefaultRequestHeaders.Add(Csrf, (await Get(employee.Client)).RequestToken);
        var selection = new MarketingProjectInput(simplified.Id, simplified.CurrentStage, 7, "完成续约");
        await Expect(HttpStatusCode.BadRequest, employee.Client.PostAsJsonAsync(Url,
            Week with { Projects = [selection with { TargetStage = 4 }] }, Token));
        var plan = await Save(employee.Client, Week with { Projects = [selection with { TargetStage = 6 }] });
        var closing = Assert.Single(plan.Projects);
        Assert.Equal((6, 6), (closing.CurrentStage, closing.TargetStage));
        Assert.False(closing.Completed); // No follow-up this week.
        var edited = await Save(employee.Client, Week with { Version = plan.Version, Projects = [selection] }, plan.Id);
        var selected = Assert.Single(edited.Projects);
        Assert.Equal((6, 7), (selected.CurrentStage, selected.TargetStage));
        Assert.Equal(SimplifiedPath, selected.StagePath);
    }
}
