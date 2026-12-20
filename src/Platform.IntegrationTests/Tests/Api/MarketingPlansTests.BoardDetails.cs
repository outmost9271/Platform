using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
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
    private const string DetailsUrl = BoardUrl + "/details";
    private const string DetailsWeek = DetailsUrl + "?kind=week&date=2025-01-01&scope=";

    private static async Task<MarketingBoardDetail[]> Details(HttpClient client, string selection, string dimension,
        string kind = "week")
    {
        var url = $"{DetailsUrl}?kind={kind}&date=2025-01-01&scope={selection}&dimension={dimension}";
        var json = await client.GetFromJsonAsync<JsonElement>(url, Token);
        Only(json, "kind", "start", "end", "dimension", "items");
        string[] fields = ["type", "userId", "userName", "id", "name", "code", "customerName", "date", "completed", "deleted"];
        if (dimension is "opportunities" or "performance") fields = [.. fields, "amount"];
        foreach (var item in json.GetProperty("items").EnumerateArray()) Only(item, fields);
        var details = json.Deserialize<MarketingBoardDetails>(JsonSerializerOptions.Web)!;
        Assert.Equal(kind, details.Kind);
        Assert.Equal(kind == "week" ? new DateOnly(2024, 12, 30) : new DateOnly(2025, 1, 1), details.Start);
        Assert.Equal(kind switch
        {
            "year" => new DateOnly(2025, 12, 31), "quarter" => new DateOnly(2025, 3, 31),
            "month" => new DateOnly(2025, 1, 31), _ => new DateOnly(2025, 1, 5)
        }, details.End);
        Assert.Equal(dimension, details.Dimension);
        return details.Items;
    }

    [Fact]
    public async Task BoardDetailsRejectMixedScopesAndRecheckDirectMembershipEvenForAdmins()
    {
        using var anonymous = factory.CreateClient();
        using var admin = await Login();
        using var member = await Login();
        using var peer = await Login(Role.User);
        using var leader = await Login(Role.User);
        var client = leader.Client;
        const string own = DetailsWeek + "personal&dimension=execution";
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(own, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(own, Token));
        var grant = await Grant(admin.Client, leader.Id, PermissionCatalog.ProjectsAccess);
        var peerGrant = await Grant(admin.Client, peer.Id, PermissionCatalog.ProjectsAccess);
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var group = Group(db, root.Id, leader.Id);
        var child = Group(db, group.Id, leader.Id);
        var employee = await db.Users.SingleAsync(u => u.Id == member.Id, Token);
        employee.PrimaryDepartmentId = group.Id;
        var colleague = await db.Users.SingleAsync(u => u.Id == peer.Id, Token);
        colleague.PrimaryDepartmentId = group.Id;
        (await db.Users.SingleAsync(u => u.Id == admin.Id, Token)).PrimaryDepartmentId = child.Id;
        var customer = Customer();
        var channel = Channel();
        var won = Project(customer, member.Id, "未填计划的商机", 1, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
        Complete(won, new(2025, 1, 3), 12.34m);
        db.AddRange(customer, channel, won, Project(customer, member.Id, "上年商机", 12, new(2024, 12, 10, 0, 0, 0, TimeSpan.Zero)));
        await db.SaveChangesAsync(Token);

        var team = $"team&groupId={group.Id}";
        var direct = $"{team}&memberId={member.Id}";
        var cross = $"{team}&memberId={admin.Id}";
        foreach (var selection in new[] { "custom", $"custom&ids={leader.Id}", $"personal&ids={leader.Id}",
            $"personal&memberId={leader.Id}", $"personal&groupId={group.Id}", "personal&memberId=", "personal&scope=team",
            "team", $"team&memberId={member.Id}", $"team&groupId={Guid.Empty}", $"{team}&ids={member.Id}",
            $"{team}&memberId=invalid", $"{team}&memberId={Guid.Empty}", $"{direct}&memberId={admin.Id}", $"{direct}&extra=1" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsWeek + selection + "&dimension=tasks", Token));
        foreach (var suffix in new[] { "", "&dimension=all", "&dimension=tasks&dimension=channels", "&dimension=tasks&date=2024-12-31" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsWeek + "personal" + suffix, Token));
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsUrl + "?kind=month&date=2025-02-29&scope=personal&dimension=tasks", Token));

        await SeedWeekParents(admin, member);
        await Save(admin.Client, Week with { Tasks = [new("下级组工作", true)] });
        foreach (var viewer in new[] { client, admin.Client, peer.Client })
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + cross + "&dimension=tasks", Token));
        Assert.Empty(await Details(client, team, "tasks"));
        Assert.Empty(await Details(client, direct, "opportunities"));
        Assert.Empty(await Details(client, direct, "performance"));
        await Expect(HttpStatusCode.Created, member.Client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        Assert.Empty(await Details(client, team, "performance"));
        Assert.Empty(await Details(member.Client, "personal", "performance"));
        Assert.Null((await Get(member.Client)).Plan!.CompletedPerformance);
        Assert.Empty(await Details(client, team, "opportunities"));
        Assert.Empty(await Details(member.Client, "personal", "opportunities"));
        var entry = Assert.Single((await Entries(member.Client)).Items, p => p.Kind == "week");
        await Save(member.Client, Week with { Version = 0, ChannelIds = [channel.Id], Tasks = [new("直属工作", false)] }, entry.Id);
        var opportunity = Assert.Single(await Details(client, direct, "opportunities"));
        Assert.Equal(member.Id, opportunity.UserId);
        Assert.Equal(1m, opportunity.Amount);
        Assert.Equal(opportunity with { Type = "performance", Date = won.CompletedDate, Amount = 12.34m },
            Assert.Single(await Details(client, direct, "performance")));
        Assert.Empty(await Details(client, "personal", "execution"));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + direct + "&dimension=channels", Token));

        var overview = await Overview(peer.Client);
        var seller = Assert.Single(overview.Members, p => p.UserId == member.Id);
        Assert.Null(seller.Week.Metrics!.Channels);
        Assert.Equal(opportunity, Assert.Single(await Details(peer.Client, direct, "opportunities")));
        Assert.Equal("直属工作", Assert.Single(await Details(peer.Client, direct, "execution")).Name);
        Assert.Empty(await Details(peer.Client, "personal", "tasks"));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + direct + "&dimension=channels", Token));
        foreach (var (period, summary) in new[] { (overview.Periods.Year, seller.Year),
            (overview.Periods.Quarter, seller.Quarter), (overview.Periods.Month, seller.Month) })
        {
            var url = $"{DetailsUrl}?kind={period.Kind}&date={period.Start:yyyy-MM-dd}&scope={direct}&dimension=opportunities";
            var details = await peer.Client.GetFromJsonAsync<MarketingBoardDetails>(url, Token);
            Assert.Equal(12m, summary.Metrics!.Opportunities.Amount);
            Assert.Equal(summary.Metrics.Opportunities.Amount, Assert.Single(details!.Items).Amount);
        }

        employee.PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);
        foreach (var viewer in new[] { client, admin.Client, peer.Client })
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + direct + "&dimension=execution", Token));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + direct + "&dimension=performance", Token));
        Assert.Empty(await Details(client, team, "performance"));
        Assert.Empty(await Details(client, team, "execution"));
        var moved = $"team&groupId={child.Id}&memberId={member.Id}";
        Assert.Equal("直属工作", Assert.Single(await Details(client, moved, "tasks")).Name);
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + moved + "&dimension=tasks", Token));
        Assert.Equal(peer.Id, Assert.Single((await Overview(peer.Client)).Members).UserId);
        colleague.PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);
        Assert.Equal("直属工作", Assert.Single(await Details(peer.Client, moved, "tasks")).Name);
        employee.IsDisabled = true;
        group.LeaderId = null;
        await db.SaveChangesAsync(Token);
        foreach (var viewer in new[] { client, admin.Client, peer.Client })
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + moved + "&dimension=tasks", Token));
        Assert.DoesNotContain((await Overview(peer.Client)).Members, p => p.UserId == member.Id);
        var active = $"team&groupId={child.Id}&memberId={admin.Id}";
        Assert.Equal("下级组工作", Assert.Single(await Details(peer.Client, active, "tasks")).Name);
        using var revokePeer = await admin.Client.DeleteAsync(peerGrant, Token);
        revokePeer.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(OverviewWeek, Token));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + active + "&dimension=tasks", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + team + "&dimension=execution", Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(own, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + $"team&groupId={child.Id}&dimension=tasks", Token));
    }

    [Fact]
    public async Task BoardDetailsMatchMetricsWithSharedTargetsAndCurrentOpportunities()
    {
        using var sales = await Login();
        using var colleague = await Login();
        using var leader = await Login(Role.User);
        var client = leader.Client;
        await Grant(sales.Client, leader.Id, PermissionCatalog.ProjectsAccess);
        var grant = await Grant(sales.Client, leader.Id, PermissionCatalog.ChannelsAccess);
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var group = Group(db, root.Id, leader.Id);
        (await db.Users.SingleAsync(u => u.Id == sales.Id, Token)).PrimaryDepartmentId = group.Id;
        (await db.Users.SingleAsync(u => u.Id == colleague.Id, Token)).PrimaryDepartmentId = group.Id;
        var start = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var customer = Customer();
        var shared = Project(customer, sales.Id, "共同推进", 12, start);
        shared.ContactNames = ["不应披露的联系人"];
        var next = Project(customer, sales.Id, "下周", 20, start.AddDays(7));
        var closed = Project(customer, colleague.Id, "已完结", 1, start.AddDays(7).AddTicks(-10));
        Complete(closed, new(2025, 1, 5), 2.75m);
        var carried = Project(customer, sales.Id, "上周建档本周赢单", 1000, start.AddTicks(-10));
        Complete(carried, new(2025, 1, 2), 890.25m);
        var channel = Channel();
        var partner = SourceContact(channel);
        var assistant = SourceContact(channel, "渠道助理");
        db.AddRange(customer, shared, ProjectContact(shared), next, closed, carried, channel, partner, assistant,
            new CustomerChannel { CustomerId = customer.Id, ChannelId = channel.Id });
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales, colleague);
        await Save(sales.Client, Week with { ProjectIds = [shared.Id, next.Id], ChannelIds = [channel.Id],
            Tasks = [new("回访", true), new("核对资料", false)] });
        shared.OpportunityAmount = 45;
        await db.SaveChangesAsync(Token);
        await Save(colleague.Client, Week with { ProjectIds = [shared.Id], ChannelIds = [channel.Id] });
        await CreateJanuary(sales.Client, 100);
        var latest = new DateOnly(2025, 1, 5);
        var content = new ProjectContent();
        foreach (var date in new[] { latest.AddDays(1), latest, latest.AddDays(-6) })
        {
            content.FollowUps.Add(new(Guid.NewGuid(), date, "项目跟进正文", "后续计划", leader.Id, "组长", start,
                [new(shared.ContactIds[0], shared.ContactNames[0])], []));
            db.CustomerFollowUps.Add(new() { CustomerId = customer.Id, Date = date, AuthorId = leader.Id, AuthorName = "组长",
                FollowUpType = CustomerFollowUp.OpportunitySource,
                ChannelIds = [channel.Id, channel.Id], ChannelNames = [channel.FullName, channel.FullName],
                ChannelContactIds = [partner.Id, assistant.Id], ChannelContactNames = [partner.Name, assistant.Name],
                Content = "不应披露的客户跟进正文" });
        }
        shared.Write(content);
        await db.SaveChangesAsync(Token);

        var team = $"team&groupId={group.Id}";
        var direct = $"{team}&memberId={sales.Id}";
        var board = await Overview(client, group.Id);
        var seller = Assert.Single(board.Members, item => item.UserId == sales.Id);
        var peer = Assert.Single(board.Members, item => item.UserId == colleague.Id);
        var opportunities = await Details(client, team, "opportunities");
        Assert.Equal([new MarketingBoardDetail("opportunities", colleague.Id, peer.Name, closed.Id, closed.Name, closed.Code,
            customer.FullName, 1m, board.Periods.Week.End, true), new MarketingBoardDetail("opportunities", sales.Id, seller.Name,
            shared.Id, shared.Name, shared.Code, customer.FullName, 45m, board.Periods.Week.Start, true)], opportunities);
        Assert.Equal([opportunities[1]], await Details(client, direct, "opportunities"));
        var performance = await Details(client, team, "performance");
        var carryOver = new MarketingBoardDetail("performance", sales.Id, seller.Name, carried.Id, carried.Name, carried.Code,
            customer.FullName, 890.25m, carried.CompletedDate, true);
        Assert.Equal(2, performance.Length);
        Assert.Contains(carryOver, performance);
        Assert.Contains(opportunities[0] with { Type = "performance", Amount = 2.75m }, performance);
        Assert.Equal(carryOver, Assert.Single(await Details(client, direct, "performance")));
        Assert.Equal(carryOver, Assert.Single(await Details(sales.Client, "personal", "performance")));
        foreach (var kind in new[] { "month", "quarter", "year" })
        {
            Assert.Equal(next.Id, Assert.Single(await Details(client, team, "opportunities", kind)).Id);
            // The colleague has a win in January, but no filled 2025 plan for these periods.
            Assert.Equal(carryOver, Assert.Single(await Details(client, team, "performance", kind)));
            foreach (var dimension in new[] { "projects", "channels", "tasks", "execution" })
                await Expect(HttpStatusCode.BadRequest, client.GetAsync(
                    $"{DetailsUrl}?kind={kind}&date=2025-01-01&scope={team}&dimension={dimension}", Token));
        }

        var projects = await Details(client, team, "projects");
        var channels = await Details(client, team, "channels");
        var tasks = await Details(client, team, "tasks");
        var execution = await Details(client, team, "execution");
        var selected = new MarketingBoardDetail("projects", sales.Id, seller.Name, shared.Id, shared.Name, shared.Code,
            customer.FullName, null, latest, true);
        var waiting = new MarketingBoardDetail("projects", sales.Id, seller.Name, next.Id, next.Name, next.Code,
            customer.FullName, null, null, false);
        Assert.Equal([selected, waiting], await Details(sales.Client, "personal", "projects"));
        Assert.Equal(selected with { UserId = colleague.Id, UserName = peer.Name },
            Assert.Single(projects, p => p.UserId == colleague.Id));
        Assert.Equal([new MarketingBoardDetail("tasks", sales.Id, seller.Name, null, "回访", null, null, null, null, true),
            new MarketingBoardDetail("tasks", sales.Id, seller.Name, null, "核对资料", null, null, null, null, false)], tasks);
        Assert.Equal(board.Members.Select(item => new MarketingBoardDetail("channels", item.UserId, item.Name, channel.Id,
            channel.FullName, null, null, null, latest, true)), channels);
        Assert.Equal(board.Members.SelectMany(item => projects.Concat(channels).Concat(tasks).Where(r => r.UserId == item.UserId)), execution);
        var memberWork = await Details(client, direct, "execution");
        Assert.Equal(execution.Where(r => r.UserId == sales.Id), memberWork);
        Assert.Equal(await Details(sales.Client, "personal", "execution"), memberWork);
        foreach (var user in board.Members)
        {
            var metrics = user.Week.Metrics!;
            var actual = opportunities.Where(p => p.UserId == user.UserId).ToArray();
            var planned = projects.Where(p => p.UserId == user.UserId).ToArray();
            var work = execution.Where(p => p.UserId == user.UserId).ToArray();
            Assert.Equal(metrics.Opportunities.Count, actual.Length);
            Assert.Equal(metrics.Opportunities.Amount, actual.Sum(p => p.Amount));
            Assert.Equal(metrics.Performance.Amount, performance.Where(p => p.UserId == user.UserId).Sum(p => p.Amount));
            Assert.Equal(metrics.Projects.Goal, planned.Length);
            Assert.Equal(metrics.Projects.Count, planned.Count(p => p.Completed));
            Assert.Equal(new MarketingBoardCounts(1, 1), metrics.Channels);
            Assert.Equal(metrics.Projects.Goal + metrics.Channels!.Goal + metrics.Tasks.Goal, work.Length);
            Assert.Equal(metrics.Projects.Count + metrics.Channels.Count + metrics.Tasks.Count, work.Count(p => p.Completed));
        }

        using var revoke = await sales.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + team + "&dimension=channels", Token));
        Assert.Equal(execution.Where(r => r.Type != "channels"), await Details(client, team, "execution"));
        await Expect(HttpStatusCode.NoContent, sales.Client.DeleteAsync($"/api/channels/{channel.Id}", Token));
        Assert.Equal(channels.Select(c => c with { Date = null, Completed = false, Deleted = true }),
            await Details(sales.Client, team, "channels"));
    }
}
