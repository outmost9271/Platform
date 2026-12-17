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
    private sealed record Envelope(string RequestToken, MarketingPlanModel? Plan);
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
        Assert.Equal(7, item.EnumerateObject().Count());
        return new(item.GetProperty("id").GetGuid(), item.GetProperty("kind").GetString()!,
            item.GetProperty("start").Deserialize<DateOnly>(), item.GetProperty("end").Deserialize<DateOnly>(),
            item.GetProperty("version").GetInt64(), item.GetProperty("opportunityCount").GetInt32(),
            item.GetProperty("opportunityAmount").GetDecimal());
    }

    private static async Task<(string RequestToken, MarketingPlanEntry[] Items)> Entries(HttpClient client)
    {
        var result = await client.GetFromJsonAsync<JsonElement>(EntriesUrl, Token);
        Assert.Equal(2, result.EnumerateObject().Count());
        return (result.GetProperty("requestToken").GetString()!, result.GetProperty("items").EnumerateArray().Select(ReadEntry).ToArray());
    }

    private async Task<Session> Login(Role role = Role.Admin)
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, role);
        if (role == Role.Admin) client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        return new(client, user.Id);
    }

    private static async Task<MarketingPlanModel> Save(HttpClient client, MarketingPlanInput input, Guid? id = null)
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
        await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, input, Token));
        client.DefaultRequestHeaders.Add(Csrf, requestToken);

        var creates = await Task.WhenAll(client.PostAsJsonAsync(EntriesUrl, input, Token),
            client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, date = "2025-01-05" }, Token));
        using var created = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Created);
        using var duplicate = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Conflict);
        var entry = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        Assert.Equal(new MarketingPlanEntry(entry.Id, "week", new(2024, 12, 30), new(2025, 1, 5), 0, 0, 0), entry);
        Assert.Equal(entry, Assert.Single((await Entries(client)).Items));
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
        Assert.Equal(entry with { Version = 1 }, Assert.Single((await Entries(client)).Items));

        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(EntriesUrl, Token));
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(EntriesUrl, input, Token));
    }

    [Fact]
    public async Task EntriesMixFilledAndUnfilledPeriodsNewestFirstWithWeekBeforeMonthOnTheSameStart()
    {
        using var sales = await Login();
        var client = sales.Client;
        var latest = await Save(client, Week with { OpportunityCount = 3, OpportunityAmount = 12.34m, Tasks = [new("拜访", true)] });
        using var created = await client.PostAsJsonAsync(EntriesUrl, new { kind = "month", date = "2024-04-29" }, Token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var month = ReadEntry(await created.Content.ReadFromJsonAsync<JsonElement>(Token));
        Assert.Equal(new MarketingPlanEntry(month.Id, "month", new(2024, 4, 1), new(2024, 4, 30), 0, 0, 0), month);
        var week = await Save(client, Week with { Date = "2024-04-07" });
        await Expect(HttpStatusCode.Conflict, client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        Assert.Equal([new MarketingPlanEntry(latest.Id, "week", latest.Start, latest.End, 1, 3, 12.34m),
            new MarketingPlanEntry(week.Id, "week", month.Start, new(2024, 4, 7), 1, 0, 0), month], (await Entries(client)).Items);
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

        var month = await Save(client, Week with { Kind = "month", Date = "2025-01-31" });
        Assert.Equal(new DateOnly(2025, 1, 1), month.Start);
        Assert.Equal(new DateOnly(2025, 1, 31), month.End);
        Assert.Equal([after.Id, closed.Id], month.Opportunities.Select(p => p.Id));
        Assert.Equal(month.Id, (await Get(client, "month")).Plan!.Id);
        var leap = await Save(client, Week with { Kind = "month", Date = "2024-02-29" });
        Assert.Equal(new DateOnly(2024, 2, 29), leap.End);

        converted.OpportunityAmount = 45.67m;
        closed.OwnerId = other.Id;
        team.OwnerId = sales.Id;
        await db.SaveChangesAsync(Token);
        var refreshed = (await Get(client)).Plan!;
        Assert.Equal(2, refreshed.Opportunities.Length);
        Assert.Equal(48.67m, refreshed.Opportunities.Sum(p => p.Amount));
        Assert.Equal(plan.Version, refreshed.Version);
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
        var creates = await Task.WhenAll(client.PostAsJsonAsync(Url, Week with { Date = "2024-12-30" }, Token),
            client.PostAsJsonAsync(Url, Week with { Date = "2025-01-05" }, Token));
        using var created = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Created);
        using var duplicate = Assert.Single(creates, r => r.StatusCode == HttpStatusCode.Conflict);
        var plan = (await created.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        var url = $"{Url}/{plan.Id}";
        var input = Week with { Version = plan.Version, Tasks = [new("拜访", true)] };
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, Week, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input with { Date = "2025-01-06" }, Token));
        await Expect(HttpStatusCode.BadRequest, client.PutAsJsonAsync(url, input with { Kind = "month" }, Token));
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
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(Url, input with { Kind = "month" }, Token));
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
            "?kind=year&date=2025-01-01", "?kind=week&date=9999-12-31", "/options?type=user", "/options?type=project&offset=-1" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(Url + query, Token));

        object[] invalidEntries =
        [
            new { Week.Kind }, new { Week.Date }, new { kind = "year", Week.Date }, new { Week.Kind, date = "2025-02-29" },
            new { Week.Kind, Week.Date, userId = sales.Id }, new { Week.Kind, Week.Date, version = 0 }, Week
        ];
        foreach (var body in invalidEntries)
            await Expect(HttpStatusCode.BadRequest, client.PostAsJsonAsync(EntriesUrl, body, Token));
        Assert.Empty((await Entries(client)).Items);

        var title = new string('字', 200);
        var tasks = Enumerable.Repeat(new MarketingTask($" {title} ", false), 50).ToArray();
        object[] invalid =
        [
            new { Week.Kind, Week.Date, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.ProjectIds, Week.ChannelIds, Week.Tasks },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds,
                tasks = new[] { new { title = "没有完成标志" } } },
            new { Week.Kind, Week.Date, Week.OpportunityCount, Week.OpportunityAmount, Week.ProjectIds, Week.ChannelIds, Week.Tasks, userId = sales.Id },
            Week with { Kind = "quarter" }, Week with { Date = "2025-02-29" }, Week with { Date = "0001-01-01" },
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
        var plan = new MarketingPlan { UserId = owner, Kind = "month", Start = new(2025, 1, 1), Version = 1, OpportunityAmount = 1.25m,
            Content = """{"projects":[],"channels":[],"tasks":[]}""" };
        db.MarketingPlans.Add(plan);
        await db.SaveChangesAsync(Token);
        await MarketingPlanSchema.EnsureAsync(db);
        Assert.Equal(owner, await db.SalesProjects.Select(p => p.OwnerId).SingleAsync(Token));
        var saved = await db.MarketingPlans.AsNoTracking().SingleAsync(Token);
        Assert.Equal(plan.Id, saved.Id);
        Assert.Equal(plan.OpportunityAmount, saved.OpportunityAmount);
        Assert.Equal(plan.Content, saved.Content);
        plan.Start = plan.Start.AddDays(1);
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        Assert.Equal("CK_MarketingPlans_Period", Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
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
