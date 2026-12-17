using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class MarketingPlansTests
{
    private const string BoardUrl = Url + "/board";
    private const string ScopeUrl = BoardUrl + "/scope";
    private const string BoardWeek = BoardUrl + "?kind=week&date=2025-01-01&scope=";

    private static async Task<MarketingBoardScope> Scope(HttpClient client) =>
        (await client.GetFromJsonAsync<MarketingBoardScope>(ScopeUrl, Token))!;

    private static async Task<MarketingBoard> Board(HttpClient client, string selection, string kind = "week", string date = "2025-01-01") =>
        (await client.GetFromJsonAsync<MarketingBoard>($"{BoardUrl}?kind={kind}&date={date}&scope={selection}", Token))!;

    private static Department Group(AppDbContext db, Guid parentId, Guid? leaderId = null)
    {
        var group = new Department { Name = TestDataSeeder.RandomName(), ParentId = parentId, LeaderId = leaderId };
        db.Departments.Add(group);
        return group;
    }

    [Fact]
    public async Task BoardRequiresCurrentProjectAccessAndNeverWidensInvalidOrMixedSelections()
    {
        using var anonymous = factory.CreateClient();
        using var admin = await Login();
        using var user = await Login(Role.User);
        var client = user.Client;
        var urls = new[] { ScopeUrl, BoardWeek + "personal" };
        foreach (var url in urls)
        {
            await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(url, Token));
            await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
        }

        var grant = await Grant(admin.Client, user.Id, PermissionCatalog.ProjectsAccess);
        var scope = await Scope(client);
        Assert.Empty(scope.Groups);
        var self = Assert.Single(scope.People);
        Assert.Equal(user.Id, self.Id);
        Assert.Null(self.GroupName);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync("/api/admin/departments/tree", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync("/api/admin/users", Token));
        var personal = await Board(client, "personal");
        Assert.False(personal.CanUseChannels);
        Assert.Equal(new MarketingBoardItem(user.Id, self.Name, "missing", null), Assert.Single(personal.Items));
        var repeated = string.Join(",", Enumerable.Repeat(user.Id, 100));
        Assert.Equal(personal.Items, (await Board(client, $"custom&ids={repeated}")).Items);
        Assert.Empty((await Entries(client)).Items);

        foreach (var selection in new[] { "", "all", "team", "team&groupId=invalid", $"team&groupId={Guid.Empty}",
            $"team&groupId={user.Id}&ids={user.Id}", $"personal&ids={admin.Id}", "personal&groupId=", "custom", "custom&ids=",
            $"custom&ids={user.Id},", $"custom&ids={user.Id},invalid", $"custom&ids={repeated},{user.Id}",
            $"custom&ids={user.Id}&ids={admin.Id}", $"custom&ids={user.Id}&groupId={user.Id}", "personal&scope=team" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync(BoardWeek + selection, Token));
        foreach (var query in new[] { "kind=week&date=2025-01-01", "kind=day&date=2025-01-01&scope=personal",
            "kind=week&date=2025-02-29&scope=personal", "kind=month&scope=personal" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync($"{BoardUrl}?{query}", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + $"custom&ids={user.Id},{admin.Id}", Token));
        await Expect(HttpStatusCode.Forbidden, admin.Client.GetAsync(BoardWeek + $"custom&ids={admin.Id},{Guid.NewGuid()}", Token));
        await Expect(HttpStatusCode.Forbidden, admin.Client.GetAsync(BoardWeek + $"team&groupId={Guid.NewGuid()}", Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        foreach (var url in urls) await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
    }

    [Fact]
    public async Task BoardFollowsDirectMembershipAcrossLedGroupsAndKeepsPersonalDetailsAndWritesPrivate()
    {
        using var admin = await Login();
        using var leader = await Login(Role.User);
        using var member = await Login(Role.User);
        using var peer = await Login(Role.User);
        using var nested = await Login(Role.User);
        var client = leader.Client;
        await Grant(admin.Client, leader.Id, PermissionCatalog.ProjectsAccess);
        await Grant(admin.Client, member.Id, PermissionCatalog.ProjectsAccess);
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var first = Group(db, root.Id, leader.Id);
        var second = Group(db, root.Id, leader.Id);
        var child = Group(db, first.Id);
        var employee = await db.Users.SingleAsync(u => u.Id == member.Id, Token);
        employee.RealName = "李青";
        employee.PrimaryDepartmentId = first.Id;
        var other = await db.Users.SingleAsync(u => u.Id == peer.Id, Token);
        other.RealName = other.UserName!;
        other.PrimaryDepartmentId = second.Id;
        (await db.Users.SingleAsync(u => u.Id == admin.Id, Token)).PrimaryDepartmentId = first.Id;
        (await db.Users.SingleAsync(u => u.Id == nested.Id, Token)).PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);

        var allowed = await Scope(client);
        Assert.Equal(new[] { first.Id, second.Id }.Order(), allowed.Groups.Select(g => g.Id).Order());
        Assert.Equal(new[] { leader.Id, member.Id, admin.Id, peer.Id }.Order(), allowed.People.Select(p => p.Id).Order());
        var person = new MarketingBoardPerson(member.Id, $"李青（{employee.UserName}）", first.Name);
        Assert.Contains(person, allowed.People);
        Assert.Contains(new MarketingBoardPerson(other.Id, other.UserName!, second.Name), allowed.People);
        var own = await Scope(member.Client);
        Assert.Empty(own.Groups);
        Assert.Equal(person, Assert.Single(own.People));
        var all = await Scope(admin.Client);
        Assert.Contains(new MarketingBoardGroup(child.Id, child.Name), all.Groups);
        Assert.Contains(all.People, p => p.Id == leader.Id && p.GroupName == null);
        Assert.Contains(all.People, p => p.Id == nested.Id && p.GroupName == child.Name);
        await Expect(HttpStatusCode.Forbidden, member.Client.GetAsync(BoardWeek + $"team&groupId={first.Id}", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + $"team&groupId={child.Id}", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + $"custom&ids={nested.Id},{member.Id}", Token));

        await SeedWeekParents(member, admin);
        member.Client.DefaultRequestHeaders.Add(Csrf, (await Get(member.Client)).RequestToken);
        await Expect(HttpStatusCode.Created, member.Client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        var filled = await Save(admin.Client, Week);
        var team = $"team&groupId={first.Id}";
        var items = (await Board(client, team)).Items;
        Assert.Equal(2, items.Length);
        Assert.Contains(new MarketingBoardItem(member.Id, person.Name, "pending", null), items);
        var zero = Assert.Single(items, item => item.UserId == admin.Id);
        Assert.Equal("filled", zero.Status);
        Assert.Equal(new MarketingBoardMetrics(new(0, 0, 0, 0), new(0, 0), null, new(0, 0)), zero.Metrics);
        var custom = $"custom&ids={leader.Id},{peer.Id},{member.Id},{leader.Id}";
        var mixed = (await Board(client, custom)).Items;
        Assert.Equal(new[] { leader.Id, peer.Id, member.Id }.Order(), mixed.Select(item => item.UserId).Order());
        Assert.All(mixed, item => Assert.Null(item.Metrics));
        Assert.Equal("missing", Assert.Single(mixed, item => item.UserId == peer.Id).Status);
        Assert.Equal(leader.Id, Assert.Single((await Board(client, "personal")).Items).UserId);
        var personal = await Get(client);
        Assert.Null(personal.Plan);
        Assert.Empty((await Entries(client)).Items);
        client.DefaultRequestHeaders.Add(Csrf, personal.RequestToken);
        await Expect(HttpStatusCode.NotFound, client.PutAsJsonAsync($"{Url}/{filled.Id}", Week with { Version = filled.Version }, Token));

        employee.PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + custom, Token));
        Assert.Equal(admin.Id, Assert.Single((await Board(client, team)).Items).UserId);
        Assert.DoesNotContain((await Scope(client)).People, p => p.Id == member.Id);
        var descendants = (await Board(admin.Client, $"team&groupId={child.Id}")).Items;
        Assert.Equal(new[] { member.Id, nested.Id }.Order(), descendants.Select(p => p.UserId).Order());

        other.IsDisabled = true;
        first.LeaderId = null;
        await db.SaveChangesAsync(Token);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + team, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(BoardWeek + $"custom&ids={admin.Id}", Token));
        Assert.Empty((await Board(client, $"team&groupId={second.Id}")).Items);
        Assert.Equal(leader.Id, Assert.Single((await Scope(client)).People).Id);
        Assert.DoesNotContain((await Scope(admin.Client)).People, p => p.Id == peer.Id);
        await Expect(HttpStatusCode.Forbidden, admin.Client.GetAsync(BoardWeek + $"custom&ids={admin.Id},{peer.Id}", Token));
    }

    [Fact]
    public async Task AmountOnlyBoardsAndDrillDownsUseEachCalendarBoundaryAtChinaMidnight()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        var customer = Customer();
        var start = new DateTimeOffset(2024, 12, 31, 16, 0, 0, TimeSpan.Zero);
        var january = Project(customer, sales.Id, "元旦", 1.01m, start);
        var march = Project(customer, sales.Id, "季末", 2.02m, start.AddMonths(3).AddTicks(-10));
        var april = Project(customer, sales.Id, "下季度", 3.03m, start.AddMonths(3));
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, january, march, april, Project(customer, other.Id, "他人项目", 100, start),
            Project(customer, sales.Id, "上年", 200, start.AddTicks(-10)), Project(customer, sales.Id, "明年", 300, start.AddYears(1)));
        await db.SaveChangesAsync(Token);
        await CreateJanuary(client, 123.45m);

        foreach (var (kind, amount, count) in new[] { ("month", 1.01m, 1), ("quarter", 3.03m, 2), ("year", 6.06m, 3) })
        {
            var board = await Board(client, "personal", kind);
            var metrics = Assert.Single(board.Items).Metrics!;
            Assert.Equal(new MarketingBoardAmounts(0, 0, amount, 123.45m), metrics.Opportunities);
            var details = await Details(client, "personal", "opportunities", kind);
            Assert.Equal(count, details.Length);
            Assert.Equal(amount, details.Sum(item => item.Amount));
            Assert.All(details, item => Assert.Equal(sales.Id, item.UserId));
        }
    }

    [Fact]
    public async Task BoardAggregatesByOwnerAndBusinessPeriodWithSharedProjectsAndViewerChannelAccess()
    {
        using var sales = await Login();
        using var colleague = await Login();
        using var viewer = await Login(Role.User);
        var client = viewer.Client;
        await Grant(sales.Client, viewer.Id, PermissionCatalog.ProjectsAccess);
        var channels = await Grant(sales.Client, viewer.Id, PermissionCatalog.ChannelsAccess);
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var group = Group(db, root.Id, viewer.Id);
        (await db.Users.SingleAsync(u => u.Id == sales.Id, Token)).PrimaryDepartmentId = group.Id;
        (await db.Users.SingleAsync(u => u.Id == colleague.Id, Token)).PrimaryDepartmentId = group.Id;
        var start = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(7);
        var customer = Customer();
        var shared = Project(customer, sales.Id, "同期推进", 10.01m, start);
        var next = Project(customer, sales.Id, "下周新建", 30.03m, until);
        var closed = Project(customer, sales.Id, "周末已完结", 20.02m, until.AddTicks(-10));
        closed.Stage = 6;
        closed.Result = "won";
        closed.CompletedDate = new(2025, 1, 5);
        var channel = Channel();
        var later = Channel();
        db.AddRange(customer, shared, next, closed, channel, later,
            Project(customer, sales.Id, "上周", 500, start.AddTicks(-10)),
            Project(customer, colleague.Id, "同事商机", 77.77m, start), Project(customer, viewer.Id, "查询人商机", 888, start));
        await db.SaveChangesAsync(Token);

        var input = Week with { OpportunityCount = 3, OpportunityAmount = 90.99m, ProjectIds = [shared.Id, next.Id],
            ChannelIds = [channel.Id, later.Id], Tasks = [new("仅个人可读", true), new("未完成", false)] };
        await SeedWeekParents(sales, colleague);
        await Save(sales.Client, input);
        shared.OpportunityAmount = 40.15m;
        await db.SaveChangesAsync(Token);
        await Save(colleague.Client, Week with { ProjectIds = [shared.Id] });
        await CreateJanuary(sales.Client, 90.99m);

        async Task Follow(Guid projectId, long version, Guid channelId, string date)
        {
            await Expect(HttpStatusCode.OK, colleague.Client.PostAsJsonAsync($"/api/sales-projects/{projectId}/follow-ups",
                new { version, date, content = "他人登记项目进度" }, Token));
            await Expect(HttpStatusCode.Created, colleague.Client.PostAsJsonAsync($"/api/channels/{channelId}/follow-ups",
                new { date, content = "他人登记渠道进度" }, Token));
        }
        await Follow(shared.Id, 1, channel.Id, "2024-12-30");
        await Follow(shared.Id, 2, channel.Id, "2024-12-31");
        await Follow(next.Id, 1, later.Id, "2025-01-06");

        var team = $"team&groupId={group.Id}";
        var week = await Board(client, team, date: "2024-12-30");
        Assert.True(week.CanUseChannels);
        Assert.Equal("week", week.Kind);
        Assert.Equal(new DateOnly(2024, 12, 30), week.Start);
        Assert.Equal(new DateOnly(2025, 1, 5), week.End);
        Assert.Equal(2, week.Items.Length);
        var expected = new MarketingBoardMetrics(new(2, 3, 60.17m, 90.99m), new(1, 2), new(1, 2), new(1, 2));
        Assert.Equal(expected, Assert.Single(week.Items, item => item.UserId == sales.Id).Metrics);
        Assert.Equal(expected, Assert.Single((await Board(sales.Client, "personal")).Items).Metrics);
        Assert.Equal(new MarketingBoardMetrics(new(1, 0, 77.77m, 0), new(1, 1), new(0, 0), new(0, 0)),
            Assert.Single(week.Items, item => item.UserId == colleague.Id).Metrics);
        var month = await Board(client, $"custom&ids={sales.Id},{colleague.Id}", "month", "2025-01-31");
        Assert.Equal("month", month.Kind);
        Assert.Equal(new DateOnly(2025, 1, 1), month.Start);
        Assert.Equal(new DateOnly(2025, 1, 31), month.End);
        Assert.Equal(new MarketingBoardMetrics(new(0, 0, 50.05m, 90.99m), new(0, 0), new(0, 0), new(0, 0)),
            Assert.Single(month.Items, item => item.UserId == sales.Id).Metrics);
        Assert.Equal("missing", Assert.Single(month.Items, item => item.UserId == colleague.Id).Status);

        using var revoke = await sales.Client.DeleteAsync(channels, Token);
        revoke.EnsureSuccessStatusCode();
        var hidden = await client.GetFromJsonAsync<JsonElement>(BoardWeek + $"custom&ids={sales.Id}", Token);
        Only(hidden, "kind", "start", "end", "canUseChannels", "items");
        Assert.False(hidden.GetProperty("canUseChannels").GetBoolean());
        var item = Assert.Single(hidden.GetProperty("items").EnumerateArray());
        Only(item, "userId", "name", "status", "metrics");
        var metrics = item.GetProperty("metrics");
        Only(metrics, "opportunities", "projects", "channels", "tasks");
        Only(metrics.GetProperty("opportunities"), "count", "goal", "amount", "amountGoal");
        Only(metrics.GetProperty("projects"), "count", "goal");
        Only(metrics.GetProperty("tasks"), "count", "goal");
        Assert.Equal(JsonValueKind.Null, metrics.GetProperty("channels").ValueKind);
        Assert.Equal(expected with { Channels = null }, metrics.Deserialize<MarketingBoardMetrics>(JsonSerializerOptions.Web));
        await Expect(HttpStatusCode.NoContent, sales.Client.DeleteAsync($"/api/channels/{channel.Id}", Token));
        Assert.Equal(new MarketingBoardCounts(0, 2), Assert.Single((await Board(sales.Client, "personal")).Items).Metrics!.Channels);
    }
}
