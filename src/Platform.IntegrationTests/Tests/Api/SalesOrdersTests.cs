using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Storage;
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

    private static Dictionary<string, string?> WebFields(string? cost = null, string? contracts = null)
    {
        var fields = SalesOrderWebFields.Labels.Keys.ToDictionary(key => key, _ => (string?)null, StringComparer.Ordinal);
        fields["purchaseCost"] = cost;
        fields["contracts"] = contracts;
        return fields;
    }

    private static async Task<SyncEntry> Reconcile(AppDbContext db, SyncHistory history, SalesOrderSnapshot source, string mode = "apply")
    {
        var run = Run(1, mode: mode);
        var entry = Assert.Single(await new SalesOrderPlan(db, history, source, run).BuildAsync(Token));
        db.AddRange(run, entry);
        await db.SaveChangesAsync(Token);
        db.ChangeTracker.Clear();
        return entry;
    }

    [Fact]
    public async Task SyncAdminRejectsProjectRequestsAndOnlyShowsSupportedBatchesAndEntries()
    {
        const string sync = "/api/admin/directory-sync";
        using var admin = (await IntegrationTestClient.CreateAdminClientAsync(factory)).Client;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var orders = Run(1);
        var retired = Run(2, rules: "retired");
        var entry = new SyncEntry { RunId = orders.Id, Kind = "salesOrder", SourceId = "so1", Name = "示例订单" };
        var hidden = new SyncEntry { RunId = retired.Id, Kind = "retired", SourceId = "other", Name = "历史记录" };
        db.AddRange(orders, retired, entry, hidden);
        await db.SaveChangesAsync(Token);
        try
        {
            var page = await admin.GetFromJsonAsync<JsonElement>(sync, Token);
            Assert.DoesNotContain(page.EnumerateObject(), p => p.Name.StartsWith("project", StringComparison.Ordinal));
            var batches = page.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("id").GetGuid()).ToArray();
            Assert.Contains(orders.Id, batches);
            Assert.DoesNotContain(retired.Id, batches);
            var visible = await admin.GetFromJsonAsync<JsonElement>($"{sync}/entries?runId={orders.Id}", Token);
            Assert.Equal(entry.SourceId, Assert.Single(visible.GetProperty("items").EnumerateArray()).GetProperty("sourceId").GetString());
            var excluded = await admin.GetFromJsonAsync<JsonElement>($"{sync}/entries?runId={retired.Id}", Token);
            Assert.Equal(0, excluded.GetProperty("total").GetInt32());
            Assert.Empty(excluded.GetProperty("items").EnumerateArray());

            admin.DefaultRequestHeaders.Add("X-CSRF-TOKEN", page.GetProperty("requestToken").GetString());
            foreach (var mode in new[] { "preview", "apply" })
            {
                using var response = await admin.PostAsJsonAsync(sync, new { mode, scope = "projects" }, Token);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            }
        }
        finally
        {
            db.RemoveRange(entry, hidden, orders, retired);
            await db.SaveChangesAsync(Token);
        }
    }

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
        async Task<string> Execute(string mode) => (await Reconcile(db, history, source, mode)).Action;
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
    public async Task IncrementalScanUsesOnlyCommittedScopeAndPreservesUnrequestedOrdersAndWarnings()
    {
        using var services = factory.Services.CreateScope();
        var db = services.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = services.ServiceProvider.GetRequiredService<SyncHistory>();
        var index = new SalesOrderIndex(db, history, services.ServiceProvider.GetRequiredService<IBlobStorage>());
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var scope = new SalesOrderScope("test", "25", "13", "31");
        var first = new OrderListItem(new string('a', 24), "45", 1760000000000L, new string('1', 64), 0);
        var second = first with { Id = new string('b', 24) };
        var third = first with { Id = new string('c', 24) };
        var start = DateTimeOffset.UtcNow.AddHours(-1);
        async Task<List<SyncEntry>> Commit(SalesOrderSelection selection, int minute, string mode = "apply")
        {
            var run = Run(minute, "warning", mode);
            run.OwnerSet = scope.Key;
            run.Tenant = scope.Tenant;
            run.FullOrderScan = selection.Full;
            run.FinishedAt = start.AddMinutes(minute);
            var orders = selection.Requested.Select(id => new
            {
                id, tenantId = scope.TenantId, departmentId = scope.DepartmentId, department = FxReader.SalesDepartment,
                ownerId = selection.Index[id].OwnerId, ownerName = "测试", modified = selection.Index[id].Modified,
                number = "SO-" + id, customer = "测试客户", project = (string?)null, amount = "12.34", remark = (string?)null,
                date = "2026-01-01", status = "正常", currency = (string?)null, contractFiles = Array.Empty<object>(),
                unresolvedProjectId = id == first.Id ? new string('a', 24) : null, fields = WebFields()
            }).ToArray();
            var source = SalesOrderWebSource.Parse(scope, JsonSerializer.SerializeToUtf8Bytes(new
                { scope, total = orders.Length, orders }, JsonSerializerOptions.Web), selection);
            var entries = await new SalesOrderPlan(db, history, source, run).BuildAsync(Token);
            db.Add(run);
            db.AddRange(entries);
            await db.SaveChangesAsync(Token);
            db.ChangeTracker.Clear();
            return entries;
        }

        var initial = await index.SelectAsync(scope, false, [first, second], Token);
        Assert.True(initial.Full);
        await Commit(initial, 1, "preview");
        Assert.True((await index.SelectAsync(scope, false, [first, second], Token)).Full);
        var created = await Commit(initial, 2);
        var before = await db.Set<SalesOrder>().AsNoTracking().SingleAsync(o => o.SourceId == first.Id, Token);
        Assert.True((await index.SelectAsync(scope, true, [first, second], Token)).Full);
        Assert.True((await index.SelectAsync(scope with { EmployeeId = "14" }, false, [first, second], Token)).Full);
        var unchanged = await index.SelectAsync(scope, false, [first, second], Token);
        Assert.False(unchanged.Full);
        Assert.Empty(unchanged.Requested);
        var stable = await Commit(unchanged, 3);
        Assert.All(stable, entry => Assert.Equal("unchanged", entry.Action));
        Assert.Equal(created.Single(x => x.Issue).Reason, stable.Single(x => x.Issue).Reason);
        Assert.Equal(before.RunId, (await db.Set<SalesOrder>().AsNoTracking().SingleAsync(o => o.Id == before.Id, Token)).RunId);

        // A similar-looking ID, changed list value at the same timestamp, or a locally missing
        // file must cause a fresh detail request. Only absence from the full index means missing.
        var changed = second with { Digest = new string('2', 64) };
        var mixed = await index.SelectAsync(scope, false, [first, changed, third], Token);
        Assert.Equal(new[] { second.Id, third.Id }, mixed.Requested);
        await Commit(mixed, 4, "preview");
        Assert.Equal(mixed.Requested, (await index.SelectAsync(scope, false, [first, changed, third], Token)).Requested);
        await Commit(mixed, 5);
        var partial = await index.SelectAsync(scope, false, [first, changed], Token);
        Assert.Empty(partial.Requested);
        var removed = await Commit(partial, 6);
        Assert.Equal(third.Id, removed.Single(x => x.Action == "missing").SourceId);
        Assert.Equal(2, await db.Set<SalesOrder>().CountAsync(x => x.Active, Token));
        Assert.Equal(new[] { third.Id }, (await index.SelectAsync(scope, false, [first, changed, third], Token)).Requested);
        Assert.Equal(new[] { first.Id }, (await index.SelectAsync(scope, false, [first with { Modified = first.Modified + 1 }, changed], Token)).Requested);
        Assert.Equal(new[] { first.Id }, (await index.SelectAsync(scope, false, [first with { OwnerId = "49" }, changed], Token)).Requested);
        Assert.Equal(new[] { first.Id }, (await index.SelectAsync(scope, false, [first with { ContractCount = 1 }, changed], Token)).Requested);
        var local = await db.Set<SalesOrder>().SingleAsync(x => x.SourceId == first.Id, Token);
        local.ContractFiles = history.Protect(new[] { new SalesOrderContract(new string('a', 64), "missing.pdf", 1, new string('b', 64)) });
        await db.SaveChangesAsync(Token);
        Assert.Equal(new[] { first.Id }, (await index.SelectAsync(scope, false, [first with { ContractCount = 1 }, changed], Token)).Requested);
        var baseline = await db.Set<SyncRun>().SingleAsync(x => x.Id == before.RunId, Token);
        baseline.FinishedAt = start.AddDays(-2);
        await db.SaveChangesAsync(Token);
        Assert.True((await index.SelectAsync(scope, false, [first, changed], Token)).Full);
        await transaction.RollbackAsync(Token);
    }

    [Fact]
    public async Task WebSnapshotUsesSourceNamesAndAuditsIndividualChangesWithoutRewritingUnchangedOrders()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        Task<SalesOrder> Current() => db.Set<SalesOrder>().AsNoTracking().SingleAsync(Token);
        const string firstFile = "test-contract.pdf [test-id-1]";
        const string nextFile = "test-contract.pdf [test-id-2]";
        var fields = WebFields("0.01", firstFile);
        var detail = new SalesOrderWebDetail("网页测试客户", "网页测试项目", fields);
        var details = new Dictionary<string, SalesOrderWebDetail> { ["so1"] = detail };
        var source = new SalesOrderSnapshot("test", new() { ["FSUID_test"] = "测试负责人" },
            [JsonSerializer.SerializeToElement(new { _id = "so1", name = "测试订单", owner = "FSUID_test",
                customer = "unmapped", projectName = "列表测试项目" })],
            new() { ["customer"] = "customer", ["projectName"] = "projectName" }, [])
        {
            WebDetails = details
        };
        Assert.Equal("created", (await Reconcile(db, history, source, "preview")).Action);
        Assert.False(await db.Set<SalesOrder>().AnyAsync(Token));
        var created = await Reconcile(db, history, source);
        Assert.Equal("created", created.Action);
        Assert.False(created.Issue);
        var initial = await Current();
        Assert.Equal(detail.CustomerName, initial.CustomerName);
        Assert.Equal(detail.ProjectName, initial.ProjectName);
        Assert.NotNull(initial.WebFields);
        Assert.DoesNotContain(firstFile, initial.WebFields);
        Assert.Equal(fields, history.Read<Dictionary<string, string?>>(initial.WebFields));

        var reversed = fields.Reverse().ToDictionary(p => p.Key, p => p.Value, StringComparer.Ordinal);
        details["so1"] = detail with { Fields = reversed };
        var unchanged = await Reconcile(db, history, source);
        Assert.Equal("unchanged", unchanged.Action);
        Assert.Null(unchanged.Changes);
        Assert.Equal(initial.RunId, (await Current()).RunId);

        reversed["contracts"] = nextFile;
        reversed["purchaseCost"] = null;
        reversed["grossProfit"] = "0.00";
        FieldChange[] expected = [
            new(SalesOrderWebFields.Labels["contracts"], firstFile, nextFile),
            new(SalesOrderWebFields.Labels["grossProfit"], null, "0.00"),
            new(SalesOrderWebFields.Labels["purchaseCost"], "0.01", null)
        ];
        var preview = await Reconcile(db, history, source, "preview");
        Assert.Equal("updated", preview.Action);
        Assert.Equal(expected, history.Read<FieldChange[]>(preview.Changes!));
        Assert.Equal(initial.WebFields, (await Current()).WebFields);
        var applied = await Reconcile(db, history, source);
        Assert.Equal("updated", applied.Action);
        Assert.Equal(expected, history.Read<FieldChange[]>(applied.Changes!));
        var updated = await Current();
        Assert.Equal(initial.Id, updated.Id);
        Assert.Equal(reversed, history.Read<Dictionary<string, string?>>(updated.WebFields!));
        Assert.Equal("unchanged", (await Reconcile(db, history, source)).Action);

        details["so1"] = new(null, null, WebFields());
        var cleared = await Reconcile(db, history, source);
        Assert.False(cleared.Issue);
        Assert.Contains(new FieldChange(SalesOrderWebFields.Labels["contracts"], nextFile, null),
            history.Read<FieldChange[]>(cleared.Changes!));
        var empty = await Current();
        Assert.Null(empty.CustomerName);
        Assert.Null(empty.ProjectName);
        Assert.Equal(WebFields(), history.Read<Dictionary<string, string?>>(empty.WebFields!));
        await transaction.RollbackAsync(Token);
    }

    [Fact]
    public async Task WebBatchRequiresMatchingCompleteDetailsAndDistinguishesLegacyOrdersFromEmptySnapshots()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        Task<string?> Stored() => db.Set<SalesOrder>().Select(o => o.WebFields).SingleAsync(Token);
        var source = new SalesOrderSnapshot("test", new() { ["FSUID_test"] = "测试负责人" },
            [JsonSerializer.SerializeToElement(new { _id = "so1", name = "测试订单", owner = "FSUID_test" })], [], []);
        await Reconcile(db, history, source);
        var detail = new SalesOrderWebDetail(null, null, WebFields());
        var details = new Dictionary<string, SalesOrderWebDetail> { ["other"] = detail };
        var web = source with { WebDetails = details };
        await Assert.ThrowsAsync<SyncGuardException>(() => Reconcile(db, history, web));
        details.Clear();
        await Assert.ThrowsAsync<SyncGuardException>(() => Reconcile(db, history, web, "preview"));
        var invalid = WebFields();
        invalid.Remove("contracts");
        invalid["unexpected"] = "test-only";
        details["so1"] = detail with { Fields = invalid };
        await Assert.ThrowsAsync<SyncGuardException>(() => Reconcile(db, history, web));
        Assert.Null(await Stored());

        details["so1"] = detail;
        Assert.Equal("updated", (await Reconcile(db, history, web, "preview")).Action);
        Assert.Null(await Stored());
        Assert.Equal("updated", (await Reconcile(db, history, web)).Action);
        var stored = await Stored();
        Assert.NotNull(stored);
        Assert.Equal(detail.Fields, history.Read<Dictionary<string, string?>>(stored));
        Assert.Equal("unchanged", (await Reconcile(db, history, web)).Action);
        source.Rows[0] = JsonSerializer.SerializeToElement(new { _id = "so1", name = "测试订单变更", owner = "FSUID_test" });
        Assert.Equal("updated", (await Reconcile(db, history, source)).Action);
        Assert.Equal(stored, await Stored());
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
        var customer = new Customer { FullName = TestDataSeeder.RandomName() };
        var project = new SalesProject {
            CustomerId = customer.Id, Name = "本地成交项目", OwnerId = user.Id, ContactsUnknown = true,
            ProjectStatus = "committed", ProjectType = "other", OpportunityAmount = 100, EstimatedGrossProfit = 10,
            ExpectedSigningDate = new(2026, 4, 1), Stage = 7, Result = "won", CompletedDate = new(2026, 4, 1), CreatedAt = Start
        };
        order.CustomerName = customer.FullName;
        order.ProjectName = "来源项目名称";
        var link = new SalesProjectOrder { ProjectId = project.Id, OrderId = order.Id, LinkedAt = Start };
        var fields = WebFields("0.01", "test-only-contract.pdf");
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        var contract = new SalesOrderContract(new string('a', 64), "test-only-contract-原件.pdf", 16, new string('b', 64));
        order.WebFields = history.Protect(fields);
        order.ContractFiles = history.Protect(new[] { contract });
        db.AddRange(run, order, customer, project, link);
        await db.SaveChangesAsync(Token);
        var detail = $"{Url}/{order.Id}";
        var download = $"{detail}/contracts/{contract.Id}";
        async Task ExpectReads(HttpClient caller, HttpStatusCode status)
        {
            using var list = await caller.GetAsync(Url, Token);
            using var item = await caller.GetAsync(detail, Token);
            Assert.Equal(status, list.StatusCode);
            Assert.Equal(status, item.StatusCode);
            if (status != HttpStatusCode.OK) return;
            var page = await list.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Equal(run.FinishedAt, page.GetProperty("lastSyncedAt").GetDateTimeOffset());
            var summary = Assert.Single(page.GetProperty("items").EnumerateArray());
            Assert.False(summary.TryGetProperty("webFields", out _));
            Assert.False(summary.TryGetProperty("contractFiles", out _));
            Assert.False(summary.TryGetProperty("linkedProjectId", out _));
            Assert.DoesNotContain("test-only-contract", page.GetRawText());
            var search = await caller.GetFromJsonAsync<JsonElement>($"{Url}?search=test-only-contract", Token);
            Assert.Equal(0, search.GetProperty("total").GetInt32());
            var result = await item.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Equal(order.Id, result.GetProperty("id").GetGuid());
            Assert.Equal(JsonValueKind.Null, result.GetProperty("remark").ValueKind);
            Assert.Equal(order.ProjectName, result.GetProperty("projectName").GetString());
            Assert.Equal(caller == admin ? project.Id : (Guid?)null, result.GetProperty("linkedProjectId").Deserialize<Guid?>());
            var web = result.GetProperty("webFields");
            var files = result.GetProperty("contractFiles");
            Assert.DoesNotContain(contract.Sha256, result.GetRawText());
            if (caller == admin)
            {
                Assert.Equal(29, web.EnumerateObject().Count());
                Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(fields), web));
                var expected = new[] { new { id = contract.Id, name = contract.Name, size = contract.Size } };
                Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(expected), files));
            }
            else
            {
                Assert.Equal(JsonValueKind.Null, web.ValueKind);
                Assert.Equal(JsonValueKind.Null, files.ValueKind);
                Assert.DoesNotContain(contract.Id, result.GetRawText());
                Assert.DoesNotContain("test-only-contract", result.GetRawText());
            }
        }

        try
        {
            await ExpectReads(anonymous, HttpStatusCode.Unauthorized);
            using var unauthenticated = await anonymous.GetAsync(download, Token);
            Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);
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
            using var forbidden = await client.GetAsync(download, Token);
            Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
            using var projects = await client.GetAsync("/api/sales-projects", Token);
            Assert.Equal(HttpStatusCode.Forbidden, projects.StatusCode);
            foreach (var method in new[] { HttpMethod.Post, HttpMethod.Put, HttpMethod.Patch, HttpMethod.Delete })
            {
                using var request = new HttpRequestMessage(method, method == HttpMethod.Post ? Url : detail);
                using var response = await admin.SendAsync(request, Token);
                Assert.True(response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed);
            }

            using var both = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
                grant with { permissions = new[] { PermissionCatalog.SalesOrdersAccess, PermissionCatalog.ProjectsAccess } }, Token);
            both.EnsureSuccessStatusCode();
            var linked = await client.GetFromJsonAsync<JsonElement>(detail, Token);
            Assert.Equal(project.Id, linked.GetProperty("linkedProjectId").GetGuid());
            Assert.Equal(JsonValueKind.Null, linked.GetProperty("contractFiles").ValueKind);

            using var changed = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
                grant with { permissions = new[] { PermissionCatalog.ProjectsAccess } }, Token);
            changed.EnsureSuccessStatusCode();
            await ExpectReads(client, HttpStatusCode.Forbidden);
        }
        finally
        {
            db.RemoveRange(link, project, customer, order, run);
            await db.SaveChangesAsync(Token);
        }
    }

    [Fact]
    public async Task ContractDownloadsArePrivateScopedToActiveOrdersAndVerifyTheExactBytes()
    {
        using var admin = (await IntegrationTestClient.CreateAdminClientAsync(factory)).Client;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        var storage = scope.ServiceProvider.GetRequiredService<IBlobStorage>();
        var run = Run(1);
        var order = Order(run, "contracts-1");
        var other = Order(run, "contracts-2");
        var hidden = Order(run, "contracts-3");
        hidden.Active = false;
        var bytes = RandomNumberGenerator.GetBytes(1024 * 1024 + 17);
        var file = new SalesOrderContract(new string('a', 64), "采购合同（签章版） 01.pdf", bytes.LongLength,
            Convert.ToHexStringLower(SHA256.HashData(bytes)));
        var key = SalesOrderContract.StorageKey(file.Sha256);
        order.ContractFiles = hidden.ContractFiles = history.Protect(new[] { file });
        other.ContractFiles = history.Protect(new[] { file with { Id = new string('b', 64) } });
        db.AddRange(run, order, other, hidden);
        await db.SaveChangesAsync(Token);
        var url = $"{Url}/{order.Id}/contracts/{file.Id}";
        async Task Reject(string path, HttpStatusCode status = HttpStatusCode.NotFound)
        {
            using var error = await admin.GetAsync(path, Token);
            Assert.Equal(status, error.StatusCode);
            Assert.Null(error.Content.Headers.ContentDisposition);
            var body = await error.Content.ReadAsStringAsync(Token);
            Assert.DoesNotContain(file.Sha256, body);
            Assert.DoesNotContain(file.Name, body);
        }

        try
        {
            await Reject(url); // The manifest alone is not a file.
            using var content = new MemoryStream(bytes);
            await storage.WriteAsync(key, content, cancellationToken: Token);
            using var asset = await admin.GetAsync($"/assets/{file.Sha256}/contract.pdf", Token);
            Assert.Equal(HttpStatusCode.NotFound, asset.StatusCode);
            await Reject($"{Url}/{other.Id}/contracts/{file.Id}");
            await Reject($"{Url}/{hidden.Id}/contracts/{file.Id}");
            await Reject($"{Url}/{order.Id}/contracts/{file.Sha256}");
            await Reject($"{Url}/{order.Id}/contracts/{file.Id.ToUpperInvariant()}");

            using var response = await admin.GetAsync(url, Token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/octet-stream", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal("attachment", response.Content.Headers.ContentDisposition?.DispositionType);
            Assert.Equal(file.Name, response.Content.Headers.ContentDisposition?.FileNameStar);
            Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.Equal(bytes, await response.Content.ReadAsByteArrayAsync(Token));

            foreach (var size in new[] { file.Size - 1, file.Size + 1 })
            {
                order.ContractFiles = history.Protect(new[] { file with { Size = size } });
                await db.SaveChangesAsync(Token);
                await Reject(url, HttpStatusCode.ServiceUnavailable);
            }
            order.ContractFiles = history.Protect(new[] { file });
            await db.SaveChangesAsync(Token);
            bytes[0] ^= 1;
            using var corrupt = new MemoryStream(bytes);
            await storage.WriteAsync(key, corrupt, cancellationToken: Token);
            await Reject(url, HttpStatusCode.ServiceUnavailable);
        }
        finally
        {
            db.RemoveRange(order, other, hidden, run);
            await db.SaveChangesAsync(Token);
            await storage.DeleteAsync(key, Token);
        }
    }

    [Fact]
    public async Task InvalidContractSnapshotsNeverExposeMetadataOrBecomeDownloadPaths()
    {
        using var admin = (await IntegrationTestClient.CreateAdminClientAsync(factory)).Client;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var history = scope.ServiceProvider.GetRequiredService<SyncHistory>();
        var run = Run(1);
        var order = Order(run, "invalid-contracts");
        var file = new SalesOrderContract(new string('a', 64), "private-contract.pdf", 42, new string('b', 64));
        var traversal = "../" + file.Sha256[3..];
        foreach (var invalid in new[] { traversal, file.Sha256.ToUpperInvariant(), file.Sha256[..63], file.Sha256 + "\n" })
            Assert.Throws<ArgumentException>(() => SalesOrderContract.StorageKey(invalid));
        db.AddRange(run, order);
        await db.SaveChangesAsync(Token);
        try
        {
            foreach (var snapshot in new[]
            {
                "unreadable-protected-value", history.Protect("not-an-array"), history.Protect(Array.Empty<SalesOrderContract>()),
                history.Protect(new[] { file, file }), history.Protect(new[] { file with { Sha256 = traversal } }),
                history.Protect(new[] { file with { Name = "..\\private-contract.pdf" } }),
                history.Protect(new[] { file with { Name = "https://example.invalid/private-contract.pdf" } })
            })
            {
                order.ContractFiles = snapshot;
                await db.SaveChangesAsync(Token);
                var detail = await admin.GetFromJsonAsync<JsonElement>($"{Url}/{order.Id}", Token);
                Assert.Equal(JsonValueKind.Null, detail.GetProperty("contractFiles").ValueKind);
                using var response = await admin.GetAsync($"{Url}/{order.Id}/contracts/{file.Id}", Token);
                Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
                Assert.Null(response.Content.Headers.ContentDisposition);
                Assert.DoesNotContain(snapshot, await response.Content.ReadAsStringAsync(Token));
            }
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
        SyncRun[] runs = [run, warning, Run(3, "failed"), Run(4, mode: "preview"), Run(5, rules: SyncRun.Directory)];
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
            Assert.Equal(fields.Append("remark").Append("webFields").Append("contractFiles").Append("linkedProjectId").Order(),
                detail.EnumerateObject().Select(p => p.Name).Order());
            Assert.Equal(JsonValueKind.Null, detail.GetProperty("linkedProjectId").ValueKind);
            Assert.Equal(JsonValueKind.Null, detail.GetProperty("webFields").ValueKind);
            Assert.Equal(JsonValueKind.Null, detail.GetProperty("contractFiles").ValueKind);
            foreach (var field in fields) Assert.True(JsonElement.DeepEquals(item.GetProperty(field), detail.GetProperty(field)), field);
            Assert.Equal(order.ProjectName, item.GetProperty("projectName").GetString());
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
