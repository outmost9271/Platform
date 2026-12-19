using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class MarketingPlansTests
{
    private const string TargetsUrl = Url + "/follow-up-targets";
    private sealed record TargetPage(string RequestToken, MarketingFollowUpTarget[] Planned, MarketingFollowUpTarget[] Items,
        int Total, int Page);

    private static async Task<TargetPage> Targets(HttpClient client, string type, string search, int page = 1,
        string date = "2025-01-01")
    {
        var url = $"{TargetsUrl}?type={type}&date={date}&search={Uri.EscapeDataString(search)}&page={page}";
        var json = await client.GetFromJsonAsync<JsonElement>(url, Token);
        Only(json, "requestToken", "planned", "items", "total", "page");
        foreach (var group in new[] { "planned", "items" })
            foreach (var item in json.GetProperty(group).EnumerateArray())
                Only(item, "id", "name", "code", "customerName", "completed", "lastDate");
        var result = json.Deserialize<TargetPage>(JsonSerializerOptions.Web)!;
        Assert.NotEmpty(result.RequestToken);
        Assert.Equal(page, result.Page);
        return result;
    }

    private static void SetFollowUps(SalesProject project, Guid author, params DateOnly[] dates)
    {
        var content = new ProjectContent();
        foreach (var date in dates)
            content.FollowUps.Add(new(Guid.NewGuid(), date, "跟进正文", "下次联系", author, "同事", DateTimeOffset.UtcNow,
                [new(project.ContactIds[0], project.ContactNames[0])], []));
        project.Write(content);
    }

    [Fact]
    public async Task FollowUpTargetsRequireCurrentGrantsAndRejectOtherScopesEvenForAdmins()
    {
        const string week = TargetsUrl + "?date=2025-01-01&type=";
        using var anonymous = factory.CreateClient();
        using var admin = await Login();
        using var sales = await Login(Role.User);
        var client = sales.Client;
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(week + "project", Token));
        await Grant(admin.Client, sales.Id, PermissionCatalog.ChannelsAccess);
        foreach (var type in new[] { "project", "customer", "channel" })
            await Expect(HttpStatusCode.Forbidden, client.GetAsync(week + type, Token));
        var projects = await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        var result = await client.GetFromJsonAsync<TargetPage>(week + "channel", Token);
        Assert.Equal(1, result!.Page);
        Assert.Empty(result.Planned);
        Assert.Empty((await Entries(client)).Items);
        foreach (var query in new[] { "user", $"project&userId={sales.Id}", $"customer&memberId={sales.Id}", "channel&scope=team",
            "project&type=customer", "customer&date=2025-01-02", "project&page=1&page=2", "channel&page=0",
            "project&search=%00", "customer&search=a&search=b" })
            await Expect(HttpStatusCode.BadRequest, admin.Client.GetAsync(week + query, Token));
        foreach (var date in new[] { "2025-02-29", "2025-1-1", "2025-01-01%00", "9999-12-31" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync($"{TargetsUrl}?type=project&date={date}", Token));
        using var revoke = await admin.Client.DeleteAsync(projects, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(week + "channel", Token));
    }

    [Fact]
    public async Task FollowUpTargetsLimitProjectsToWritableRowsAndUseOnlyTheActorsWeekForProgress()
    {
        using var admin = await Login();
        using var sales = await Login(Role.User);
        await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        var client = sales.Client;
        var prefix = $"Acme{Guid.NewGuid():N}";
        var customer = Customer();
        SalesProject Row(string name, Session owner) => Project(customer, owner.Id, prefix + name, 100, DateTimeOffset.UtcNow);
        var done = Row("A", sales);
        var waiting = Row("B", sales);
        var closed = Row("C", sales);
        var foreign = Row("D", admin);
        var outside = Row("E", sales);
        var monday = new DateOnly(2024, 12, 30);
        var sunday = monday.AddDays(6);
        SetFollowUps(done, admin.Id, sunday.AddDays(1), sunday, monday);
        SetFollowUps(waiting, admin.Id, sunday.AddDays(1), monday.AddDays(-1));
        SetFollowUps(outside, sales.Id, monday);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, done, waiting, closed, foreign, outside, ProjectContact(done), ProjectContact(waiting), ProjectContact(outside));
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales, admin);
        await Save(admin.Client, Week with { ProjectIds = [outside.Id] });

        var missing = await Targets(client, "project", prefix);
        Assert.Empty(missing.Planned);
        Assert.Equal(4, missing.Total);
        Assert.Contains(missing.Items, t => t.Id == outside.Id && !t.Completed && t.LastDate == null);
        Assert.DoesNotContain(missing.Items, t => t.Id == foreign.Id);
        client.DefaultRequestHeaders.Add(Csrf, missing.RequestToken);
        await Save(client, Week with { ProjectIds = [done.Id, waiting.Id, closed.Id, foreign.Id] });
        closed.Stage = 6;
        closed.Result = "won";
        closed.CompletedDate = sunday;
        await db.SaveChangesAsync(Token);

        var matches = await Targets(client, "project", $" {prefix.ToLowerInvariant()} ", date: "2025-01-05");
        Assert.Equal([new MarketingFollowUpTarget(waiting.Id, waiting.Name, waiting.Code, customer.FullName, false, null),
            new MarketingFollowUpTarget(done.Id, done.Name, done.Code, customer.FullName, true, sunday)], matches.Planned);
        Assert.Equal(1, matches.Total);
        Assert.Equal(new MarketingFollowUpTarget(outside.Id, outside.Name, outside.Code, customer.FullName, false, null),
            Assert.Single(matches.Items));
        var byCustomer = await Targets(client, "project", customer.FullName, date: "2024-12-30");
        Assert.Equal(matches.Planned, byCustomer.Planned);
        Assert.Equal(matches.Items, byCustomer.Items);
        var byCode = await Targets(client, "project", done.Code.ToLowerInvariant());
        Assert.Equal(matches.Planned[1], Assert.Single(byCode.Planned));
        Assert.Empty(byCode.Items);
        Assert.Equal(0, byCode.Total);

        var own = await Targets(admin.Client, "project", prefix);
        Assert.Equal(matches.Items[0] with { Completed = true, LastDate = monday }, Assert.Single(own.Planned));
        Assert.Equal(3, own.Total);
        Assert.Equal(new[] { done.Id, waiting.Id, foreign.Id }.Order(), own.Items.Select(t => t.Id).Order());
    }

    [Fact]
    public async Task FollowUpTargetsGroupAllSelectedCustomersOnceAndUseIndependentDatesInsideAndOutsideThePlan()
    {
        using var admin = await Login();
        using var sales = await Login(Role.User);
        await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        var client = sales.Client;
        var prefix = $"计划客户{Guid.NewGuid():N}";
        var alias = $"Alias{Guid.NewGuid():N}";
        var shared = new Customer { FullName = prefix + "A" };
        var foreign = new Customer { FullName = prefix + "B", ShortName = alias + "甲" };
        var closed = new Customer { FullName = prefix + "C" };
        var outside = new Customer { FullName = prefix + "D", ShortName = alias + "乙" };
        SalesProject Row(Customer customer, Session owner) => Project(customer, owner.Id, "关联项目", 100, DateTimeOffset.UtcNow);
        var first = Row(shared, sales);
        var second = Row(shared, admin);
        var colleague = Row(foreign, admin);
        var completed = Row(closed, sales);
        SetFollowUps(first, admin.Id, new DateOnly(2025, 1, 5));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(shared, foreign, closed, outside, first, ProjectContact(first), second, colleague, completed, Row(shared, sales));
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales);
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        await Save(client, Week with { ProjectIds = [first.Id, second.Id, colleague.Id, completed.Id] });
        completed.Stage = 6;
        completed.Result = "lost";
        completed.CompletedDate = new(2025, 1, 2);
        await db.SaveChangesAsync(Token);

        Task Follow(Customer customer, string date) => Expect(HttpStatusCode.Created,
            admin.Client.PostAsJsonAsync($"/api/customers/{customer.Id}/follow-ups",
                new { date, content = "独立跟进", followUpType = CustomerFollowUp.OpportunitySource, channelIds = Array.Empty<Guid>() }, Token));
        await Follow(foreign, "2025-01-10");
        await Follow(foreign, "2024-12-15");
        await Follow(closed, "2025-01-03");
        await Follow(outside, "2024-11-30");

        var matches = await Targets(client, "customer", prefix);
        Assert.Equal([new MarketingFollowUpTarget(shared.Id, shared.FullName, null, null, false, null),
            new MarketingFollowUpTarget(foreign.Id, foreign.FullName, null, null, false, new(2025, 1, 10)),
            new MarketingFollowUpTarget(closed.Id, closed.FullName, null, null, false, new(2025, 1, 3))], matches.Planned);
        Assert.Equal(1, matches.Total);
        Assert.Equal(new MarketingFollowUpTarget(outside.Id, outside.FullName, null, null, false, new(2024, 11, 30)),
            Assert.Single(matches.Items));
        var byAlias = await Targets(client, "customer", alias.ToLowerInvariant());
        Assert.Equal(matches.Planned[1], Assert.Single(byAlias.Planned));
        Assert.Equal(matches.Items, byAlias.Items);
        var nextWeek = await Targets(client, "customer", prefix, date: "2025-01-06");
        Assert.Empty(nextWeek.Planned);
        Assert.Equal(4, nextWeek.Total);
        Assert.Equal(matches.Planned.Concat(matches.Items).OrderBy(t => t.Id), nextWeek.Items.OrderBy(t => t.Id));
    }

    [Fact]
    public async Task FollowUpTargetsPageOnlyOtherChannelsAndSearchLiveNamesAndVendorsAfterDeletion()
    {
        using var admin = await Login();
        using var sales = await Login(Role.User);
        await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        var client = sales.Client;
        const string url = TargetsUrl + "?type=channel&date=2025-01-01";
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
        var grant = await Grant(admin.Client, sales.Id, PermissionCatalog.ChannelsAccess);
        var prefix = $"候选渠道{Guid.NewGuid():N}";
        var vendor = $"Vendor{Guid.NewGuid():N}%_";
        var channels = Enumerable.Range(0, 63).Select(i =>
        {
            var channel = Channel();
            channel.FullName = $"{prefix}{i:D2}";
            channel.CreatedAt = DateTimeOffset.UnixEpoch;
            return channel;
        }).ToArray();
        channels[0].MainVendors = channels[32].MainVendors = vendor + "厂商";
        channels[1].MainVendors = vendor[..^2] + "AB";
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Channels.AddRange(channels);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales);
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        await Save(client, Week with { ChannelIds = channels[..32].Select(c => c.Id).ToArray() });
        await Expect(HttpStatusCode.NoContent, admin.Client.DeleteAsync($"/api/channels/{channels[31].Id}", Token));
        Task Follow(int index, string date) => Expect(HttpStatusCode.Created,
            admin.Client.PostAsJsonAsync($"/api/channels/{channels[index].Id}/follow-ups", new { date, content = "渠道跟进" }, Token));
        await Follow(0, "2024-12-30");
        await Follow(0, "2025-01-05");
        await Follow(0, "2025-01-06");
        await Follow(1, "2024-12-29");
        await Follow(32, "2025-01-01");

        var first = await Targets(client, "channel", prefix);
        var last = await Targets(client, "channel", prefix, 2);
        Assert.Equal(channels[1..31].Select(c => c.Id).Append(channels[0].Id), first.Planned.Select(t => t.Id));
        Assert.Equal(first.Planned, last.Planned);
        Assert.Equal(new MarketingFollowUpTarget(channels[0].Id, channels[0].FullName, null, null, true, new(2025, 1, 5)),
            Assert.Single(first.Planned, t => t.Completed));
        Assert.Null(first.Planned[0].LastDate);
        Assert.Equal(31, first.Total);
        Assert.Equal(first.Total, last.Total);
        Assert.Equal(30, first.Items.Length);
        Assert.Single(last.Items);
        Assert.Equal(channels[32..].Select(c => c.Id).Order(), first.Items.Concat(last.Items).Select(t => t.Id));
        var byVendor = await Targets(client, "channel", vendor.ToLowerInvariant());
        Assert.Equal(first.Planned[^1], Assert.Single(byVendor.Planned));
        Assert.Equal(1, byVendor.Total);
        Assert.Equal(new MarketingFollowUpTarget(channels[32].Id, channels[32].FullName, null, null, false, null),
            Assert.Single(byVendor.Items));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
    }
}
