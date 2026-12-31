using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests
{
    private static DateOnly QuarterStart(DateOnly day) => new(day.Year, (day.Month - 1) / 3 * 3 + 1, 1);
    private static DateTimeOffset BeijingMidnight(DateOnly date) =>
        new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(8)).ToUniversalTime();

    private static object Metric(decimal amount, int count) => new { amount, count };
    private static MarketingPlan Plan(Session owner, DateOnly date, decimal performance, long profit) => new() {
        UserId = owner.UserId, Kind = "quarter", Start = date, PerformanceGoal = performance, GrossProfitGoal = profit, Version = 1
    };

    private async Task LinkForecastOrders(params (SalesProject Project, decimal? Amount, string? Profit, string? Margin)[] values)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        var orders = await AddOrders(values[0].Project.CustomerId, values.Length, rows => {
            for (var i = 0; i < rows.Length; i++)
            {
                rows[i].Amount = values[i].Amount;
                rows[i].Currency = null;
                rows[i].WebFields = values[i].Profit == null && values[i].Margin == null ? null : history.Protect(new {
                    grossProfit = values[i].Profit, grossMargin = values[i].Margin, targetGrossProfit = "99999", purchaseCost = "12345"
                });
            }
        });
        for (var i = 0; i < orders.Length; i++)
            db.Add(new SalesProjectOrder { ProjectId = values[i].Project.Id, OrderId = orders[i].Id, LinkedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(Token);
    }

    [Fact]
    public async Task ProjectBoardForecastCombinesLinkedOrdersAndOpenEstimatesOncePerProject()
    {
        var sales = await Login(); using var client = sales.Client;
        var start = QuarterStart(BeijingToday);
        var next = start.AddMonths(3);
        var after = next.AddMonths(3);
        var input = (await Input(sales)) with { ExpectedSigningDate = start, ProjectStatus = "committed", OpportunityAmount = 90 };
        SalesProject Win(DateOnly date, params ProjectQuote[] quotes)
        {
            var row = BoardRow(input with { IsImportant = true }, "won", quotes);
            row.CompletedDate = date;
            row.CreatedAt = BeijingMidnight(start);
            return row;
        }
        var old = Win(start, BoardQuote(20.01m, cost: 0));
        old.CreatedAt = old.CreatedAt.AddSeconds(-1);
        var won = Win(next.AddDays(-1), BoardQuote(10, "rejected"), BoardQuote(80.01m, cost: 100.02m), BoardQuote(900, "draft"));
        won.ExpectedSigningDate = next;
        var noQuote = Win(start);
        var nextWin = Win(next, BoardQuote(44.42m, cost: 44.44m));
        await SaveBoardRows(old, won, noQuote, Win(start, BoardQuote(900), BoardQuote(1, "pending")),
            nextWin, Win(start.AddDays(-1), BoardQuote(500)), Win(after, BoardQuote(600)),
            BoardRow(input with { OpportunityAmount = 100.09m, IsImportant = true }, "open", BoardQuote(95.11m, cost: 100.10m)),
            BoardRow(input with { OpportunityAmount = 25.02m }, "open"),
            BoardRow(input with { OpportunityAmount = 200, EstimatedGrossProfit = 4.56m, ProjectStatus = "sprint", IsLowRisk = true,
                ExpectedSigningDate = next.AddDays(-1) }, "open", BoardQuote(210.12m, cost: 180.10m)),
            BoardRow(input with { OpportunityAmount = 300, ProjectStatus = "sprint", IsImportant = true }, "open", BoardQuote(300)),
            BoardRow(input with { OpportunityAmount = 400, ProjectStatus = "highRisk" }, "open", BoardQuote(400)),
            BoardRow(input with { OpportunityAmount = 500, ExpectedSigningDate = next }, "open", BoardQuote(400, cost: 450)),
            BoardRow(input with { OpportunityAmount = 800, ProjectStatus = "sprint", IsLowRisk = true, IsImportant = true,
                ExpectedSigningDate = after.AddDays(-1) }, "open", BoardQuote(999), BoardQuote(1, "pending")),
            BoardRow(input with { OpportunityAmount = 70, ExpectedSigningDate = next }, "lost", BoardQuote(70)),
            BoardRow(input with { ExpectedSigningDate = start.AddDays(-1) }, "open"),
            BoardRow(input with { ExpectedSigningDate = after }, "open"));
        await LinkForecastOrders((won, 101.12m, "-12.56", "-10.00%"), (won, 23.45m, "2.55", "20.00%"),
            (noQuote, 8.90m, null, null), (nextWin, 51.19m, "-50.02", "-97.715%"));

        var board = await Read(client, $"/api/sales-projects/board?mine=true&customerId={input.CustomerId}");
        Assert.Equal(17, board.GetProperty("summary").GetProperty("count").GetInt32());
        var forecast = board.GetProperty("forecast");
        Assert.Equal(["createdAndWon", "current", "monthNew", "next", "nextSigning", "weekNew"],
            forecast.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        AssertJson(forecast.GetProperty("current"), new {
            start, performanceGoal = (decimal?)null, grossProfitGoal = (decimal?)null,
            completed = Metric(133.47m, 4), predicted = Metric(458.58m, 7), important = Metric(400.09m, 2), grossProfit = Metric(-2.99m, 7),
            completedGrossMargin = -4.06m, // (101.12 × -10 + 23.45 × 20 + 8.90 × 0) / 133.47
            profitBreakdown = new { completed = -10.01m, committed = 2.46m, lowRisk = 4.56m },
            committed = Metric(125.11m, 2), lowRisk = Metric(200, 1), otherSprint = Metric(300, 1), highRisk = Metric(400, 1),
            pipeline = Metric(1025.11m, 5), gap = (decimal?)null
        });
        AssertJson(forecast.GetProperty("next"), new {
            start = next, performanceGoal = (decimal?)null, grossProfitGoal = (decimal?)null,
            completed = Metric(51.19m, 1), predicted = Metric(1351.19m, 3), important = Metric(800, 1), grossProfit = Metric(-47.56m, 3),
            completedGrossMargin = -97.72m,
            profitBreakdown = new { completed = -50.02m, committed = 1.23m, lowRisk = 1.23m },
            committed = Metric(500, 1), lowRisk = Metric(800, 1), otherSprint = Metric(0, 0), highRisk = Metric(0, 0),
            pipeline = Metric(1300, 2), gap = (decimal?)null
        });
        AssertJson(forecast.GetProperty("createdAndWon"), Metric(80.01m, 1));
        AssertJson(forecast.GetProperty("nextSigning"), Metric(1460, 4));
    }

    [Fact]
    public async Task ProjectBoardForecastUsesSelectedSigningQuarterAndNextAcrossYearsWithoutExpandingBoardTotals()
    {
        var sales = await Login(); using var client = sales.Client;
        var today = BeijingToday;
        var start = new DateOnly(today.Year - 2, 10, 1);
        var next = start.AddMonths(3);
        var after = next.AddMonths(3);
        var input = (await Input(sales)) with { ExpectedSigningDate = start, ProjectStatus = "committed",
            OpportunityAmount = 100, IsImportant = true };
        SalesProject Win(DateOnly signing, DateOnly completed, decimal total)
        {
            var row = BoardRow(input with { ExpectedSigningDate = signing }, "won", BoardQuote(total));
            row.CompletedDate = completed;
            row.CreatedAt = BeijingMidnight(start).AddSeconds(-1);
            return row;
        }
        var early = Win(start.AddDays(-1), start, 40);
        early.CreatedAt = BeijingMidnight(start);
        var excluded = Win(next, start, 1000);
        excluded.IsImportant = false;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.MarketingPlans.AddRange(Plan(sales, start, 100, 11), Plan(sales, next, 200, 22));
        var late = Win(next.AddDays(-1), next, 24);
        var currentWin = Win(next, next.AddDays(-1), 30);
        var followingWin = Win(after, after.AddDays(-1), 36);
        db.SalesProjects.AddRange(BoardRow(input, "open"), late, early, excluded, currentWin, followingWin,
            BoardRow(input with { ExpectedSigningDate = next, OpportunityAmount = 200 }, "open"),
            BoardRow(input with { ExpectedSigningDate = after.AddDays(-1), OpportunityAmount = 57 }, "lost"));
        await db.SaveChangesAsync(Token);

        await LinkForecastOrders((early, 40, null, "10%"), (late, 24, null, null), (currentWin, 30, null, "24%"),
            (followingWin, 36, null, null), (excluded, 1000, null, "90%"));
        var query = $"?mine=true&customerId={input.CustomerId}&starred=true&dateField=expectedSigningDate&from={start:O}&to={next.AddDays(-1):O}";
        var board = await Read(client, "/api/sales-projects/board" + query);
        Assert.InRange(board.GetProperty("today").Deserialize<DateOnly>(), today, BeijingToday);
        var summary = board.GetProperty("summary");
        Assert.Equal(2, summary.GetProperty("count").GetInt32());
        Assert.Equal(1, summary.GetProperty("overdue").GetInt32());
        Assert.Equal(24m, summary.GetProperty("contractAmount").GetDecimal());
        AssertJson(BoardMetrics(board, "statuses", "committed"), summary);
        Assert.Equal(1, BoardMetrics(board, "results", "won").GetProperty("count").GetInt32());
        Assert.Equal(2, board.GetProperty("months").GetArrayLength());
        var list = await Read(client, "/api/sales-projects" + query);
        Assert.Equal(2, list.GetProperty("total").GetInt32());
        Assert.Equal(new[] { 0, 0, 0, 1, 0, 0, 1 }, list.GetProperty("stageCounts").Deserialize<int[]>());

        var forecast = board.GetProperty("forecast");
        var current = forecast.GetProperty("current");
        var following = forecast.GetProperty("next");
        Assert.Equal(start, current.GetProperty("start").Deserialize<DateOnly>());
        Assert.Equal(next, following.GetProperty("start").Deserialize<DateOnly>());
        Assert.Equal(100m, current.GetProperty("performanceGoal").GetDecimal());
        Assert.Equal(22m, following.GetProperty("grossProfitGoal").GetDecimal());
        Assert.Equal(200m, current.GetProperty("gap").GetDecimal());
        Assert.Equal(1200m, following.GetProperty("gap").GetDecimal());
        AssertJson(current.GetProperty("completed"), Metric(70, 2));
        Assert.Equal(16m, current.GetProperty("completedGrossMargin").GetDecimal());
        AssertJson(current.GetProperty("predicted"), Metric(170, 3));
        AssertJson(following.GetProperty("completed"), Metric(60, 2));
        AssertJson(following.GetProperty("pipeline"), Metric(200, 1));
        AssertJson(forecast.GetProperty("createdAndWon"), Metric(40, 1));
        AssertJson(forecast.GetProperty("nextSigning"), Metric(357, 3));
        AssertJson(forecast.GetProperty("weekNew"), Metric(100, 1));
        AssertJson(forecast.GetProperty("monthNew"), Metric(100, 1));
    }

    [Fact]
    public async Task ProjectBoardForecastAnchorsFullYearsAndRespectsExplicitDateFieldsAndPartialRanges()
    {
        var sales = await Login(); using var client = sales.Client;
        var today = BeijingToday;
        var year = new DateOnly(today.Year - 2, 1, 1);
        var end = year.AddYears(1).AddDays(-1);
        var start = QuarterStart(today).AddYears(-2);
        var next = start.AddMonths(3);
        var input = (await Input(sales)) with { ExpectedSigningDate = next, OpportunityAmount = 80 };
        var won = BoardRow(input with { ExpectedSigningDate = year.AddDays(-1) }, "won", BoardQuote(31));
        won.CreatedAt = BeijingMidnight(start).AddSeconds(-1);
        won.UpdatedAt = BeijingMidnight(start);
        won.CompletedDate = start;
        var open = BoardRow(input, "open");
        open.CreatedAt = BeijingMidnight(start);
        await SaveBoardRows(won, open, BoardRow(input with { ExpectedSigningDate = end }, "lost"));
        await LinkForecastOrders((won, 31, null, null));

        async Task<JsonElement> Forecast(string field, DateOnly from, DateOnly to, int count)
        {
            var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}&dateField={field}&from={from:O}&to={to:O}");
            Assert.Equal(count, board.GetProperty("summary").GetProperty("count").GetInt32());
            return board.GetProperty("forecast");
        }
        var annual = await Forecast("expectedSigningDate", year, end, next.Year == year.Year ? 2 : 1);
        Assert.Equal(start, annual.GetProperty("current").GetProperty("start").Deserialize<DateOnly>());
        AssertJson(annual.GetProperty("current").GetProperty("completed"), Metric(31, 1));
        AssertJson(annual.GetProperty("next").GetProperty("pipeline"), Metric(80, 1));
        var created = await Forecast("createdAt", start, next.AddDays(-1), 1);
        Assert.Equal(start, created.GetProperty("current").GetProperty("start").Deserialize<DateOnly>());
        AssertJson(created.GetProperty("current").GetProperty("completed"), Metric(0, 0));
        AssertJson(created.GetProperty("nextSigning"), Metric(80, 1));
        foreach (var field in new[] { "updatedAt", "completedDate" })
        {
            var filtered = await Forecast(field, year, end, 1);
            AssertJson(filtered.GetProperty("current").GetProperty("completed"), Metric(31, 1));
            AssertJson(filtered.GetProperty("nextSigning"), Metric(0, 0));
        }
        var partial = await Forecast("expectedSigningDate", year.AddDays(1), end, next.Year == year.Year ? 2 : 1);
        Assert.Equal(QuarterStart(today), partial.GetProperty("current").GetProperty("start").Deserialize<DateOnly>());
        var last = await Forecast("expectedSigningDate", new(9999, 7, 1), new(9999, 9, 30), 0);
        Assert.Equal(new DateOnly(9999, 10, 1), last.GetProperty("next").GetProperty("start").Deserialize<DateOnly>());
    }

    [Fact]
    public async Task BoardAndCustomerCountOpportunitiesWithoutInventingApprovedSales()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with { ExpectedSigningDate = BeijingToday };
        var risk = BoardRow(input with { ProjectStatus = "highRisk", OpportunityAmount = 60.02m }, "open");
        var signed = BoardRow(input with { OpportunityAmount = 120.01m }, "won");
        var committed = BoardRow(input with { ProjectStatus = "committed", OpportunityAmount = 12.03m }, "open");
        await SaveBoardRows(risk, signed, committed);

        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        var summary = board.GetProperty("summary");
        Assert.Equal(3, summary.GetProperty("count").GetInt32());
        Assert.Equal(192.06m, summary.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(1, BoardMetrics(board, "statuses", "highRisk").GetProperty("count").GetInt32());
        Assert.Equal(1, summary.GetProperty("won").GetInt32());
        Assert.Equal(0, summary.GetProperty("approvedCount").GetInt32());
        Assert.Equal(0, summary.GetProperty("contractCount").GetInt32());
        var forecast = board.GetProperty("forecast");
        AssertJson(forecast.GetProperty("weekNew"), new { amount = 192.06m, count = 3 });
        var current = forecast.GetProperty("current");
        AssertJson(current.GetProperty("pipeline"), new { amount = 72.05m, count = 2 });
        AssertJson(current.GetProperty("predicted"), Metric(12.03m, 2));
        AssertJson(current.GetProperty("grossProfit"), Metric(1.23m, 2));
        AssertJson(current.GetProperty("completed"), Metric(0, 1));
        Assert.Equal(0m, current.GetProperty("profitBreakdown").GetProperty("completed").GetDecimal());
        Assert.Equal(0m, current.GetProperty("completedGrossMargin").GetDecimal());
        AssertJson(current.GetProperty("important"), Metric(0, 0));

        var overview = (await Read(client, $"/api/customers/{input.CustomerId}/overview")).GetProperty("projects");
        Assert.Equal(3, overview.GetProperty("total").GetInt32());
        Assert.Equal(192.06m, overview.GetProperty("amount").GetDecimal());
    }

    [Fact]
    public async Task ProjectBoardForecastRespectsOrderAndSupplementPermissionsEvenWhenFilteredToOneWin()
    {
        var admin = await Login(); using var adminClient = admin.Client;
        var viewer = await Login(Role.User); using var client = viewer.Client;
        await GrantProjectAccess(admin, viewer);
        var input = (await Input(admin)) with { OwnerId = viewer.UserId, ExpectedSigningDate = BeijingToday };
        var won = BoardRow(input, "won");
        await SaveBoardRows(won);
        await LinkForecastOrders((won, 150.09m, "18.01", "13.26%"));
        async Task<JsonElement> Current() => (await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}"))
            .GetProperty("forecast").GetProperty("current");
        var restricted = await Current();
        Assert.Equal(JsonValueKind.Null, restricted.GetProperty("completedGrossMargin").ValueKind);
        foreach (var field in new[] { "completed", "predicted", "grossProfit" })
            Assert.Equal(JsonValueKind.Null, restricted.GetProperty(field).GetProperty("amount").ValueKind);
        await GrantAccess(admin, PermissionCatalog.SalesOrdersAccess, viewer);
        var visible = await Current();
        AssertJson(visible.GetProperty("predicted"), Metric(150.09m, 1));
        Assert.Equal(JsonValueKind.Null, visible.GetProperty("grossProfit").GetProperty("amount").ValueKind);
        Assert.Equal(JsonValueKind.Null, visible.GetProperty("profitBreakdown").GetProperty("completed").ValueKind);
        Assert.Equal(JsonValueKind.Null, visible.GetProperty("completedGrossMargin").ValueKind);
    }

    [Theory]
    [InlineData("weekNew")]
    [InlineData("monthNew")]
    public async Task ProjectBoardForecastUsesBeijingCreationBoundariesAcrossAllFilteredPages(string metric)
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with { Name = Guid.NewGuid().ToString("N"), OpportunityAmount = 10 };
        var today = BeijingToday;
        var start = metric == "weekNew" ? today.AddDays(-(((int)today.DayOfWeek + 6) % 7)) : new DateOnly(today.Year, today.Month, 1);
        var from = BeijingMidnight(start);
        var until = BeijingMidnight(metric == "weekNew" ? start.AddDays(7) : start.AddMonths(1));
        SalesProject Row(DateTimeOffset created, string result = "open")
        {
            var row = BoardRow(input, result);
            row.CreatedAt = created;
            return row;
        }
        var excluded = Row(from);
        excluded.Name = "其他项目";
        var last = Row(until.AddSeconds(-1), "lost");
        last.OpportunityAmount = 33.01m;
        await SaveBoardRows([.. Enumerable.Range(0, 20).Select(_ => Row(from)), last,
            Row(from.AddSeconds(-1)), Row(until), Row(from, "invalid"), excluded]);
        var board = await Read(client, $"/api/sales-projects/board?search={input.Name}&result=open&result=lost&page=2");
        Assert.Equal(23, board.GetProperty("summary").GetProperty("count").GetInt32());
        AssertJson(board.GetProperty("forecast").GetProperty(metric), new { amount = 233.01m, count = 21 });
    }

    [Fact]
    public async Task ProjectBoardForecastRequiresAccessToEverySelectedOwnerAndKeepsGoalsIndependentOfProjects()
    {
        var admin = await Login(); using var adminClient = admin.Client;
        var viewer = await Login(Role.User); using var client = viewer.Client;
        var peer = await Login(Role.User); using var peerClient = peer.Client;
        var member = await Login(Role.User); using var memberClient = member.Client;
        await GrantProjectAccess(admin, viewer);
        var start = QuarterStart(BeijingToday);
        var next = start.AddMonths(3);
        var input = (await Input(admin)) with { OwnerId = viewer.UserId, ProjectStatus = "committed", ExpectedSigningDate = start,
            OpportunityAmount = 100 };
        var path = $"/api/sales-projects/board?customerId={input.CustomerId}";
        async Task<JsonElement> Forecast(HttpClient user, string query) => (await Read(user, path + query)).GetProperty("forecast");
        static void Check(JsonElement quarter, decimal? performance, decimal? profit, decimal? gap)
        {
            Assert.Equal(performance, quarter.GetProperty("performanceGoal").Deserialize<decimal?>());
            Assert.Equal(profit, quarter.GetProperty("grossProfitGoal").Deserialize<decimal?>());
            Assert.Equal(gap, quarter.GetProperty("gap").Deserialize<decimal?>());
        }
        var before = (await Forecast(adminClient, "")).GetProperty("current").GetProperty("performanceGoal").Deserialize<decimal?>() ?? 0m;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var root = await db.Departments.SingleAsync(d => d.ParentId == null, Token);
        var home = new Department { Name = TestDataSeeder.RandomName(), ParentId = root.Id };
        var led = new Department { Name = TestDataSeeder.RandomName(), ParentId = root.Id, LeaderId = viewer.UserId };
        var child = new Department { Name = TestDataSeeder.RandomName(), ParentId = led.Id };
        db.Departments.AddRange(home, led, child);
        (await db.Users.SingleAsync(u => u.Id == viewer.UserId, Token)).PrimaryDepartmentId = home.Id;
        (await db.Users.SingleAsync(u => u.Id == peer.UserId, Token)).PrimaryDepartmentId = home.Id;
        (await db.Users.SingleAsync(u => u.Id == admin.UserId, Token)).PrimaryDepartmentId = child.Id;
        var employee = await db.Users.SingleAsync(u => u.Id == member.UserId, Token);
        employee.PrimaryDepartmentId = led.Id;
        db.MarketingPlans.AddRange(Plan(viewer, start, 0, 15), Plan(peer, start, 30.25m, 6), Plan(member, start, 5.50m, 4),
            Plan(admin, start, 100, 20), Plan(peer, next, 100.01m, 2),
            new MarketingPlan { UserId = viewer.UserId, Kind = "quarter", Start = next },
            new MarketingPlan { UserId = viewer.UserId, Kind = "month", Start = start, PerformanceGoal = 999, GrossProfitGoal = 1, Version = 1 });
        db.SalesProjects.AddRange(BoardRow(input with { IsImportant = true }, "open"), BoardRow(input, "won", BoardQuote(10.15m)));
        await db.SaveChangesAsync(Token);

        var mine = await Forecast(client, "&mine=true");
        Check(mine.GetProperty("current"), 0, 15, -100);
        Check(mine.GetProperty("next"), null, null, null);
        var selected = $"&ownerId={viewer.UserId}&ownerId={peer.UserId}&ownerId={peer.UserId}&ownerId={member.UserId}";
        var team = await Forecast(client, selected + "&starred=false");
        Check(team.GetProperty("current"), 35.75m, 25, 257.5m);
        Check(team.GetProperty("next"), 100.01m, 2, 1000.1m);
        var starred = await Read(client, path + selected + "&starred=true");
        Assert.Equal(1, starred.GetProperty("summary").GetProperty("count").GetInt32());
        Assert.Equal(1, BoardMetrics(starred, "statuses", "committed").GetProperty("count").GetInt32());
        var current = starred.GetProperty("forecast").GetProperty("current");
        Check(current, 35.75m, 25, 257.5m);
        AssertJson(current.GetProperty("predicted"), new { amount = 100, count = 1 });
        Check((await Forecast(client, selected + "&stage=1")).GetProperty("current"), 35.75m, 25, 357.5m);
        Check((await Forecast(client, $"&mine=true&ownerId={peer.UserId}")).GetProperty("current"), null, null, null);

        // The child group is not led by the viewer, and its member has no matching project or next-quarter plan.
        var mixed = selected + $"&ownerId={admin.UserId}";
        foreach (var query in new[] { mixed, "" })
        {
            var hidden = await Forecast(client, query);
            Check(hidden.GetProperty("current"), null, null, null);
            Check(hidden.GetProperty("next"), null, null, null);
            AssertJson(hidden.GetProperty("current").GetProperty("predicted"), Metric(100, 2));
        }
        Check((await Forecast(adminClient, mixed)).GetProperty("current"), 135.75m, 45, 1257.5m);
        Assert.Equal(before + 135.75m, (await Forecast(adminClient, "")).GetProperty("current").GetProperty("performanceGoal").GetDecimal());
        employee.IsDisabled = true;
        await db.SaveChangesAsync(Token);
        Check((await Forecast(client, selected)).GetProperty("current"), null, null, null);
    }
}
