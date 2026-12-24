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
        string date = "2025-01-01", string? kind = null)
    {
        var url = $"{TargetsUrl}?type={type}&date={date}&search={Uri.EscapeDataString(search)}&page={page}";
        if (kind != null) url += $"&kind={kind}";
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
        foreach (var type in new[] { "project", "customer" })
            await Expect(HttpStatusCode.Forbidden, client.GetAsync(week + type, Token));
        var projects = await Grant(admin.Client, sales.Id, PermissionCatalog.ProjectsAccess);
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(week + "channel", Token));
        var result = await client.GetFromJsonAsync<TargetPage>(week + "customer", Token);
        Assert.Equal(1, result!.Page);
        Assert.Empty(result.Planned);
        Assert.Empty((await Entries(client)).Items);
        foreach (var query in new[] { "channel", "user", $"project&userId={sales.Id}", $"customer&memberId={sales.Id}", "project&scope=team",
            "project&type=customer", "customer&date=2025-01-02", "project&page=1&page=2", "customer&page=0",
            "project&search=%00", "customer&search=a&search=b", "customer&kind=", "customer&kind=day",
            "customer&kind=week&kind=month", "project&kind=year", "project&kind=quarter", "project&kind=month" })
            await Expect(HttpStatusCode.BadRequest, admin.Client.GetAsync(week + query, Token));
        foreach (var date in new[] { "2025-02-29", "2025-1-1", "2025-01-01%00", "9999-12-31" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync($"{TargetsUrl}?type=project&date={date}", Token));
        using var revoke = await admin.Client.DeleteAsync(projects, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(week + "customer", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(week + "customer&kind=month", Token));
    }

    [Fact]
    public async Task CustomerPriorityUsesOnlyTheActorsExactPeriodEvenWhenTheDefaultWeekCrossesNewYear()
    {
        using var sales = await Login();
        using var other = await Login();
        var prefix = $"周期客户{Guid.NewGuid():N}";
        var weekly = new Customer { FullName = prefix + "周" };
        var annual = new Customer { FullName = prefix + "年" };
        var quarterly = new Customer { FullName = prefix + "季" };
        var monthly = new Customer { FullName = prefix + "月" };
        var contact = SourceContact(quarterly);
        var project = Project(annual, other.Id, "年度项目", 1, DateTimeOffset.UtcNow);
        var shared = Project(monthly, sales.Id, "月度项目", 2, DateTimeOffset.UtcNow);
        var buyer = ProjectContact(shared);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(weekly, annual, quarterly, monthly, contact, project, shared, buyer);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales);
        await Save(sales.Client, Week with { OpportunityItems = [Opportunity(weekly)] });
        var year = NonWeekly("year", "2025-01-31", 10, 20);
        await Save(other.Client, year with { Projects = [Promotion(shared)] });
        Assert.Empty((await Targets(sales.Client, "customer", prefix, kind: "year")).Planned);
        await Save(sales.Client, year with { Projects = [Promotion(project)] });
        await Save(sales.Client, year with { Kind = "quarter", Breakthroughs = [Breakthrough(quarterly, contact)] });
        await Save(sales.Client, year with { Kind = "month", Projects = [Promotion(shared)],
            Breakthroughs = [Breakthrough(monthly, buyer)] });

        foreach (var (kind, expected) in new[] { ("year", annual), ("quarter", quarterly), ("month", monthly), ("week", weekly) })
        {
            var page = await Targets(sales.Client, "customer", prefix, kind: kind);
            Assert.Equal(expected.Id, Assert.Single(page.Planned).Id);
            Assert.Equal(3, page.Total);
            Assert.DoesNotContain(page.Items, t => t.Id == expected.Id);
        }
        Assert.Equal(weekly.Id, Assert.Single((await Targets(sales.Client, "customer", prefix)).Planned).Id);
        Assert.Empty((await Targets(sales.Client, "customer", prefix, date: "2025-02-01", kind: "month")).Planned);
        Assert.Empty((await Targets(sales.Client, "customer", prefix, date: "2024-12-31", kind: "year")).Planned);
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
        SalesProject Row(string name, Session owner) =>
            Project(customer, owner.Id, prefix + name, 100, new(2024, 12, 1, 0, 0, 0, TimeSpan.Zero));
        var done = Row("A", sales);
        var waiting = Row("B", sales);
        var closed = Row("C", sales);
        var foreign = Row("D", admin);
        var outside = Row("E", sales);
        outside.Stage = 6; // Still writable; a follow-up alone does not meet the admin's closed target.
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
        await Save(admin.Client, Week with { Projects = [Promotion(outside)] });

        var missing = await Targets(client, "project", prefix);
        Assert.Empty(missing.Planned);
        Assert.Equal(4, missing.Total);
        Assert.Contains(missing.Items, t => t.Id == outside.Id && !t.Completed && t.LastDate == null);
        Assert.DoesNotContain(missing.Items, t => t.Id == foreign.Id);
        client.DefaultRequestHeaders.Add(Csrf, missing.RequestToken);
        await Save(client, Week with { Projects = [Promotion(done, 1), Promotion(waiting, 1), Promotion(closed), Promotion(foreign)] });
        Complete(closed, sunday, 95);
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
        Assert.Equal(matches.Items[0] with { Completed = false, LastDate = monday }, Assert.Single(own.Planned));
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
        var opportunity = new Customer { FullName = prefix + "E" };
        var visit = new Customer { FullName = prefix + "F" };
        static SalesProject Row(Customer customer, Session owner) =>
            Project(customer, owner.Id, "关联项目", 100, new(2024, 12, 1, 0, 0, 0, TimeSpan.Zero));
        var first = Row(shared, sales);
        var second = Row(shared, admin);
        var colleague = Row(foreign, admin);
        var completed = Row(closed, sales);
        SetFollowUps(first, admin.Id, new DateOnly(2025, 1, 5));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var foreignContact = SourceContact(foreign);
        var closedContact = SourceContact(closed);
        var outsideContact = SourceContact(outside);
        var sharedContact = ProjectContact(first);
        var visitContact = SourceContact(visit);
        db.AddRange(shared, foreign, closed, outside, first, second, colleague, completed, Row(shared, sales),
            sharedContact, foreignContact, closedContact, outsideContact, opportunity, visit, visitContact);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales, admin);
        await Save(admin.Client, Week with { OpportunityItems = [Opportunity(outside)], Breakthroughs = [Breakthrough(outside, outsideContact)] });
        client.DefaultRequestHeaders.Add(Csrf, (await Get(client)).RequestToken);
        await Save(client, Week with
        {
            Projects = [Promotion(first), Promotion(second), Promotion(colleague), Promotion(completed)],
            OpportunityItems = [Opportunity(shared), Opportunity(opportunity, "商机甲"), Opportunity(opportunity, "商机乙")],
            Breakthroughs = [Breakthrough(shared, sharedContact), Breakthrough(visit, visitContact)]
        });
        Complete(completed, new(2025, 1, 2), 95, "lost");
        await db.SaveChangesAsync(Token);

        await RecordSource(admin.Client, foreignContact, "2025-01-10");
        await RecordSource(admin.Client, foreignContact, "2024-12-15");
        await RecordSource(admin.Client, closedContact, "2025-01-03");
        await RecordSource(admin.Client, outsideContact, "2024-11-30");
        await RecordBreakthrough(admin.Client, visit, "2025-01-04", visitContact);

        var matches = await Targets(client, "customer", prefix);
        Assert.Equal([new MarketingFollowUpTarget(shared.Id, shared.FullName, null, null, false, null),
            new MarketingFollowUpTarget(foreign.Id, foreign.FullName, null, null, false, new(2025, 1, 10)),
            new MarketingFollowUpTarget(closed.Id, closed.FullName, null, null, false, new(2025, 1, 3)),
            new MarketingFollowUpTarget(opportunity.Id, opportunity.FullName, null, null, false, null),
            new MarketingFollowUpTarget(visit.Id, visit.FullName, null, null, false, new(2025, 1, 4))], matches.Planned);
        Assert.Equal(1, matches.Total);
        Assert.Equal(new MarketingFollowUpTarget(outside.Id, outside.FullName, null, null, false, new(2024, 11, 30)),
            Assert.Single(matches.Items));
        var byAlias = await Targets(client, "customer", alias.ToLowerInvariant());
        Assert.Equal(matches.Planned[1], Assert.Single(byAlias.Planned));
        Assert.Equal(matches.Items, byAlias.Items);
        var nextWeek = await Targets(client, "customer", prefix, date: "2025-01-06");
        Assert.Empty(nextWeek.Planned);
        Assert.Equal(6, nextWeek.Total);
        Assert.Equal(matches.Planned.Concat(matches.Items).OrderBy(t => t.Id), nextWeek.Items.OrderBy(t => t.Id));
    }

    [Fact]
    public async Task FollowUpTargetsPageOnlyUnplannedProjectsAndEscapeSearchWildcards()
    {
        using var admin = await Login();
        var customer = Customer();
        var prefix = $"候选项目{Guid.NewGuid():N}%_";
        var created = DateTimeOffset.UtcNow;
        var projects = Enumerable.Range(0, 62).Select(i => Project(customer, admin.Id, $"{prefix}{i:D2}", 100, created)).ToArray();
        for (var i = 0; i < projects.Length; i++) projects[i].UpdatedAt = created.AddSeconds(i);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, Project(customer, admin.Id, prefix[..^2] + "AB", 100, created));
        db.SalesProjects.AddRange(projects);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(admin);
        var planned = projects[..31].Select(p => Promotion(p)).ToArray();
        await Save(admin.Client, Week with { Projects = planned });

        var first = await Targets(admin.Client, "project", prefix);
        var last = await Targets(admin.Client, "project", prefix, 2);
        Assert.Equal(planned.Select(p => p.Id), first.Planned.Select(t => t.Id));
        Assert.Equal(first.Planned, last.Planned);
        Assert.Equal(31, first.Total);
        Assert.Equal(first.Total, last.Total);
        Assert.Equal(30, first.Items.Length);
        Assert.Single(last.Items);
        Assert.Equal(projects[31..].Reverse().Select(p => p.Id), first.Items.Concat(last.Items).Select(t => t.Id));
    }
}
