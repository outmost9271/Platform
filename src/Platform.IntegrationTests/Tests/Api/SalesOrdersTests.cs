using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class SalesOrdersTests(WebApplicationTestFactory factory)
{
    private const string Url = "/api/sales-orders";
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static readonly DateTimeOffset Start = new(2026, 4, 1, 1, 0, 0, TimeSpan.Zero);

    private static SyncRun Run(int minutes, string status = "succeeded", string mode = "apply", string rules = SyncRun.SalesOrders) =>
        new() { Rules = rules, Mode = mode, Status = status, StartedAt = Start, FinishedAt = Start.AddMinutes(minutes) };

    private static SalesOrder Order(SyncRun run, string sourceId) => new()
    {
        Tenant = run.Id.ToString("N"), SourceId = sourceId, OwnerId = "FSUID_9007199254740993", OwnerName = "陈经理",
        Active = true, RunId = run.Id, SyncedAt = Start
    };

    [Fact]
    public async Task SnapshotPreviewReconcileAndRemovalAreScopedAndTransactional()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var source = new SalesOrderSnapshot("test", new() { ["FSUID_test"] = "测试负责人" },
            [JsonSerializer.SerializeToElement(new { _id = "so1", name = "示例订单", owner = "FSUID_test", amount = 0.01m })],
            new() { ["amount"] = "amount" }, []);
        async Task<string> Execute(string mode)
        {
            var run = Run(1, mode: mode);
            db.Add(run);
            var entries = await new SalesOrderPlan(db, history, source, run).BuildAsync(Token);
            db.AddRange(entries);
            await db.SaveChangesAsync(Token);
            db.ChangeTracker.Clear();
            return Assert.Single(entries).Action;
        }
        Assert.Equal("created", await Execute("preview"));
        Assert.False(await db.Set<SalesOrder>().AnyAsync(Token));
        Assert.Equal("created", await Execute("apply"));
        var id = (await db.Set<SalesOrder>().SingleAsync(Token)).Id;
        Assert.Equal("unchanged", await Execute("apply"));
        source.Rows.Clear();
        Assert.Equal("missing", await Execute("preview"));
        Assert.True((await db.Set<SalesOrder>().SingleAsync(Token)).Active);
        Assert.Equal("missing", await Execute("apply"));
        Assert.False((await db.Set<SalesOrder>().SingleAsync(Token)).Active);
        source.Rows.Add(JsonSerializer.SerializeToElement(new { _id = "so1", owner = "FSUID_test", amount = 3.14m }));
        Assert.Equal("updated", await Execute("apply"));
        var current = await db.Set<SalesOrder>().SingleAsync(Token);
        Assert.True(current.Active);
        Assert.Equal(id, current.Id);
        Assert.Equal(3.14m, current.Amount);
        await transaction.RollbackAsync(Token);
    }

    [Fact]
    public async Task SalesOrderAccessIsReadOnlyIndependentOfProjectsAndRevokedImmediately()
    {
        using var anonymous = factory.CreateClient();
        var (adminClient, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var admin = adminClient;
        var (employee, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = employee;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var run = Run(1);
        var order = Order(run, "101");
        db.AddRange(run, order);
        await db.SaveChangesAsync(Token);
        var detail = $"{Url}/{order.Id}";
        async Task ExpectReads(HttpClient caller, HttpStatusCode status)
        {
            using var list = await caller.GetAsync(Url, Token);
            using var item = await caller.GetAsync(detail, Token);
            Assert.Equal(status, list.StatusCode);
            Assert.Equal(status, item.StatusCode);
            if (status != HttpStatusCode.OK) return;
            var page = await list.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Equal(run.FinishedAt, page.GetProperty("lastSyncedAt").GetDateTimeOffset());
            var result = await item.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Equal(order.Id, result.GetProperty("id").GetGuid());
            Assert.Equal(JsonValueKind.Null, result.GetProperty("remark").ValueKind);
        }

        try
        {
            await ExpectReads(anonymous, HttpStatusCode.Unauthorized);
            await ExpectReads(client, HttpStatusCode.Forbidden);
            await ExpectReads(admin, HttpStatusCode.OK);
            const string roles = "/api/admin/roles";
            var grant = new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.SalesOrdersAccess } };
            using var created = await admin.PostAsJsonAsync(roles, grant, Token);
            created.EnsureSuccessStatusCode();
            var role = (await created.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!;
            using var assigned = await admin.PutAsync($"{roles}/users/{user.Id}/{role.Id}", null, Token);
            assigned.EnsureSuccessStatusCode();
            var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", IntegrationTestClient.JsonOptions, Token);
            Assert.Equal(["salesOrders.access"], profile!.Permissions);
            await ExpectReads(client, HttpStatusCode.OK);
            using var projects = await client.GetAsync("/api/sales-projects", Token);
            Assert.Equal(HttpStatusCode.Forbidden, projects.StatusCode);
            foreach (var method in new[] { HttpMethod.Post, HttpMethod.Put, HttpMethod.Patch, HttpMethod.Delete })
            {
                using var request = new HttpRequestMessage(method, method == HttpMethod.Post ? Url : detail);
                using var response = await admin.SendAsync(request, Token);
                Assert.True(response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed);
            }

            using var changed = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
                grant with { permissions = new[] { PermissionCatalog.ProjectsAccess } }, Token);
            changed.EnsureSuccessStatusCode();
            await ExpectReads(client, HttpStatusCode.Forbidden);
        }
        finally
        {
            db.RemoveRange(order, run);
            await db.SaveChangesAsync(Token);
        }
    }

    [Fact]
    public async Task ReadsExposeOnlyActiveOrderFieldsWithGlobalOptionsAndTheLatestAppliedRun()
    {
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var client = admin;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Task<JsonElement> Read(string suffix) => client.GetFromJsonAsync<JsonElement>(Url + suffix, Token);
        var run = Run(1);
        var warning = Run(2, "warning");
        SyncRun[] runs = [run, warning, Run(3, "failed"), Run(4, mode: "preview"), Run(5, rules: SyncRun.Projects)];
        var order = Order(run, "source-101");
        order.Number = "SO%_101";
        order.Name = "设备采购";
        order.CustomerName = "东区客户";
        order.Amount = 123456789.123456789m;
        order.Currency = "CNY";
        order.OrderDate = new DateOnly(2026, 3, 31);
        order.Status = "signed";
        order.ProjectName = "园区改造";
        order.Remark = "仅详情可见";
        order.SourceModifiedAt = Start.AddDays(-1);
        var other = Order(run, "source-102");
        other.OwnerId = "FSUID_202";
        other.OwnerName = "李经理";
        other.Status = "pending";
        var hidden = Order(run, "source-103");
        hidden.OwnerId = "FSUID_303";
        hidden.Status = "hidden";
        hidden.Active = false;
        db.AddRange(runs);
        db.AddRange(order, other, hidden);
        await db.SaveChangesAsync(Token);
        try
        {
            var page = await Read($"?ownerId={order.OwnerId}&status=signed");
            Assert.Equal(["items", "lastSyncedAt", "owners", "page", "pageSize", "statuses", "total"],
                page.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
            Assert.Equal(1, page.GetProperty("page").GetInt32());
            Assert.Equal(30, page.GetProperty("pageSize").GetInt32());
            Assert.Equal(1, page.GetProperty("total").GetInt32());
            Assert.Equal(warning.FinishedAt, page.GetProperty("lastSyncedAt").GetDateTimeOffset());
            Assert.Equal(["pending", "signed"], page.GetProperty("statuses").EnumerateArray().Select(s => s.GetString()).Order());
            var owners = page.GetProperty("owners").EnumerateArray().ToDictionary(o => o.GetProperty("id").GetString()!);
            Assert.Equal([other.OwnerId, order.OwnerId], owners.Keys.Order(StringComparer.Ordinal));
            Assert.Equal(["id", "name"], owners[other.OwnerId].EnumerateObject().Select(p => p.Name).Order());
            Assert.Equal(other.OwnerName, owners[other.OwnerId].GetProperty("name").GetString());
            var item = Assert.Single(page.GetProperty("items").EnumerateArray());
            var detail = await Read($"/{order.Id}");
            string[] fields = ["id", "sourceId", "number", "name", "ownerId", "ownerName", "customerName", "amount", "currency",
                "orderDate", "status", "projectName", "sourceModifiedAt", "syncedAt"];
            Assert.Equal(fields.Order(), item.EnumerateObject().Select(p => p.Name).Order());
            Assert.Equal(fields.Append("remark").Order(), detail.EnumerateObject().Select(p => p.Name).Order());
            foreach (var field in fields) Assert.True(JsonElement.DeepEquals(item.GetProperty(field), detail.GetProperty(field)), field);
            Assert.Equal(order.Remark, detail.GetProperty("remark").GetString());
            Assert.Equal(order.Amount, item.GetProperty("amount").GetDecimal());
            Assert.Equal("2026-03-31", item.GetProperty("orderDate").GetString());
            Assert.Equal(order.SourceModifiedAt, item.GetProperty("sourceModifiedAt").GetDateTimeOffset());
            Assert.Equal(order.SyncedAt, item.GetProperty("syncedAt").GetDateTimeOffset());
            foreach (var term in new[] { "so%_", "采购", "东区", "陈经理", "改造", "source-101" })
            {
                var result = await Read($"?search={Uri.EscapeDataString(term)}");
                Assert.Equal(order.Id, Assert.Single(result.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
            }
            var beyond = await Read("?search=source-&page=2");
            Assert.Equal(2, beyond.GetProperty("page").GetInt32());
            Assert.Equal(2, beyond.GetProperty("total").GetInt32());
            Assert.Empty(beyond.GetProperty("items").EnumerateArray());
            Assert.Empty((await Read("?search=%25&ownerId=FSUID_202")).GetProperty("items").EnumerateArray());
            Assert.Empty((await Read($"?ownerId={order.OwnerId}&status=pending")).GetProperty("items").EnumerateArray());
            using var missing = await client.GetAsync($"{Url}/{hidden.Id}", Token);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
        finally
        {
            db.RemoveRange(order, other, hidden);
            db.RemoveRange(runs);
            await db.SaveChangesAsync(Token);
        }
    }
}
