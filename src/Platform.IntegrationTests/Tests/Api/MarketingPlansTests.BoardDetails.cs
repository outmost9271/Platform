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
        string[] fields = ["type", "userId", "userName", "id", "name", "code", "customerName", "date", "completed"];
        if (dimension is "opportunities" or "performance" or "grossProfit") fields = [.. fields, "amount"];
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

    private static async Task<MarketingBoardWork[]> Completion(HttpClient client, string selection, string kind = "week")
    {
        var url = $"{DetailsUrl}?kind={kind}&date=2025-01-01&scope={selection}&dimension=completion";
        var json = await client.GetFromJsonAsync<JsonElement>(url, Token);
        Only(json, "kind", "start", "end", "items");
        foreach (var item in json.GetProperty("items").EnumerateArray())
            Only(item, "userId", "userName", "type", "index", "name", "customerName", "date", "category", "explained", "completed");
        var result = json.Deserialize<MarketingBoardCompletion>(JsonSerializerOptions.Web)!;
        Assert.Equal(kind, result.Kind);
        return result.Items;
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
        var buyer = SourceContact(customer);
        var childCustomer = Customer();
        var childBuyer = SourceContact(childCustomer);
        var won = Project(customer, member.Id, "未填计划的商机", 1, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
        Complete(won, new(2025, 1, 3), 12.34m);
        db.AddRange(customer, buyer, childCustomer, childBuyer, won,
            Project(customer, member.Id, "上年商机", 12, new(2024, 12, 10, 0, 0, 0, TimeSpan.Zero)));
        await db.SaveChangesAsync(Token);

        var team = $"team&groupId={group.Id}";
        var direct = $"{team}&memberId={member.Id}";
        var cross = $"{team}&memberId={admin.Id}";
        foreach (var selection in new[] { "custom", $"custom&ids={leader.Id}", $"personal&ids={leader.Id}",
            $"personal&memberId={leader.Id}", $"personal&groupId={group.Id}", "personal&memberId=", "personal&scope=team",
            "team", $"team&memberId={member.Id}", $"team&groupId={Guid.Empty}", $"{team}&ids={member.Id}",
            $"{team}&memberId=invalid", $"{team}&memberId={Guid.Empty}", $"{direct}&memberId={admin.Id}", $"{direct}&extra=1" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsWeek + selection + "&dimension=breakthroughs", Token));
        foreach (var suffix in new[] { "", "&dimension=all", "&dimension=breakthroughs&dimension=projects",
            "&dimension=breakthroughs&date=2024-12-31", "&dimension=performance&dimension=opportunities" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsWeek + "personal" + suffix, Token));
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsUrl + "?kind=month&date=2025-02-29&scope=personal&dimension=opportunities", Token));
        foreach (var dimension in new[] { "tasks", "channels" })
            await Expect(HttpStatusCode.BadRequest, admin.Client.GetAsync(DetailsWeek + "personal&dimension=" + dimension, Token));

        await SeedWeekParents(admin, member);
        await Save(admin.Client, Week with { Breakthroughs = [Breakthrough(childCustomer, childBuyer)] });
        foreach (var viewer in new[] { client, admin.Client, peer.Client })
        {
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + cross + "&dimension=breakthroughs", Token));
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + cross + "&dimension=performance", Token));
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + cross + "&dimension=grossProfit", Token));
        }
        Assert.Empty(await Details(client, team, "breakthroughs"));
        Assert.Empty(await Details(client, direct, "opportunities"));
        Assert.Empty(await Details(client, direct, "performance"));
        Assert.Empty(await Details(client, direct, "grossProfit"));
        await Expect(HttpStatusCode.Created, member.Client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        Assert.Empty(await Details(client, team, "opportunities"));
        Assert.Empty(await Details(member.Client, "personal", "opportunities"));
        Assert.Empty(await Details(client, team, "performance"));
        Assert.Empty(await Details(member.Client, "personal", "performance"));
        Assert.Empty(await Details(client, team, "grossProfit"));
        Assert.Empty(await Details(member.Client, "personal", "grossProfit"));
        var pending = (await Get(member.Client)).Plan!;
        Assert.Null(pending.CompletedPerformance);
        Assert.Null(pending.CompletedGrossProfit);
        var entry = Assert.Single((await Entries(member.Client)).Items, p => p.Kind == "week");
        Assert.Null(entry.CompletedPerformance);
        Assert.Null(entry.CompletedGrossProfit);
        var filled = await Save(member.Client, Week with { Version = 0, Breakthroughs = [Breakthrough(customer, buyer)] }, entry.Id);
        Assert.Equal(12.34m, filled.CompletedPerformance);
        Assert.Equal(4.34m, filled.CompletedGrossProfit);
        var opportunity = Assert.Single(await Details(client, direct, "opportunities"));
        Assert.Equal(member.Id, opportunity.UserId);
        Assert.Equal(1m, opportunity.Amount);
        var performance = opportunity with { Type = "performance", Date = won.CompletedDate, Amount = 12.34m };
        Assert.Equal(performance, Assert.Single(await Details(client, direct, "performance")));
        Assert.Empty(await Details(client, "personal", "execution"));
        var breakthrough = Assert.Single(await Details(client, direct, "breakthroughs"));
        Assert.Equal(customer.FullName, breakthrough.Name);
        Assert.False(breakthrough.Completed);
        Assert.Null(breakthrough.Date);

        var overview = await Overview(peer.Client);
        var seller = Assert.Single(overview.Members, p => p.UserId == member.Id);
        Assert.False(overview.CanUseChannels);
        Assert.Equal(new MarketingBoardCounts(0, 1), seller.Week.Metrics!.Breakthroughs);
        Assert.Equal(12.34m, seller.Week.Metrics.Performance.Amount);
        Assert.Equal(0m, seller.Week.Metrics.Performance.AmountGoal);
        Assert.Equal(opportunity, Assert.Single(await Details(peer.Client, direct, "opportunities")));
        Assert.Equal(performance, Assert.Single(await Details(peer.Client, direct, "performance")));
        var profit = performance with { Type = "grossProfit", Amount = 4.34m };
        Assert.Equal(profit, Assert.Single(await Details(peer.Client, direct, "grossProfit")));
        Assert.Equal(breakthrough, Assert.Single(await Details(peer.Client, direct, "execution")));
        Assert.Empty(await Details(peer.Client, "personal", "breakthroughs"));
        Assert.Equal(breakthrough, Assert.Single(await Details(peer.Client, direct, "breakthroughs")));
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
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + direct + "&dimension=grossProfit", Token));
        Assert.Empty(await Details(client, team, "grossProfit"));
        Assert.Empty(await Details(client, team, "performance"));
        Assert.Empty(await Details(client, team, "execution"));
        var moved = $"team&groupId={child.Id}&memberId={member.Id}";
        Assert.Equal(performance, Assert.Single(await Details(client, moved, "performance")));
        Assert.Equal(profit, Assert.Single(await Details(client, moved, "grossProfit")));
        Assert.Equal(breakthrough, Assert.Single(await Details(client, moved, "breakthroughs")));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + moved + "&dimension=breakthroughs", Token));
        Assert.Equal(peer.Id, Assert.Single((await Overview(peer.Client)).Members).UserId);
        colleague.PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);
        Assert.Equal(breakthrough, Assert.Single(await Details(peer.Client, moved, "breakthroughs")));
        employee.IsDisabled = true;
        group.LeaderId = null;
        await db.SaveChangesAsync(Token);
        foreach (var viewer in new[] { client, admin.Client, peer.Client })
            await Expect(HttpStatusCode.Forbidden, viewer.GetAsync(DetailsWeek + moved + "&dimension=breakthroughs", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + moved + "&dimension=performance", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + moved + "&dimension=grossProfit", Token));
        Assert.DoesNotContain((await Overview(peer.Client)).Members, p => p.UserId == member.Id);
        var active = $"team&groupId={child.Id}&memberId={admin.Id}";
        Assert.Equal(childCustomer.FullName, Assert.Single(await Details(peer.Client, active, "breakthroughs")).Name);
        using var revokePeer = await admin.Client.DeleteAsync(peerGrant, Token);
        revokePeer.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(OverviewWeek, Token));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + active + "&dimension=breakthroughs", Token));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + active + "&dimension=performance", Token));
        await Expect(HttpStatusCode.Forbidden, peer.Client.GetAsync(DetailsWeek + active + "&dimension=grossProfit", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + team + "&dimension=execution", Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(own, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + $"team&groupId={child.Id}&dimension=breakthroughs", Token));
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
        var buyer = ProjectContact(shared);
        var manager = SourceContact(customer, "不应披露的关键人");
        var waitingCustomer = Customer();
        var waitingContact = SourceContact(waitingCustomer);
        db.AddRange(customer, shared, buyer, manager, next, closed, carried, waitingCustomer, waitingContact);
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales, colleague);
        var jointVisit = Breakthrough(customer, buyer, manager);
        await Save(sales.Client, Week with { Projects = [Promotion(shared, 6), Promotion(next, 1)],
            OpportunityItems = [Opportunity(customer, "不应披露的计划商机"), Opportunity(customer, "尚未落地")],
            Breakthroughs = [jointVisit, Breakthrough(waitingCustomer, waitingContact)] });
        shared.OpportunityAmount = 45;
        await db.SaveChangesAsync(Token);
        await Save(colleague.Client, Week with { Projects = [Promotion(shared)], Breakthroughs = [jointVisit] });
        await CreateJanuary(sales.Client, 100);
        var latest = new DateOnly(2025, 1, 5);
        var content = new ProjectContent();
        foreach (var date in new[] { latest.AddDays(1), latest, latest.AddDays(-6) })
        {
            content.FollowUps.Add(new(Guid.NewGuid(), date, "项目跟进正文", "后续计划", leader.Id, "组长", start,
                [new(shared.ContactIds[0], shared.ContactNames[0])], []));
            var contact = date == latest ? manager : buyer;
            db.CustomerFollowUps.Add(new() { CustomerId = customer.Id, Date = date, AuthorId = leader.Id, AuthorName = "组长",
                FollowUpType = CustomerFollowUp.KeyContactBreakthrough, BreakthroughAchieved = true,
                ContactIds = [contact.Id], ContactNames = [contact.Name], Content = "不应披露的客户跟进正文" });
        }
        // Entering the closing stage meets the seller's goal, but not the colleague's final outcome goal.
        shared.Stage = 6;
        shared.Write(content);
        await db.SaveChangesAsync(Token);

        var team = $"team&groupId={group.Id}";
        var direct = $"{team}&memberId={sales.Id}";
        var completion = await Completion(client, team);
        Assert.Equal(8, completion.Length);
        Assert.Equal(3, completion.Count(item => item.Completed));
        Assert.Equal(2, completion.Count(item => item.Category == "unmatched"));
        Assert.Single(completion, item => item.Category == "noFollowUp");
        Assert.Single(completion, item => item.Category == "stageBehind");
        Assert.Single(completion, item => item.Category == "noBreakthrough");
        Assert.DoesNotContain("不应披露", string.Join(" ", completion.Select(item => item.Name)));
        Assert.Equal(completion.Where(item => item.UserId == sales.Id), await Completion(client, direct));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(DetailsWeek + team + $"&memberId={leader.Id}&dimension=completion", Token));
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
        Assert.Equal([opportunities[0] with { Type = "performance", Amount = 2.75m }, carryOver], performance);
        Assert.Equal(carryOver, Assert.Single(await Details(client, direct, "performance")));
        Assert.Equal(carryOver, Assert.Single(await Details(sales.Client, "personal", "performance")));
        var profits = await Details(client, team, "grossProfit");
        var carryProfit = carryOver with { Type = "grossProfit", Amount = 882.25m };
        Assert.Equal([opportunities[0] with { Type = "grossProfit", Amount = -5.25m }, carryProfit], profits);
        Assert.Equal(carryProfit, Assert.Single(await Details(client, direct, "grossProfit")));
        foreach (var kind in new[] { "month", "quarter", "year" })
        {
            Assert.Equal(next.Id, Assert.Single(await Details(client, team, "opportunities", kind)).Id);
            // The colleague won in January but has no filled 2025 plan for these periods.
            Assert.Equal(carryOver, Assert.Single(await Details(client, team, "performance", kind)));
            Assert.Equal(carryProfit, Assert.Single(await Details(client, team, "grossProfit", kind)));
            foreach (var dimension in new[] { "projects", "breakthroughs", "execution" })
                await Expect(HttpStatusCode.BadRequest, client.GetAsync(
                    $"{DetailsUrl}?kind={kind}&date=2025-01-01&scope={team}&dimension={dimension}", Token));
        }

        var projects = await Details(client, team, "projects");
        var breakthroughs = await Details(client, team, "breakthroughs");
        var execution = await Details(client, team, "execution");
        var selected = new MarketingBoardDetail("projects", sales.Id, seller.Name, shared.Id, shared.Name, shared.Code,
            customer.FullName, null, latest, true);
        var waiting = new MarketingBoardDetail("projects", sales.Id, seller.Name, next.Id, next.Name, next.Code,
            customer.FullName, null, null, false);
        Assert.Equal([selected, waiting], await Details(sales.Client, "personal", "projects"));
        Assert.Equal(selected with { UserId = colleague.Id, UserName = peer.Name, Completed = false },
            Assert.Single(projects, p => p.UserId == colleague.Id));
        var pending = Assert.Single((await Get(colleague.Client)).Plan!.Projects);
        Assert.False(pending.Completed);
        Assert.Equal(latest, pending.FollowUpDate);
        Assert.Equal(6, pending.ActualStage);
        Assert.Equal(7, pending.TargetStage);
        Assert.Equal(2, seller.Week.Metrics!.Opportunities.Goal);
        Assert.Equal(board.Members.SelectMany(m => m.UserId == sales.Id ? new[] { sales.Id, sales.Id } : new[] { colleague.Id }),
            breakthroughs.Select(b => b.UserId));
        foreach (var user in board.Members)
        {
            var rows = breakthroughs.Where(b => b.UserId == user.UserId).ToArray();
            Assert.Equal(customer.FullName, rows[0].Name);
            Assert.True(rows[0].Completed);
            Assert.Equal(latest, rows[0].Date);
            if (user.UserId == sales.Id)
            {
                Assert.Equal(waitingCustomer.FullName, rows[1].Name);
                Assert.False(rows[1].Completed);
                Assert.Null(rows[1].Date);
            }
            foreach (var row in rows)
            {
                var target = row.Completed ? customer : waitingCustomer;
                Assert.Equal("breakthroughs", row.Type);
                Assert.Equal(user.Name, row.UserName);
                Assert.True(row.Id == null || row.Id == target.Id);
                Assert.True(row.CustomerName == null || row.CustomerName == target.FullName);
                Assert.Null(row.Code);
            }
        }
        Assert.Equal(board.Members.SelectMany(item => projects.Concat(breakthroughs).Where(r => r.UserId == item.UserId)), execution);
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
            Assert.Equal(metrics.GrossProfit.Amount, profits.Where(p => p.UserId == user.UserId).Sum(p => p.Amount));
            Assert.Equal(metrics.Projects.Goal, planned.Length);
            Assert.Equal(metrics.Projects.Count, planned.Count(p => p.Completed));
            var visits = breakthroughs.Where(p => p.UserId == user.UserId).ToArray();
            Assert.Equal(new MarketingBoardCounts(visits.Count(p => p.Completed), visits.Length), metrics.Breakthroughs);
            Assert.Equal(metrics.Projects.Goal + metrics.Breakthroughs.Goal, work.Length);
            Assert.Equal(metrics.Projects.Count + metrics.Breakthroughs.Count, work.Count(p => p.Completed));
        }

        using var revoke = await sales.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.BadRequest, client.GetAsync(DetailsWeek + team + "&dimension=channels", Token));
        Assert.Equal(performance, await Details(client, team, "performance"));
        Assert.Equal(execution, await Details(client, team, "execution"));
        Assert.Equal(breakthroughs, await Details(client, team, "breakthroughs"));

        // A later loss still closes the project. Keep the original in-period follow-up date.
        Complete(shared, latest.AddDays(1), 45, "lost");
        await db.SaveChangesAsync(Token);
        var reached = Assert.Single((await Get(colleague.Client)).Plan!.Projects);
        Assert.True(reached.Completed);
        Assert.Equal(7, reached.ActualStage);
        Assert.Equal(latest, reached.FollowUpDate);
        Assert.Equal(new MarketingBoardCounts(1, 1), (await Overview(colleague.Client)).Personal.Week.Metrics!.Projects);
        Assert.Equal(selected with { UserId = colleague.Id, UserName = peer.Name },
            Assert.Single(await Details(client, $"{team}&memberId={colleague.Id}", "projects")));
    }
}
