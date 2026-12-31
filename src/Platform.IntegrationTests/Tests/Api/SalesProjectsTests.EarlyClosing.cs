using System.Net;
using System.Text.Json;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests
{
    [Theory]
    [InlineData("initialContact", 1, "lost")]
    [InlineData("other", 2, "invalid")]
    [InlineData("initialContact", 3, "lost")]
    [InlineData("other", 4, "invalid")]
    [InlineData("initialContact", 5, "lost")]
    [InlineData("renewal", 1, "invalid")]
    [InlineData("under100k", 4, "lost")]
    public async Task EarlyClosingSkipsIncompleteWorkButCannotWin(string type, int stage, string result)
    {
        var admin = await Login(); using var client = admin.Client;
        var row = ProjectRow((await Input(admin)) with { ProjectType = type }, stage);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var start = new SalesEarlyClosingInput(row.Version);
        await BadRequest(client, path + "/advance", new SalesVersionInput(row.Version));
        var closing = await Send(client, path + "/early-closing", start);
        AssertClosing(closing, false);
        Assert.Equal(row.Version + 1, Version(closing));
        var content = closing.GetProperty("content");
        Assert.Equal(stage, content.GetProperty("earlyClosingFrom").GetInt32());
        Assert.Empty(content.GetProperty("stages").EnumerateObject());
        Assert.Empty(Quotes(closing).EnumerateArray());
        var entry = Assert.Single(content.GetProperty("events").EnumerateArray());
        Assert.Equal("advance", entry.GetProperty("type").GetString());
        Assert.Contains("提前完结", entry.GetProperty("description").GetString());
        await ExpectStatus(client, HttpMethod.Post, path + "/early-closing", start, HttpStatusCode.Conflict);
        var current = Version(closing);
        await BadRequest(client, path + "/early-closing", new SalesEarlyClosingInput(current));
        await BadRequest(client, path + "/complete", new SalesCompletionInput(current));
        await BadRequest(client, path + "/stage", ClosingInput(current), true);
        if (stage < 5) await BadRequest(client, path + "/rollback", new SalesRollbackInput(current, 5));

        var draft = ClosingInput(current, result);
        var saved = await Send(client, path + "/stage", draft, true);
        AssertClosing(saved, true);
        var reloaded = await Detail(admin, row.Id);
        Assert.Equal(stage, reloaded.GetProperty("content").GetProperty("earlyClosingFrom").GetInt32());
        await BadRequest(client, path + "/stage", ClosingInput(Version(reloaded)), true);
        var closed = await Send(client, path + "/complete", new SalesCompletionInput(Version(reloaded)));
        Assert.Equal(7, closed.GetProperty("stage").GetInt32());
        Assert.Equal(result, closed.GetProperty("result").GetString());
        AssertClosingData(closed, draft);
        await ExpectStatus(client, HttpMethod.Post, path + "/early-closing", new SalesEarlyClosingInput(Version(closed)), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task EarlyClosingCannotReuseAnOldWinOrRollbackPastTheOrigin()
    {
        var admin = await Login(); using var client = admin.Client;
        var row = ProjectRow(await Input(admin), 5);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var bidding = await Send(client, path + "/stage", FilledStage(row.Version, 5), true);
        var closing = await AdvanceToClosing(client, path, bidding);
        var win = await WinningInput(closing);
        var saved = await Send(client, path + "/stage", win, true);
        AssertClosing(saved, true);
        var rolled = await Send(client, path + "/rollback", new SalesRollbackInput(Version(saved), 2));
        var early = await Send(client, path + "/early-closing", new SalesEarlyClosingInput(Version(rolled)));
        AssertClosing(early, false);
        Assert.False(early.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/complete", new SalesCompletionInput(Version(early)));
        await BadRequest(client, path + "/stage", win with { Version = Version(early) }, true);
        using var options = await client.GetAsync(path + "/sales-order-options", Token);
        Assert.Equal(HttpStatusCode.BadRequest, options.StatusCode);
        await AssertNoOrderLinks(row.Id);
        foreach (var skipped in new[] { 3, 4, 5 })
            await BadRequest(client, path + "/rollback", new SalesRollbackInput(Version(early), skipped));
        rolled = await Send(client, path + "/rollback", new SalesRollbackInput(Version(early), 2));
        Assert.False(rolled.GetProperty("content").TryGetProperty("earlyClosingFrom", out _));
        AssertClosingData(rolled, win);
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(rolled)));
    }

    [Fact]
    public async Task EarlyClosingRequiresManagerAndExplicitWithdrawalOfThePendingQuote()
    {
        var admin = await Login(); using var client = admin.Client;
        var first = await Login(); using var c1 = first.Client;
        var second = await Login(); using var c2 = second.Client;
        var viewer = await Login(Role.User); using var other = viewer.Client;
        await GrantProjectAccess(admin, viewer);
        var (id, draft) = await ReadyDraft(admin, admin);
        var approvalVersion = await Configure(admin, first, second);
        var quote = QuotePath(draft);
        var submitted = await Send(client, quote + "/submit", new SalesQuoteSubmitInput(Version(draft), approvalVersion));
        var pending = await Send(c1, quote + "/decision", new SalesDecisionInput(Version(submitted), 0, true, "初审通过"));
        var path = $"/api/sales-projects/{id}/early-closing";
        var request = new SalesEarlyClosingInput(Version(pending), Quotes(pending)[0].GetProperty("id").GetGuid());
        await ExpectStatus(other, HttpMethod.Post, path, request, HttpStatusCode.Forbidden);
        await BadRequest(client, path, new { request.Version, result = "won", request.WithdrawQuoteId });
        await BadRequest(client, path, request with { WithdrawQuoteId = null });
        await BadRequest(client, path, request with { WithdrawQuoteId = Guid.NewGuid() });
        var closing = await Send(client, path, request);
        AssertClosing(closing, false);
        AssertWithdrawn(Quotes(pending)[0], Quotes(closing)[0], admin);
        Assert.Equal(new[] { "withdraw", "advance" }, closing.GetProperty("content").GetProperty("events").EnumerateArray()
            .TakeLast(2).Select(e => e.GetProperty("type").GetString()));
        await BadRequest(c2, quote + "/decision", new SalesDecisionInput(Version(closing), 1, true, "终审通过"));
    }

    [Fact]
    public async Task EarlyClosingLeavesApprovedQuoteIntactAndNormalProgressRestoresWinning()
    {
        var admin = await Login(); using var client = admin.Client;
        var first = await Login(); using var c1 = first.Client;
        var second = await Login(); using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(admin, admin);
        var path = $"/api/sales-projects/{id}";
        var bidding = await ApproveAndAdvance(client, c1, c2, draft, await Configure(admin, first, second));
        var purchase = await Send(client, path + "/rollback", new SalesRollbackInput(Version(bidding), 4));
        var quoteId = Quotes(purchase)[0].GetProperty("id").GetGuid();
        await BadRequest(client, path + "/early-closing", new SalesEarlyClosingInput(Version(purchase), quoteId));
        var early = await Send(client, path + "/early-closing", new SalesEarlyClosingInput(Version(purchase)));
        Assert.True(JsonElement.DeepEquals(Quotes(bidding), Quotes(early)));
        var win = await WinningInput(early);
        await BadRequest(client, path + "/stage", win, true);
        var rolled = await Send(client, path + "/rollback", new SalesRollbackInput(Version(early), 4));
        bidding = await Send(client, path + "/advance", new SalesVersionInput(Version(rolled)));
        bidding = await Send(client, path + "/stage", FilledStage(Version(bidding), 5), true);
        var normal = await AdvanceToClosing(client, path, bidding);
        AssertClosing(await Send(client, path + "/stage", win with { Version = Version(normal) }, true), true);
    }
}
