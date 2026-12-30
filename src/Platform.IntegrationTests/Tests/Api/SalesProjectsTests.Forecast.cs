using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests
{
    private static DateOnly QuarterStart(DateOnly day) => new(day.Year, (day.Month - 1) / 3 * 3 + 1, 1);
    private static DateTimeOffset BeijingMidnight(DateOnly date) =>
        new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(8)).ToUniversalTime();

    [Fact]
    public async Task ProjectBoardForecastSeparatesSigningAndClosingQuartersAndCountsEachEffectiveQuoteOnce()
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
        await SaveBoardRows(old, won,
            Win(start, BoardQuote(700), BoardQuote(800)), Win(start, BoardQuote(900), BoardQuote(1, "pending")),
            Win(next, BoardQuote(44.42m, cost: 44.44m)), Win(start.AddDays(-1), BoardQuote(500)), Win(after, BoardQuote(600)),
            BoardRow(input with { OpportunityAmount = 100.09m, IsImportant = true }, "open", BoardQuote(95.11m, cost: 100.10m)),
            BoardRow(input with { OpportunityAmount = 25.02m }, "open"),
            BoardRow(input with { OpportunityAmount = 200, ProjectStatus = "sprint", IsLowRisk = true,
                ExpectedSigningDate = next.AddDays(-1) }, "open", BoardQuote(210.12m, cost: 180.10m)),
            BoardRow(input with { OpportunityAmount = 300, ProjectStatus = "sprint", IsImportant = true }, "open", BoardQuote(300)),
            BoardRow(input with { OpportunityAmount = 400, ProjectStatus = "highRisk" }, "open", BoardQuote(400)),
            BoardRow(input with { OpportunityAmount = 500, ExpectedSigningDate = next }, "open", BoardQuote(400, cost: 450)),
            BoardRow(input with { OpportunityAmount = 800, ProjectStatus = "sprint", IsLowRisk = true, IsImportant = true,
                ExpectedSigningDate = after.AddDays(-1) }, "open", BoardQuote(999), BoardQuote(1, "pending")),
            BoardRow(input with { OpportunityAmount = 70, ExpectedSigningDate = next }, "lost", BoardQuote(70)),
            BoardRow(input with { ExpectedSigningDate = start.AddDays(-1) }, "open"),
            BoardRow(input with { ExpectedSigningDate = after }, "open"));

        var board = await Read(client, $"/api/sales-projects/board?mine=true&customerId={input.CustomerId}");
        Assert.Equal(17, board.GetProperty("summary").GetProperty("count").GetInt32());
        var forecast = board.GetProperty("forecast");
        Assert.Equal(["createdAndWon", "current", "monthNew", "next", "nextSigning", "weekNew"],
            forecast.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        static object Metric(decimal amount, int count) => new { amount, count };
        AssertJson(forecast.GetProperty("current"), new {
            start, performanceGoal = (decimal?)null, grossProfitGoal = (decimal?)null,
            completed = Metric(100.02m, 2), predicted = Metric(425.13m, 5), important = Metric(400.09m, 2), grossProfit = Metric(25.03m, 4),
            committed = Metric(125.11m, 2), lowRisk = Metric(200, 1), otherSprint = Metric(300, 1), highRisk = Metric(400, 1),
            pipeline = Metric(1025.11m, 5), gap = (decimal?)null
        });
        AssertJson(forecast.GetProperty("next"), new {
            start = next, performanceGoal = (decimal?)null, grossProfitGoal = (decimal?)null,
            completed = Metric(44.42m, 1), predicted = Metric(1344.42m, 3), important = Metric(800, 1), grossProfit = Metric(-50.02m, 2),
            committed = Metric(500, 1), lowRisk = Metric(800, 1), otherSprint = Metric(0, 0), highRisk = Metric(0, 0),
            pipeline = Metric(1300, 2), gap = (decimal?)null
        });
        AssertJson(forecast.GetProperty("createdAndWon"), Metric(80.01m, 1));
        AssertJson(forecast.GetProperty("nextSigning"), Metric(1460, 4));
    }

    [Fact]
    public async Task BoardAndCustomerCountImportedProjectsWithoutInventingAmountsRiskOrApprovedSales()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with { ExpectedSigningDate = BeijingToday, ProjectStatus = "unknown" };
        var unclassified = BoardRow(input with { OpportunityAmount = 60.02m, IsImportant = true }, "open");
        unclassified.SourceId = Guid.NewGuid().ToString("N");
        unclassified.SourceStage = "中标";
        var signed = BoardRow(input with { OpportunityAmount = 120.01m }, "won");
        signed.SourceId = Guid.NewGuid().ToString("N");
        signed.SourceStage = "已签约";
        signed.CompletedDate = null;
        var missing = BoardRow(input with { ProjectStatus = "highRisk" }, "open");
        missing.SourceId = Guid.NewGuid().ToString("N");
        missing.OpportunityAmount = null;
        missing.EstimatedGrossProfit = null;
        var manual = BoardRow(input with { ProjectStatus = "committed", OpportunityAmount = 12.03m }, "open");
        await SaveBoardRows(unclassified, signed, missing, manual);

        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        var summary = board.GetProperty("summary");
        Assert.Equal(4, summary.GetProperty("count").GetInt32());
        Assert.Equal(192.06m, summary.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(2, BoardMetrics(board, "statuses", "unknown").GetProperty("count").GetInt32());
        Assert.Equal(1, summary.GetProperty("won").GetInt32());
        Assert.Equal(0, summary.GetProperty("approvedCount").GetInt32());
        Assert.Equal(0, summary.GetProperty("contractCount").GetInt32());
        var forecast = board.GetProperty("forecast");
        AssertJson(forecast.GetProperty("weekNew"), new { amount = 192.06m, count = 4 });
        var current = forecast.GetProperty("current");
        AssertJson(current.GetProperty("pipeline"), new { amount = 12.03m, count = 2 });
        AssertJson(current.GetProperty("predicted"), new { amount = 12.03m, count = 1 });
        foreach (var metric in new[] { "important", "completed", "grossProfit" })
            AssertJson(current.GetProperty(metric), new { amount = 0, count = 0 });

        var overview = (await Read(client, $"/api/customers/{input.CustomerId}/overview")).GetProperty("projects");
        Assert.Equal(4, overview.GetProperty("total").GetInt32());
        Assert.Equal(192.06m, overview.GetProperty("amount").GetDecimal());
        var list = await Read(client, $"/api/sales-projects?customerId={input.CustomerId}");
        var item = Assert.Single(list.GetProperty("items").EnumerateArray(), p => p.GetProperty("id").GetGuid() == missing.Id);
        Assert.Equal(JsonValueKind.Null, item.GetProperty("opportunityAmount").ValueKind);
        var detail = await Detail(sales, item.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, detail.GetProperty("opportunityAmount").ValueKind);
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
        static MarketingPlan Plan(Session owner, DateOnly date, decimal performance, long profit) => new() {
            UserId = owner.UserId, Kind = "quarter", Start = date, PerformanceGoal = performance, GrossProfitGoal = profit, Version = 1
        };
        db.MarketingPlans.AddRange(Plan(viewer, start, 0, 15), Plan(peer, start, 30.25m, 6), Plan(member, start, 5.50m, 4),
            Plan(admin, start, 100, 20), Plan(peer, next, 100.01m, 2),
            new MarketingPlan { UserId = viewer.UserId, Kind = "quarter", Start = next },
            new MarketingPlan { UserId = viewer.UserId, Kind = "month", Start = start, PerformanceGoal = 999, GrossProfitGoal = 1, Version = 1 });
        db.SalesProjects.AddRange(BoardRow(input with { IsImportant = true }, "open"), BoardRow(input, "won", BoardQuote(10.15m)));
        await db.SaveChangesAsync(Token);

        var mine = await Forecast(client, "&mine=true");
        Check(mine.GetProperty("current"), 0, 15, -201.5m);
        Check(mine.GetProperty("next"), null, null, null);
        var selected = $"&ownerId={viewer.UserId}&ownerId={peer.UserId}&ownerId={peer.UserId}&ownerId={member.UserId}";
        var team = await Forecast(client, selected + "&starred=false");
        Check(team.GetProperty("current"), 35.75m, 25, 156);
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
            AssertJson(hidden.GetProperty("current").GetProperty("predicted"), new { amount = 110.15m, count = 2 });
        }
        Check((await Forecast(adminClient, mixed)).GetProperty("current"), 135.75m, 45, 1156);
        Assert.Equal(before + 135.75m, (await Forecast(adminClient, "")).GetProperty("current").GetProperty("performanceGoal").GetDecimal());
        employee.IsDisabled = true;
        await db.SaveChangesAsync(Token);
        Check((await Forecast(client, selected)).GetProperty("current"), null, null, null);
    }
}
