using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests : IAsyncDisposable
{
    private readonly List<Guid> _orderRuns = [];

    // Order sync tests share this collection and start with an empty order ledger. Even after a
    // failed assertion, only remove the orders created by this test and their dependent links.
    public async ValueTask DisposeAsync()
    {
        if (_orderRuns.Count == 0) return;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var orders = db.Set<SalesOrder>().Where(o => _orderRuns.Contains(o.RunId));
        await db.Set<SalesProjectOrder>().Where(link => orders.Any(o => o.Id == link.OrderId)).ExecuteDeleteAsync(CancellationToken.None);
        await orders.ExecuteDeleteAsync(CancellationToken.None);
        await db.Set<SyncRun>().Where(run => _orderRuns.Contains(run.Id)).ExecuteDeleteAsync(CancellationToken.None);
    }

    private async Task<SalesOrder[]> AddOrders(Guid customerId, int count, Action<SalesOrder[]>? customize = null)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = await db.Customers.Where(c => c.Id == customerId).Select(c => c.FullName).SingleAsync(Token);
        var run = new SyncRun { Rules = SyncRun.SalesOrders, Status = "succeeded", FinishedAt = DateTimeOffset.UtcNow };
        _orderRuns.Add(run.Id);
        var orders = Enumerable.Range(1, count).Select(index => new SalesOrder {
            RunId = run.Id, SyncedAt = run.StartedAt, Tenant = run.Id.ToString("N"), SourceId = $"source-{index}",
            OwnerId = "FSUID_project", OwnerName = "订单负责人", Active = true, CustomerName = customer,
            Number = $"SO-{index}", Name = $"销售订单{index}", ProjectName = "与本项目不同的名称", OrderDate = Expected,
            Amount = 123.456789012345678901m, Currency = "CNY", Status = "已审核", Remark = "不应随项目返回"
        }).ToArray();
        customize?.Invoke(orders);
        db.Add(run);
        db.AddRange(orders);
        await db.SaveChangesAsync(Token);
        return orders;
    }

    private async Task<SalesStageInput> WinningInput(JsonElement project, int count = 1)
    {
        var orders = await AddOrders(project.GetProperty("customerId").GetGuid(), count);
        return ClosingInput(Version(project)) with { SalesOrderIds = [.. orders.Select(o => o.Id)] };
    }

    private async Task AssertNoOrderLinks(Guid projectId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.Set<SalesProjectOrder>().AnyAsync(link => link.ProjectId == projectId, Token));
    }

    [Fact]
    public async Task WinningOrdersRequireBothPermissionsOnReadSaveAndConfirmation()
    {
        var admin = await Login(); var owner = await Login(Role.User); var viewer = await Login(Role.User);
        using var manager = admin.Client; using var client = owner.Client; using var other = viewer.Client;
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var row = ProjectRow(input, 6);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var win = await WinningInput(await Detail(admin, row.Id));
        var orderId = Assert.Single(win.SalesOrderIds!);
        static async Task Forbidden(HttpClient requester, string url)
        {
            using var response = await requester.GetAsync(url, Token);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
        void AssertHidden(JsonElement detail)
        {
            Assert.Equal(JsonValueKind.Null, detail.GetProperty("salesOrders").ValueKind);
            Assert.DoesNotContain("salesOrderIds", detail.GetRawText());
            Assert.DoesNotContain(orderId.ToString(), detail.GetRawText());
        }

        await GrantAccess(admin, PermissionCatalog.SalesOrdersAccess, viewer);
        await Forbidden(other, path);
        await Forbidden(other, path + "/sales-order-options");
        await GrantProjectAccess(admin, owner, viewer);
        await Forbidden(client, path + "/sales-order-options");
        await Forbidden(other, path + "/sales-order-options");
        await ExpectStatus(other, HttpMethod.Put, path + "/stage", win, HttpStatusCode.Forbidden);
        await ExpectStatus(client, HttpMethod.Put, path + "/stage", win, HttpStatusCode.Forbidden);
        var grant = await GrantAccess(admin, PermissionCatalog.SalesOrdersAccess, owner);
        Assert.Equal(orderId, Assert.Single(OptionIds(await Read(client, path + "/sales-order-options"))));
        var draft = await Send(client, path + "/stage", win, true);
        AssertClosing(draft, true);
        AssertClosingData(await Detail(viewer, row.Id), win);
        await AssertNoOrderLinks(row.Id);
        using var revoke = await manager.DeleteAsync($"/api/admin/roles/users/{owner.UserId}/{grant}", Token);
        revoke.EnsureSuccessStatusCode();
        var hidden = await Detail(owner, row.Id);
        AssertHidden(hidden);
        AssertClosing(hidden, false);
        var confirm = new SalesCompletionInput(Version(draft));
        await ExpectStatus(client, HttpMethod.Post, path + "/complete", confirm, HttpStatusCode.Forbidden);
        await ExpectStatus(other, HttpMethod.Post, path + "/complete", confirm, HttpStatusCode.Forbidden);
        var edited = await Send(client, path + "/basic", new SalesProjectEdit(Version(draft), input with { Name = "更名" }), true);
        AssertHidden(edited);
        AssertClosingData(await Detail(admin, row.Id), win);
        var closed = await Send(manager, path + "/complete", new SalesCompletionInput(Version(edited)));
        AssertClosingData(closed, win);
        AssertHidden(await Detail(owner, row.Id));
        Assert.Equal(orderId, Assert.Single(OptionIds((await Detail(viewer, row.Id)).GetProperty("salesOrders"))));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var link = await db.Set<SalesProjectOrder>().SingleAsync(l => l.ProjectId == row.Id, Token);
        Assert.Equal(orderId, link.OrderId);
        Assert.Equal(admin.UserId, link.LinkedBy);
        Assert.NotEqual(default, link.LinkedAt);
        Assert.Null((await db.SalesProjects.SingleAsync(p => p.Id == row.Id, Token)).Read().Stages[6].SalesOrderIds);
        await db.Set<SalesOrder>().Where(o => o.Id == orderId).ExecuteUpdateAsync(s => s.SetProperty(o => o.CustomerName, "其他客户"), Token);
        Assert.Empty((await Detail(admin, row.Id)).GetProperty("salesOrders").EnumerateArray());
        Assert.True(await db.Set<SalesProjectOrder>().AnyAsync(l => l.OrderId == orderId && l.ProjectId == row.Id, Token));
    }

    [Fact]
    public async Task WinningDraftOnlyAcceptsDistinctActiveOrdersForTheExactCustomerAndReturnsMinimalOptions()
    {
        var admin = await Login(); using var client = admin.Client;
        var input = await Input(admin);
        var row = ProjectRow(input, 5);
        var historical = ProjectRow(input, 7, "won");
        var missing = ProjectRow(input, 6);
        missing.Write(new ProjectContent { Stages = { [6] = new() { Fields = ClosingInput(1).Fields } } });
        await SaveBoardRows(row, historical, missing);
        Assert.Empty((await Detail(admin, historical.Id)).GetProperty("salesOrders").EnumerateArray());
        using var closedOptions = await client.GetAsync($"/api/sales-projects/{historical.Id}/sales-order-options", Token);
        Assert.Equal(HttpStatusCode.Conflict, closedOptions.StatusCode);
        AssertClosing(await Detail(admin, missing.Id), false);
        await BadRequest(client, $"/api/sales-projects/{missing.Id}/complete", new SalesCompletionInput(missing.Version));
        var path = $"/api/sales-projects/{row.Id}";
        var orders = await AddOrders(input.CustomerId, 35, items => {
            items[1].Number = items[1].Name = items[1].ProjectName = items[1].Currency = items[1].Status = null;
            items[1].Amount = null;
            items[1].OrderDate = null;
            items[32].Active = false;
            items[33].CustomerName += " ";
            items[34].CustomerName = null;
        });
        var first = orders[0];
        var bidding = FilledStage(row.Version, 5);
        await BadRequest(client, path + "/stage", bidding with { SalesOrderIds = [first.Id] }, true);
        using var premature = await client.GetAsync(path + "/sales-order-options", Token);
        Assert.Equal(HttpStatusCode.BadRequest, premature.StatusCode);
        var closing = await AdvanceToClosing(client, path, await Send(client, path + "/stage", bidding, true));
        var options = await Read(client, path + "/sales-order-options");
        Assert.Equal(orders.Take(32).Select(o => o.Id).Order(), OptionIds(options));
        var option = Assert.Single(options.EnumerateArray(), o => o.GetProperty("id").GetGuid() == first.Id);
        AssertJson(option, new { first.Id, first.Number, first.Name, first.ProjectName, first.OrderDate,
            amount = "123.456789012345678901", first.Currency, first.Status });
        var empty = Assert.Single(options.EnumerateArray(), o => o.GetProperty("id").GetGuid() == orders[1].Id);
        Assert.All(empty.EnumerateObject().Where(p => p.Name != "id"), p => Assert.Equal(JsonValueKind.Null, p.Value.ValueKind));

        var win = ClosingInput(Version(closing));
        Guid[]?[] invalidSelections = [null, [], [Guid.Empty], [first.Id, first.Id], [Guid.NewGuid()],
            [first.Id, orders[32].Id], [orders[33].Id], [orders[34].Id]];
        foreach (var ids in invalidSelections)
            await BadRequest(client, path + "/stage", win with { SalesOrderIds = ids }, true);
        foreach (var result in new[] { "lost", "invalid", "" })
            await BadRequest(client, path + "/stage", ClosingInput(win.Version, result) with { SalesOrderIds = [first.Id] }, true);
        await BadRequest(client, path + "/stage", new { win.Version, win.Stage, win.Fields, win.CompletedTasks,
            salesOrderIds = new[] { first.Id }, amount = "123" }, true);
        var saved = await Send(client, path + "/stage", win with { SalesOrderIds = [first.Id, orders[1].Id] }, true);
        AssertClosing(saved, true);
        Assert.True(JsonElement.DeepEquals(option, saved.GetProperty("salesOrders")[0]));
        Assert.True(JsonElement.DeepEquals(empty, saved.GetProperty("salesOrders")[1]));
        await BadRequest(client, path + "/complete", new { version = Version(saved), salesOrderIds = new[] { first.Id } });
        await AssertNoOrderLinks(row.Id);
    }

    [Fact]
    public async Task WinningConfirmationRechecksCustomerAndOrderChangesAndKeepsOnlyStaleIdsForRemoval()
    {
        var admin = await Login(); using var client = admin.Client;
        var row = ProjectRow(await Input(admin), 6);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var orders = await AddOrders(row.CustomerId, 2);
        var win = ClosingInput(row.Version) with { SalesOrderIds = [orders[0].Id, orders[1].Id] };
        var saved = await Send(client, path + "/stage", win, true);
        var confirm = new SalesCompletionInput(Version(saved));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = db.Customers.Where(c => c.Id == row.CustomerId);
        await using (var tx = await db.Database.BeginTransactionAsync(Token)) {
            await customer.ExecuteUpdateAsync(s => s.SetProperty(c => c.FullName, c => c.FullName + "更名"), Token);
            var pending = client.PostAsJsonAsync(path + "/complete", confirm, Token);
            await WaitForBlockedRequest(db, pending);
            await tx.CommitAsync(Token);
            using var rejected = await pending;
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        var stale = await Detail(admin, row.Id);
        AssertClosing(stale, false);
        AssertClosingData(stale, win);
        Assert.Empty(stale.GetProperty("salesOrders").EnumerateArray());
        Assert.Empty((await Read(client, path + "/sales-order-options")).EnumerateArray());
        await customer.ExecuteUpdateAsync(s => s.SetProperty(c => c.FullName, orders[0].CustomerName!), Token);
        var changed = db.Set<SalesOrder>().Where(o => o.Id == orders[0].Id);
        await changed.ExecuteUpdateAsync(s => s.SetProperty(o => o.CustomerName, "其他客户"), Token);
        await BadRequest(client, path + "/complete", confirm);
        stale = await Detail(admin, row.Id);
        AssertClosing(stale, false);
        AssertClosingData(stale, win);
        Assert.Equal(orders[1].Id, Assert.Single(OptionIds(stale.GetProperty("salesOrders"))));
        await changed.ExecuteUpdateAsync(s => s.SetProperty(o => o.CustomerName, orders[0].CustomerName).SetProperty(o => o.Active, false), Token);
        await BadRequest(client, path + "/complete", confirm);
        await AssertNoOrderLinks(row.Id);
        var moved = await Send(client, path + "/basic", new SalesProjectEdit(confirm.Version, await Input(admin)), true);
        AssertClosing(moved, false);
        Assert.Empty(moved.GetProperty("salesOrders").EnumerateArray());
        await BadRequest(client, path + "/complete", new SalesCompletionInput(Version(moved)));
        var invalid = ClosingInput(Version(moved), "invalid");
        var replaced = await Send(client, path + "/stage", invalid, true);
        AssertClosingData(replaced, invalid);
        var closed = await Send(client, path + "/complete", new SalesCompletionInput(Version(replaced)));
        Assert.Equal("invalid", closed.GetProperty("result").GetString());
        await AssertNoOrderLinks(row.Id);
    }

    [Fact]
    public async Task ConcurrentWinningProjectsCannotClaimTheSameOrdersOrCommitPartialLinks()
    {
        var admin = await Login(); var owner = await Login(Role.User);
        using var manager = admin.Client; using var client = owner.Client;
        await GrantProjectAccess(admin, owner);
        await GrantAccess(admin, PermissionCatalog.SalesOrdersAccess, owner);
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var left = ProjectRow(input, 6);
        var right = ProjectRow(input with { ProjectType = "renewal" }, 6);
        await SaveBoardRows(left, right);
        var orders = await AddOrders(input.CustomerId, 4);
        var a = ClosingInput(left.Version) with { SalesOrderIds = [orders[0].Id, orders[1].Id, orders[2].Id] };
        var b = ClosingInput(right.Version) with { SalesOrderIds = [orders[2].Id, orders[1].Id, orders[3].Id] };
        var leftPath = $"/api/sales-projects/{left.Id}";
        var rightPath = $"/api/sales-projects/{right.Id}";
        var first = await Send(client, leftPath + "/stage", a, true);
        var second = await Send(client, rightPath + "/stage", b, true);
        Assert.Equal(orders.Select(o => o.Id).Order(), OptionIds(await Read(client, leftPath + "/sales-order-options")));
        var results = await Task.WhenAll(
            client.PostAsJsonAsync(leftPath + "/complete", new SalesCompletionInput(Version(first)), Token),
            client.PostAsJsonAsync(rightPath + "/complete", new SalesCompletionInput(Version(second)), Token));
        using var success = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        using var failure = Assert.Single(results, r => r.StatusCode == HttpStatusCode.BadRequest);
        var won = await success.Content.ReadFromJsonAsync<JsonElement>(Token);
        var leftWon = won.GetProperty("id").GetGuid() == left.Id;
        var (winner, loser, stale, path) = leftWon ? (a, right, b, rightPath) : (b, left, a, leftPath);
        Assert.Equal(winner.SalesOrderIds!.Order(), OptionIds(won.GetProperty("salesOrders")));
        AssertClosingData(won, winner);
        await AssertNoOrderLinks(loser.Id);
        var unchanged = await Detail(admin, loser.Id);
        AssertClosing(unchanged, false);
        AssertClosingData(unchanged, stale);
        Assert.Equal(stale.Version + 1, Version(unchanged));
        var available = Assert.Single(stale.SalesOrderIds!.Except(winner.SalesOrderIds!));
        Assert.Equal(available, Assert.Single(OptionIds(unchanged.GetProperty("salesOrders"))));
        Assert.Equal(available, Assert.Single(OptionIds(await Read(client, path + "/sales-order-options"))));
        await BadRequest(client, path + "/stage", stale with { Version = Version(unchanged) }, true);
        var corrected = await Send(client, path + "/stage", stale with { Version = Version(unchanged), SalesOrderIds = [available] }, true);
        var closed = await Send(client, path + "/complete", new SalesCompletionInput(Version(corrected)));
        Assert.Equal(available, Assert.Single(OptionIds(closed.GetProperty("salesOrders"))));
    }
}
