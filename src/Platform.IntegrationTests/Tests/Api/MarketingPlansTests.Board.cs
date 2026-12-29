using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class MarketingPlansTests
{
    private const string BoardUrl = Url + "/board";
    private const string OverviewUrl = BoardUrl + "/overview";
    private const string OverviewWeek = OverviewUrl + "?date=2025-01-01";

    private static async Task<MarketingBoardOverview> Overview(HttpClient client, Guid? groupId = null, string date = "2025-01-01")
    {
        var url = $"{OverviewUrl}?date={date}";
        if (groupId != null) url += $"&groupId={groupId}";
        var json = await client.GetFromJsonAsync<JsonElement>(url, Token);
        Only(json, "groups", "groupId", "canUseChannels", "periods", "personal", "members");
        foreach (var group in json.GetProperty("groups").EnumerateArray()) Only(group, "id", "name");
        var periods = json.GetProperty("periods");
        Only(periods, "year", "quarter", "month", "week");
        foreach (var period in periods.EnumerateObject()) Only(period.Value, "kind", "start", "end");
        foreach (var member in json.GetProperty("members").EnumerateArray().Append(json.GetProperty("personal")))
        {
            Only(member, "userId", "name", "year", "quarter", "month", "week");
            foreach (var period in periods.EnumerateObject())
            {
                var summary = member.GetProperty(period.Name);
                Only(summary, "status", "metrics", "reviewedAt");
                var metrics = summary.GetProperty("metrics");
                if (metrics.ValueKind == JsonValueKind.Null) continue;
                Only(metrics, "opportunities", "performance", "grossProfit", "projects", "breakthroughs");
                var opportunities = metrics.GetProperty("opportunities");
                Only(opportunities, "count", "goal", "amount", "amountGoal");
                var goal = opportunities.GetProperty("amountGoal").GetDecimal();
                Assert.InRange(goal, 0m, 9_999_999_999.99m);
                Assert.Equal(decimal.Round(goal, 2), goal);
                var performance = metrics.GetProperty("performance");
                Only(performance, "amount", "amountGoal");
                Assert.Equal(JsonValueKind.Number, performance.GetProperty("amount").ValueKind);
                Assert.Equal(JsonValueKind.Number, performance.GetProperty("amountGoal").ValueKind);
                var profit = metrics.GetProperty("grossProfit");
                Only(profit, "amount", "amountGoal");
                Assert.Equal(JsonValueKind.Number, profit.GetProperty("amount").ValueKind);
                Assert.InRange(profit.GetProperty("amountGoal").GetInt64(), 1L, 9_999_999_999L);
                Only(metrics.GetProperty("projects"), "count", "goal");
                Only(metrics.GetProperty("breakthroughs"), "count", "goal");
            }
        }
        return json.Deserialize<MarketingBoardOverview>(IntegrationTestClient.JsonOptions)!;
    }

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
        await Expect(HttpStatusCode.Unauthorized, anonymous.GetAsync(OverviewWeek, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(OverviewWeek, Token));

        var grant = await Grant(admin.Client, user.Id, PermissionCatalog.ProjectsAccess);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync("/api/admin/departments/tree", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync("/api/admin/users", Token));
        var overview = await Overview(client);
        Assert.False(overview.CanUseChannels);
        Assert.Empty(overview.Groups);
        Assert.Null(overview.GroupId);
        Assert.Empty(overview.Members);
        Assert.Equal(user.Id, overview.Personal.UserId);
        Assert.Equal(new MarketingBoardSummary("missing", null), overview.Personal.Week);
        Assert.Empty((await Entries(client)).Items);

        foreach (var query in new[] { "", "date=2025-02-29", "date=2025-1-1", "date=0001-07-01", "date=9999-03-01",
            "date=2025-01-01&date=2025-01-02", "date=2025-01-01&scope=personal", "date=2025-01-01&groupId=",
            "date=2025-01-01&groupId=bad", $"date=2025-01-01&groupId={Guid.Empty}", "date=2025-01-01&kind=week",
            $"date=2025-01-01&ids={admin.Id}", $"date=2025-01-01&memberId={user.Id}",
            $"date=2025-01-01&groupId={user.Id}&groupId={admin.Id}" })
            await Expect(HttpStatusCode.BadRequest, client.GetAsync($"{OverviewUrl}?{query}", Token));
        await Expect(HttpStatusCode.Forbidden, admin.Client.GetAsync($"{OverviewWeek}&groupId={Guid.NewGuid()}", Token));
        using var revoke = await admin.Client.DeleteAsync(grant, Token);
        revoke.EnsureSuccessStatusCode();
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(OverviewWeek, Token));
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

        var allowed = await Overview(client, second.Id);
        Assert.Equal(new[] { first.Id, second.Id }.Order(), allowed.Groups.Select(g => g.Id).Order());
        Assert.Equal(leader.Id, allowed.Personal.UserId);
        var colleague = Assert.Single(allowed.Members);
        Assert.Equal(peer.Id, colleague.UserId);
        Assert.Equal(other.UserName, colleague.Name);
        Assert.Equal(new MarketingBoardSummary("missing", null), colleague.Week);
        var all = await Overview(admin.Client, child.Id);
        Assert.Contains(new MarketingBoardGroup(child.Id, child.Name), all.Groups);
        Assert.Equal(nested.Id, Assert.Single(all.Members).UserId);
        await Expect(HttpStatusCode.Forbidden, member.Client.GetAsync($"{OverviewWeek}&groupId={child.Id}", Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync($"{OverviewWeek}&groupId={child.Id}", Token));

        await SeedWeekParents(member, admin);
        member.Client.DefaultRequestHeaders.Add(Csrf, (await Get(member.Client)).RequestToken);
        await Expect(HttpStatusCode.Created, member.Client.PostAsJsonAsync(EntriesUrl, new { Week.Kind, Week.Date }, Token));
        var filled = await Save(admin.Client, Week);
        var team = await Overview(client, first.Id);
        Assert.Equal(allowed.Personal, team.Personal);
        Assert.Equal(2, team.Members.Length);
        var pending = Assert.Single(team.Members, item => item.UserId == member.Id);
        Assert.Equal($"李青（{employee.UserName}）", pending.Name);
        Assert.Equal(new MarketingBoardSummary("pending", null), pending.Week);
        var zero = Assert.Single(team.Members, item => item.UserId == admin.Id);
        Assert.Equal("filled", zero.Week.Status);
        Assert.Equal(new MarketingBoardMetrics(new(0, 0, 0, 0), new(0, 0), new(0, 1), new(0, 0), new(0, 0)), zero.Week.Metrics);
        var ownGroup = await Overview(member.Client);
        Assert.Equal(new MarketingBoardGroup(first.Id, first.Name), Assert.Single(ownGroup.Groups));
        Assert.Equal(first.Id, ownGroup.GroupId);
        Assert.Equal(team.Members, ownGroup.Members);
        Assert.Equal(pending, ownGroup.Personal);
        var personal = await Get(client);
        Assert.Null(personal.Plan);
        Assert.Empty((await Entries(client)).Items);
        client.DefaultRequestHeaders.Add(Csrf, personal.RequestToken);
        foreach (var viewer in new[] { client, member.Client })
            await Expect(HttpStatusCode.NotFound, viewer.PutAsJsonAsync($"{Url}/{filled.Id}", Week with { Version = filled.Version }, Token));

        employee.PrimaryDepartmentId = child.Id;
        await db.SaveChangesAsync(Token);
        await Expect(HttpStatusCode.Forbidden, member.Client.GetAsync($"{OverviewWeek}&groupId={first.Id}", Token));
        var moved = await Overview(member.Client);
        Assert.Equal(child.Id, moved.GroupId);
        Assert.Equal(ownGroup.Personal, moved.Personal);
        Assert.Equal(new[] { member.Id, nested.Id }.Order(), moved.Members.Select(p => p.UserId).Order());
        var adminDefault = await Overview(admin.Client);
        Assert.Contains(adminDefault.Members, p => p.UserId != admin.Id);
        var adminHome = await Overview(admin.Client, first.Id);
        Assert.Equal(adminDefault.Personal, Assert.Single(adminHome.Members));
        Assert.Equal(admin.Id, Assert.Single((await Overview(client, first.Id)).Members).UserId);
        var descendants = (await Overview(admin.Client, child.Id)).Members;
        Assert.Equal(new[] { member.Id, nested.Id }.Order(), descendants.Select(p => p.UserId).Order());

        other.IsDisabled = true;
        first.LeaderId = null;
        await db.SaveChangesAsync(Token);
        await Expect(HttpStatusCode.Forbidden, client.GetAsync($"{OverviewWeek}&groupId={first.Id}", Token));
        var empty = await Overview(client);
        Assert.Equal(second.Id, empty.GroupId);
        Assert.Empty(empty.Members);
        Assert.Equal(leader.Id, empty.Personal.UserId);
        Assert.Empty(await Details(client, $"team&groupId={second.Id}", "execution"));
        Assert.Empty((await Overview(admin.Client, second.Id)).Members);
    }

    [Fact]
    public async Task NonWeeklyBoardsIgnoreWorkTargetsAndUseEachCalendarBoundaryAtChinaMidnight()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        var customer = Customer();
        var start = new DateTimeOffset(2024, 12, 31, 16, 0, 0, TimeSpan.Zero);
        var january = Project(customer, sales.Id, "元旦", 0.01m, start);
        var march = Project(customer, sales.Id, "季末", 2.02m, start.AddMonths(3).AddTicks(-10));
        var april = Project(customer, sales.Id, "下季度", 3, start.AddMonths(3));
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var contact = ProjectContact(january);
        db.AddRange(customer, contact, january, march, april, Project(customer, other.Id, "他人项目", 100, start),
            Project(customer, sales.Id, "上年", 200, start.AddTicks(-10)), Project(customer, sales.Id, "明年", 300, start.AddYears(1)));
        await db.SaveChangesAsync(Token);
        foreach (var kind in new[] { "year", "quarter", "month" })
            await Save(client, NonWeekly(kind, "2025-01-01", 123.45m, 678.90m) with
            {
                Projects = [Promotion(january)], Breakthroughs = [Breakthrough(customer, contact)]
            });

        var personal = (await Overview(client, date: "2025-01-06")).Personal;
        foreach (var (kind, summary, amount, count) in new[] { ("month", personal.Month, 0.01m, 1),
            ("quarter", personal.Quarter, 2.03m, 2), ("year", personal.Year, 5.03m, 3) })
        {
            Assert.Equal(new MarketingBoardMetrics(new(0, 0, amount, 123.45m), new(0, 678.90m), new(0, 1),
                new(0, 0), new(0, 0)), summary.Metrics);
            var details = await Details(client, "personal", "opportunities", kind);
            Assert.Equal(count, details.Length);
            Assert.Equal(amount, details.Sum(item => item.Amount));
            Assert.All(details, item => Assert.Equal(sales.Id, item.UserId));
        }
    }

    [Fact]
    public async Task PerformanceAndGrossProfitUseWonDatesAndTheSameUniqueApprovedQuoteAcrossPlansBoardAndDetails()
    {
        using var sales = await Login();
        using var other = await Login();
        var client = sales.Client;
        await SeedWeekParents(sales);
        await Save(client, Week with { PerformanceGoal = 25.75m, GrossProfitGoal = 9_999_999_999 });
        await CreateJanuary(client, 0);

        var customer = Customer();
        // All projects predate the week. Neither the opportunity nor the person registering the win determines performance.
        var opened = new DateTimeOffset(2024, 11, 1, 0, 0, 0, TimeSpan.Zero);
        SalesProject Closed(string name, DateOnly date, decimal total, string result = "won", decimal cost = 8)
        {
            var project = Project(customer, sales.Id, name, 999, opened);
            Complete(project, date, total, result, cost);
            return project;
        }
        var monday = Closed("跨年周周一", new(2024, 12, 30), 10.01m, cost: 0);
        var january = Project(customer, sales.Id, "元旦多张报价", 999, opened);
        AddQuotes(january, Quote(888, "withdrawn"), Quote(666, "rejected"));
        Complete(january, new(2025, 1, 1), 20.02m, cost: 35.05m);
        var content = january.Read();
        content.CompletedBy = other.Id;
        content.Quotes.Single(q => q.Status == "approved").SubmittedBy = other.Id;
        january.Write(content);
        AddQuotes(january, Quote(20.02m, "draft"), Quote(777, "draft"));
        var sunday = Closed("跨年周周日", new(2025, 1, 5), 30.03m, cost: 30.03m);
        var monthEnd = Closed("月末", new(2025, 1, 31), 40.04m);
        var quarterEnd = Closed("季末", new(2025, 3, 31), 50.05m);
        var yearEnd = Closed("年末", new(2025, 12, 31), 60.06m);
        var day = new DateOnly(2025, 1, 2);
        var foreign = Closed("其他负责人", day, 100);
        foreign.OwnerId = other.Id;
        var open = Project(customer, sales.Id, "已通过但未完结", 1000, opened);
        open.Stage = 6;
        AddQuotes(open, Quote(100));
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        db.AddRange(customer, monday, january, sunday, monthEnd, quarterEnd, yearEnd, foreign, open,
            Closed("上周", new(2024, 12, 29), 100), Closed("下一年", new(2026, 1, 1), 100),
            Closed("输单", day, 100, "lost"), Closed("失效", day, 100, "invalid"));
        await db.SaveChangesAsync(Token);

        var entries = (await Entries(client)).Items;
        var crossYear = (await Overview(client)).Personal;
        var current = (await Overview(client, date: "2025-01-06")).Personal;
        Assert.Equal(110.01m, crossYear.Month.Metrics!.Performance.Amount);
        Assert.Equal(102.01m, crossYear.Month.Metrics.GrossProfit.Amount);
        await Check("week", crossYear.Week, 25.75m, 60.06m, -5.02m, monday, january, sunday);
        await Check("month", current.Month, 100, 90.09m, 17.01m, january, sunday, monthEnd);
        await Check("quarter", current.Quarter, 300, 140.14m, 59.06m, january, sunday, monthEnd, quarterEnd);
        await Check("year", current.Year, 1200, 200.20m, 111.12m, january, sunday, monthEnd, quarterEnd, yearEnd);

        async Task Check(string kind, MarketingBoardSummary summary, decimal goal, decimal actual, decimal profit,
            params SalesProject[] wins)
        {
            var plan = (await Get(client, kind)).Plan!;
            var entry = Assert.Single(entries, p => p.Id == plan.Id);
            Assert.Equal(goal, plan.PerformanceGoal);
            Assert.Equal(goal, entry.PerformanceGoal);
            Assert.Equal(actual, plan.CompletedPerformance);
            Assert.Equal(actual, entry.CompletedPerformance);
            Assert.Equal(goal, summary.Metrics!.Performance.AmountGoal);
            Assert.Equal(actual, summary.Metrics.Performance.Amount);
            var profitGoal = kind == "week" ? 9_999_999_999L : 1L;
            Assert.Equal(profitGoal, plan.GrossProfitGoal);
            Assert.Equal(profitGoal, entry.GrossProfitGoal);
            Assert.Equal(profit, plan.CompletedGrossProfit);
            Assert.Equal(profit, entry.CompletedGrossProfit);
            Assert.Equal(new MarketingBoardPerformance(profit, profitGoal), summary.Metrics.GrossProfit);
            Assert.Equal(0m, summary.Metrics.Opportunities.Amount);
            var details = await Details(client, "personal", "performance", kind);
            Assert.Equal(wins.OrderByDescending(p => p.CompletedDate).Select(p => new MarketingBoardDetail(
                "performance", sales.Id, crossYear.Name, p.Id, p.Name, p.Code, customer.FullName,
                p.Read().Quotes.Single(q => q.Status == "approved").Total, p.CompletedDate, true)), details);
            Assert.Equal(actual, details.Sum(d => d.Amount));
            var profits = await Details(client, "personal", "grossProfit", kind);
            Assert.Equal(details.Select(row => row with
            {
                Type = "grossProfit",
                Amount = row.Amount - wins.Single(p => p.Id == row.Id).Read().Quotes.Single(q => q.Status == "approved").CostTotal
            }), profits);
            Assert.Equal(profit, profits.Sum(d => d.Amount));
        }
    }

    [Fact]
    public async Task PerformanceExcludesMissingWithdrawnInvalidAndAmbiguousApprovals()
    {
        using var sales = await Login();
        var client = sales.Client;
        var customer = Customer();
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Add(customer);
        var opportunityAmount = 0m;
        SalesProject Add(string name, params ProjectQuote[] quotes)
        {
            const decimal amount = 500;
            var project = Project(customer, sales.Id, name, amount, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero));
            project.Stage = 7;
            project.Result = "won";
            project.CompletedDate = new(2025, 1, 2);
            AddQuotes(project, quotes);
            db.Add(project);
            opportunityAmount += amount;
            return project;
        }
        Add("缺失报价");
        Add("仅有草稿或驳回", Quote(400, "draft"), Quote(300, "rejected"));
        Add("审批中", Quote(300, "pending"));
        Add("通过后撤回仍保留全部通过节点", Quote(400, "withdrawn"));
        Add("多张已通过", Quote(400), Quote(300));
        Add("通过与审批中并存", Quote(400), Quote(300, "pending"));
        foreach (var (status, lastStep) in new[] { ("approved", "pending"), ("approved", "skipped"), ("pending", "approved") })
        {
            var quote = Quote(300, status);
            quote.Steps[^1].Status = lastStep;
            Add($"报价与末级状态-{status}-{lastStep}", quote);
        }
        var incomplete = Quote(300);
        incomplete.Steps.RemoveAt(1);
        Add("审批层级不足", incomplete);
        var missingStep = Quote(300);
        missingStep.Steps[0] = null!;
        Add("审批节点缺失", missingStep);
        Add("零报价", Quote(0));
        Add("负报价", Quote(-1));
        Add("负采购成本", Quote(300, cost: -1));
        var missingCost = Add("缺失采购成本", Quote(300));
        var noCost = JsonNode.Parse(missingCost.Content)!;
        Assert.True(noCost["quotes"]![0]!.AsObject().Remove("costTotal"));
        missingCost.Content = noCost.ToJsonString();
        var malformed = Add("报价金额格式错误", Quote(300));
        var snapshot = JsonNode.Parse(malformed.Content)!;
        snapshot["quotes"]![0]!["total"] = "无效";
        malformed.Content = snapshot.ToJsonString();
        await db.SaveChangesAsync(Token);
        await SeedWeekParents(sales);
        var plan = await Save(client, Week);
        Assert.Equal(0m, plan.CompletedPerformance);
        Assert.Equal(0m, plan.CompletedGrossProfit);
        var entry = Assert.Single((await Entries(client)).Items, p => p.Id == plan.Id);
        Assert.Equal(0m, entry.CompletedPerformance);
        Assert.Equal(0m, entry.CompletedGrossProfit);
        var metrics = (await Overview(client)).Personal.Week.Metrics!;
        Assert.Equal(opportunityAmount, metrics.Opportunities.Amount);
        Assert.Equal(0m, metrics.Performance.Amount);
        Assert.Equal(0m, metrics.GrossProfit.Amount);
        Assert.Empty(await Details(client, "personal", "performance"));
        Assert.Empty(await Details(client, "personal", "grossProfit"));
        var evidence = (await Review(client, plan.Id)).Review.Evidence.Plan;
        Assert.Equal(0m, evidence.CompletedPerformance);
        Assert.Equal(0m, evidence.CompletedGrossProfit);
    }

    [Fact]
    public async Task ImportedWinWithoutAmountOrQuoteCountsAsAnOpportunityButNotPerformance()
    {
        using var sales = await Login();
        var client = sales.Client;
        await SeedWeekParents(sales);
        await using var services = factory.Services.CreateAsyncScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = Customer();
        // The cross-year week has a known amount; its December parent has only the imported project.
        var signed = new SalesProject
        {
            SourceId = Guid.NewGuid().ToString("N"), SourceStage = "已签约", Stage = 7, Result = "won",
            CustomerId = customer.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"], OwnerId = sales.Id,
            Name = "来源签约", ProjectStatus = "unknown", ProjectType = "other",
            CreatedAt = new(2024, 12, 31, 0, 0, 0, TimeSpan.Zero), ExpectedSigningDate = new(2024, 12, 31),
            CompletedDate = new(2024, 12, 31), OpportunityAmount = null
        };
        db.AddRange(customer, signed, Project(customer, sales.Id, "本地商机", 12.34m, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero)));
        await db.SaveChangesAsync(Token);
        var plan = await Save(client, Week);
        Assert.Null(Assert.Single(plan.Opportunities, p => p.Id == signed.Id).Amount);
        var entries = (await Entries(client)).Items;
        Assert.Equal(0m, Assert.Single(entries, p => p.Kind == "month").CompletedAmount);
        Assert.Equal(12.34m, Assert.Single(entries, p => p.Id == plan.Id).CompletedAmount);
        var personal = (await Overview(client)).Personal;
        Assert.Equal(0m, personal.Month.Metrics!.Opportunities.Amount);
        var week = personal.Week.Metrics!;
        Assert.Equal(2, week.Opportunities.Count);
        Assert.Equal(12.34m, week.Opportunities.Amount);
        Assert.Equal(0m, week.Performance.Amount);
        Assert.Equal(0m, week.GrossProfit.Amount);
        var details = await client.GetFromJsonAsync<MarketingBoardDetails>(DetailsWeek + "personal&dimension=opportunities", Token);
        Assert.Null(Assert.Single(details!.Items, p => p.Id == signed.Id).Amount);
        var evidence = (await Review(client, plan.Id)).Review.Evidence;
        Assert.Null(Assert.Single(evidence.Deals, d => d.Id == signed.Id).Amount);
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
        var empty = Group(db, root.Id, viewer.Id);
        var group = Group(db, root.Id, viewer.Id);
        group.SortOrder = 1;
        (await db.Users.SingleAsync(u => u.Id == sales.Id, Token)).PrimaryDepartmentId = group.Id;
        (await db.Users.SingleAsync(u => u.Id == colleague.Id, Token)).PrimaryDepartmentId = group.Id;
        var start = new DateTimeOffset(2024, 12, 29, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(7);
        var customer = Customer();
        var shared = Project(customer, sales.Id, "同期推进", 10, start);
        var next = Project(customer, sales.Id, "下周新建", 30, until);
        var closed = Project(customer, sales.Id, "周末已完结", 20, until.AddTicks(-10));
        Complete(closed, new(2025, 1, 5), 17.85m);
        var channel = Channel();
        var later = Channel();
        var buyer = SourceContact(customer);
        var partner = SourceContact(channel);
        var laterPartner = SourceContact(later);
        var assistant = SourceContact(later, "渠道助理");
        buyer.Id = later.Id; // Neither a project follow-up nor a channel source covers a breakthrough contact.
        var primary = ProjectContact(shared);
        var director = SourceContact(customer, "负责人");
        shared.ContactIds = [primary.Id, buyer.Id];
        shared.ContactNames = [primary.Name, buyer.Name];
        shared.ChannelIds = [channel.Id, later.Id];
        shared.ChannelNames = [channel.FullName, later.FullName];
        db.AddRange(customer, shared, primary, director, next, ProjectContact(next), closed, channel, later, buyer, partner, laterPartner, assistant,
            new CustomerChannel { CustomerId = customer.Id, ChannelId = channel.Id },
            new CustomerChannel { CustomerId = customer.Id, ChannelId = later.Id },
            Project(customer, sales.Id, "上周", 500, start.AddTicks(-10)),
            Project(customer, sales.Id, "本季上月", 100, start.AddMonths(-1)),
            Project(customer, sales.Id, "上季度", 200, start.AddMonths(-3)),
            Project(customer, colleague.Id, "同事商机", 77, start), Project(customer, viewer.Id, "查询人商机", 888, start));
        await db.SaveChangesAsync(Token);

        var input = Week with { PerformanceGoal = 90.99m,
            OpportunityItems = [Opportunity(customer, "甲", 0), Opportunity(customer, "乙", 30_000), Opportunity(customer, "丙")],
            Projects = [Promotion(shared, 1), Promotion(next, 1)],
            Breakthroughs = [Breakthrough(customer, primary, director), Breakthrough(customer, buyer)] };
        await SeedWeekParents(sales, colleague, viewer);
        await Save(sales.Client, input);
        shared.OpportunityAmount = 40;
        await db.SaveChangesAsync(Token);
        await Save(colleague.Client, Week with { Projects = [Promotion(shared)], Breakthroughs = [Breakthrough(customer, primary)] });
        await CreateJanuary(sales.Client, 90.99m);

        await FollowProject(colleague.Client, shared, 1, "2024-12-30");
        await FollowProject(colleague.Client, shared, 2, "2024-12-31");
        await FollowProject(colleague.Client, next, 1, "2025-01-06");
        await RecordBreakthrough(colleague.Client, customer, "2024-12-30", primary);
        await RecordBreakthroughResult(colleague.Client, customer, "2025-01-05", false, director, buyer);
        await RecordBreakthrough(colleague.Client, customer, "2025-01-06", buyer);
        await Expect(HttpStatusCode.OK, colleague.Client.PostAsJsonAsync($"/api/sales-projects/{shared.Id}/follow-ups",
            new SalesFollowUpInput(3, new(2025, 1, 5), "联合评审", ContactIds: shared.ContactIds,
                Channels: [new(later.Id, [assistant.Id, laterPartner.Id]), new(channel.Id, [partner.Id])]), Token));
        await RecordSource(colleague.Client, buyer, "2025-01-05", laterPartner, assistant, partner);
        await RecordSource(colleague.Client, buyer, "2025-01-05");
        await Expect(HttpStatusCode.Conflict, colleague.Client.PutAsJsonAsync($"/api/customers/{customer.Id}/channels",
            new { channelIds = Array.Empty<Guid>() }, Token));
        var partial = await Overview(client, group.Id);
        Assert.Equal(new MarketingBoardCounts(0, 2), Assert.Single(partial.Members, m => m.UserId == sales.Id).Week.Metrics!.Breakthroughs);
        Assert.Equal(new MarketingBoardCounts(1, 1), Assert.Single(partial.Members, m => m.UserId == colleague.Id).Week.Metrics!.Breakthroughs);
        await RecordBreakthrough(colleague.Client, customer, "2024-12-31", director);
        var work = await Details(sales.Client, "personal", "breakthroughs");
        Assert.Equal(new DateOnly(2024, 12, 31), Assert.Single(work, c => c.Completed).Date);
        Assert.Null(Assert.Single(work, c => !c.Completed).Date);

        var overview = await Overview(client);
        Assert.True(overview.CanUseChannels);
        Assert.Equal(new[] { empty.Id, group.Id }, overview.Groups.Select(g => g.Id));
        Assert.Equal(group.Id, overview.GroupId);
        Assert.Equal(new MarketingBoardPeriods(new("year", new(2024, 1, 1), new(2024, 12, 31)),
            new("quarter", new(2024, 10, 1), new(2024, 12, 31)), new("month", new(2024, 12, 1), new(2024, 12, 31)),
            new("week", new(2024, 12, 30), new(2025, 1, 5))), overview.Periods);
        Assert.Equal(viewer.Id, overview.Personal.UserId);
        Assert.Equal(888m, overview.Personal.Month.Metrics!.Opportunities.Amount);
        Assert.Equal(new[] { sales.Id, colleague.Id }.Order(), overview.Members.Select(p => p.UserId).Order());
        var seller = Assert.Single(overview.Members, p => p.UserId == sales.Id);
        var expected = new MarketingBoardMetrics(new(2, 3, 60, 40_000), new(17.85m, 90.99m), new(9.85m, 1), new(1, 2), new(1, 2));
        Assert.Equal(new MarketingBoardSummary("filled", expected), seller.Week);
        Assert.Equal(seller, (await Overview(sales.Client, date: "2024-12-30")).Personal);
        Assert.Equal(new MarketingBoardMetrics(new(1, 0, 77, 0), new(0, 0), new(0, 1), new(0, 1), new(1, 1)),
            Assert.Single(overview.Members, item => item.UserId == colleague.Id).Week.Metrics);
        Assert.Equal(540m, seller.Month.Metrics!.Opportunities.Amount);
        Assert.Equal(640m, seller.Quarter.Metrics!.Opportunities.Amount);
        Assert.Equal(840m, seller.Year.Metrics!.Opportunities.Amount);

        var january = await Overview(client, group.Id, "2025-01-31");
        Assert.Equal(new MarketingBoardPeriod("month", new(2025, 1, 1), new(2025, 1, 31)), january.Periods.Month);
        Assert.Equal(new MarketingBoardMetrics(new(0, 0, 50, 90.99m), new(17.85m, 100), new(9.85m, 1), new(0, 0), new(0, 0)),
            Assert.Single(january.Members, item => item.UserId == sales.Id).Month.Metrics);
        Assert.Equal("missing", Assert.Single(january.Members, item => item.UserId == colleague.Id).Month.Status);

        var home = Group(db, root.Id);
        (await db.Users.SingleAsync(u => u.Id == viewer.Id, Token)).PrimaryDepartmentId = home.Id;
        await db.SaveChangesAsync(Token);
        var own = await Overview(client);
        Assert.Equal(home.Id, own.GroupId);
        Assert.Equal(overview.Personal, Assert.Single(own.Members));
        var selected = await Overview(client, group.Id);
        Assert.Equal(own.Personal, selected.Personal);
        Assert.Equal(overview.Members, selected.Members);

        using var revoke = await sales.Client.DeleteAsync(channels, Token);
        revoke.EnsureSuccessStatusCode();
        var restricted = await Overview(client, group.Id);
        Assert.False(restricted.CanUseChannels);
        Assert.Equal(expected, Assert.Single(restricted.Members, p => p.UserId == sales.Id).Week.Metrics);
        await Expect(HttpStatusCode.NoContent, sales.Client.DeleteAsync($"/api/channels/{channel.Id}", Token));
        Assert.Equal(expected, (await Overview(sales.Client)).Personal.Week.Metrics);
        await RecordBreakthrough(colleague.Client, customer, "2025-01-05", buyer);
        var complete = await Overview(client, group.Id);
        Assert.Equal(new MarketingBoardCounts(2, 2), Assert.Single(complete.Members, m => m.UserId == sales.Id).Week.Metrics!.Breakthroughs);
    }
}
