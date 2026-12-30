using System.Net;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests
{
    [Fact]
    public async Task HistoricalReviewRequiresAssignedAdminAndCommitsOnlyVerifiedAmountsAndDatesTogether()
    {
        const string queue = "/api/sales-projects/historical-review";
        const string confirm = queue + "/confirm";
        var admin = await Login(); using var client = admin.Client;
        var peer = await Login(); using var other = peer.Client;
        var member = await Login(Role.User); using var ordinary = member.Client;
        await GrantProjectAccess(admin, member);
        var input = await Input(admin);
        var won = ProjectRow(input, 7, "won");
        var lost = ProjectRow(input, 7, "lost");
        var bid = ProjectRow(input, 5);
        ProjectQuote Pending() => new() {
            Kind = "simple", HistoricalReview = true, Status = "pending", Code = "BJ0001", Total = 50000, CostTotal = 40000,
            SubmittedBy = Guid.Empty, SubmittedByName = "手动处理｜AI 助手", SubmittedAt = DateTimeOffset.UtcNow,
            ProjectName = input.Name, ApprovalRouteId = Guid.NewGuid(), ApprovalRouteName = "核价",
            Steps = [new() { UserId = admin.UserId, Label = "复核", Status = "pending" }]
        };
        var quote = Pending();
        var bidQuote = Pending();
        won.CompletedDate = lost.CompletedDate = null;
        won.Write(new() { ClosingReview = new(BeijingToday), Quotes = [quote] });
        lost.Write(new() { ClosingReview = new(null) });
        bid.Write(new() { Quotes = [bidQuote] });
        await SaveBoardRows(won, lost, bid);
        var history = await Read(client, queue);
        Assert.Contains(history.GetProperty("items").EnumerateArray(), r => r.GetProperty("projectId").GetGuid() == won.Id);
        using var denied = await ordinary.GetAsync(queue, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        var row = new { projectId = won.Id, version = won.Version, quoteId = quote.Id, total = 123.45m, costTotal = 80.01m, completedDate = BeijingToday };
        var date = new { projectId = lost.Id, version = lost.Version, completedDate = BeijingToday };
        var checkBid = new { projectId = bid.Id, version = bid.Version, quoteId = bidQuote.Id, total = 900, costTotal = 800 };
        var batch = new { items = new object[] { row, date, checkBid } };
        await ExpectStatus(ordinary, HttpMethod.Post, confirm, batch, HttpStatusCode.Forbidden);
        await ExpectStatus(other, HttpMethod.Post, confirm, batch, HttpStatusCode.Conflict);
        await BadRequest(client, confirm, new { items = new[] { row, row } });
        await BadRequest(client, confirm, new { items = new[] { row with { total = 0.001m } } });
        await BadRequest(client, confirm, new { items = new object[] { row, date with { completedDate = BeijingToday.AddDays(1) } } });
        await ExpectStatus(client, HttpMethod.Post, confirm, new { items = new object[] { row, date with { version = lost.Version + 1 } } }, HttpStatusCode.Conflict);
        Assert.Equal("pending", Quotes(await Detail(admin, won.Id))[0].GetProperty("status").GetString());
        await BadRequest(client, $"/api/sales-projects/{bid.Id}/early-closing", new SalesEarlyClosingInput(bid.Version));
        var done = await Send(client, confirm, batch);
        Assert.Equal(3, done.GetProperty("confirmed").GetInt32());
        var verified = await Detail(admin, won.Id);
        Assert.Equal(BeijingToday.ToString("yyyy-MM-dd"), verified.GetProperty("completedDate").GetString());
        var approved = Quotes(verified)[0];
        Assert.Equal("approved", approved.GetProperty("status").GetString());
        Assert.Equal(123.45m, approved.GetProperty("total").GetDecimal());
        Assert.Equal(80.01m, approved.GetProperty("costTotal").GetDecimal());
        var step = Assert.Single(approved.GetProperty("steps").EnumerateArray());
        Assert.Equal(admin.UserId, step.GetProperty("userId").GetGuid());
        Assert.Equal("approved", step.GetProperty("status").GetString());
        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        Assert.Equal(123.45m, board.GetProperty("summary").GetProperty("contractAmount").GetDecimal());
        await ExpectStatus(client, HttpMethod.Post, confirm, batch, HttpStatusCode.Conflict);
    }
}
