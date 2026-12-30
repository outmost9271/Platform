using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Text.Json;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Infrastructure.Storage;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class FxSalesOrderReaderTests
{
    private static readonly SalesOrderScope Scope = new("test", "25", "13", "31");
    private static readonly Dictionary<string, string?> Fields = SalesOrderWebFields.Labels.Keys.ToDictionary(k => k,
        k => k switch { "purchaseCost" => "0.00", "grossMargin" => "18.230%", "contracts" => "example.pdf（32 B）", _ => null });

    private static object Sample(string department = "云信安-销售部", string owner = "45", string tenant = "25",
        Dictionary<string, string?>? fields = null, string? unresolvedProjectId = null, string date = "2026-06-02",
        long modified = 1760000000000L) => new
    {
        id = "abcd01234567890123456789", tenantId = tenant, departmentId = "31", department, ownerId = owner,
        ownerName = "销售", modified, number = "SO-01", customer = "示例客户", project = unresolvedProjectId == null ? "示例项目" : null, unresolvedProjectId,
        amount = "12345678901234567.123456", remark = (string?)null, date, status = "正常",
        currency = (string?)null, fields = fields ?? Fields,
        contractFiles = new[] { new { id = new string('a', 64), name = "example.pdf", size = 32 } }
    };

    private static SalesOrderSnapshot Parse(object[] orders, int total = 1, SalesOrderScope? other = null) =>
        SalesOrderWebSource.Parse(Scope, JsonSerializer.SerializeToUtf8Bytes(new { scope = other ?? Scope, total, orders }, JsonSerializerOptions.Web));

    [Fact]
    public void WebIdentityIsIndependentOfOpenApiAndMustBePinned()
    {
        var legacy = JsonSerializer.SerializeToElement(new { salesOrderDepartmentId = 31, ea = "test", employeeId = "13", appId = "demo" });
        Assert.Null(SalesOrderScope.Load(legacy));
        var web = JsonSerializer.SerializeToElement(new { salesOrderDepartmentId = 31, ea = "test", salesOrderWeb = new { employeeId = "13", tenantId = "25" } });
        Assert.Equal(Scope, SalesOrderScope.Load(web));
        Assert.NotEqual(Scope.Key, (Scope with { EmployeeId = "14" }).Key);
        Assert.NotEqual(Scope.Key, (Scope with { TenantId = "26" }).Key);
        Assert.NotEqual(Scope.Key, (Scope with { DepartmentId = "32" }).Key);
    }

    [Fact]
    public void MapWebSnapshotWithoutRoundingOrRequiringLocalReferences()
    {
        var source = Parse([Sample()]);
        var row = Assert.Single(source.Rows);
        var id = row.GetProperty("_id").GetString()!;
        var order = SalesOrderPlan.MapOrder(source, row, id, [], [], Guid.NewGuid(), DateTimeOffset.UtcNow);
        Assert.Equal("SO-01", order.Number);
        Assert.Null(order.Name);
        Assert.Equal("示例客户", order.CustomerName);
        Assert.Equal("示例项目", order.ProjectName);
        Assert.Equal("销售", order.OwnerName);
        Assert.Equal(12345678901234567.123456m, order.Amount);
        Assert.Equal(new DateOnly(2026, 6, 2), order.OrderDate);
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1760000000000L), order.SourceModifiedAt);
        Assert.Equal(29, source.WebDetails![id].Fields.Count);
        Assert.Equal(Fields, source.WebDetails[id].Fields);
        var contract = Assert.Single(source.WebDetails[id].ContractFiles!);
        Assert.Equal("example.pdf", contract.Name);
        Assert.Empty(contract.Sha256);
    }

    [Theory]
    [InlineData("1767196800000", true)] // Midnight on January 1 in the business time zone.
    [InlineData("2026-02-29", false)]
    public void OrderDateUsesBusinessTimeAndFlagsInvalidDates(string date, bool valid)
    {
        var source = Parse([Sample(date: date)]);
        var row = Assert.Single(source.Rows);
        var issues = new List<string>();
        var order = SalesOrderPlan.MapOrder(source, row, row.GetProperty("_id").GetString()!, [], issues, Guid.NewGuid(), DateTimeOffset.UtcNow);
        if (valid)
        {
            Assert.Equal(new DateOnly(2026, 1, 1), order.OrderDate);
            Assert.Empty(issues);
        }
        else
        {
            Assert.Null(order.OrderDate);
            Assert.Contains("订单日期", Assert.Single(issues));
        }
    }

    [Fact]
    public void UnresolvedHistoricalProjectIsReportedWithoutInventingAName()
    {
        const string reference = "0123456789abcdef12345678";
        var source = Parse([Sample(unresolvedProjectId: reference)]);
        var row = Assert.Single(source.Rows);
        var issues = new List<string>();
        var order = SalesOrderPlan.MapOrder(source, row, row.GetProperty("_id").GetString()!, [], issues, Guid.NewGuid(), DateTimeOffset.UtcNow);
        Assert.Null(order.ProjectName);
        Assert.Contains(reference, Assert.Single(issues));
        Assert.Throws<SyncGuardException>(() => Parse([Sample(unresolvedProjectId: "invalid")]));
    }

    private sealed class Channel(byte[] data) : MemoryStream(data)
    {
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, System.Threading.CancellationToken cancellationToken = default) => ValueTask.CompletedTask;
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OnlyCompleteTransfersLeaveVerifiedFiles(bool complete)
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var storage = new LocalBlobStorage(root.FullName);
            var source = Parse([Sample()]);
            var files = Assert.Single(source.WebDetails!).Value.ContractFiles!;
            var body = new byte[32];
            var hash = SHA256.HashData(body);
            byte[] frame = [.. Convert.FromHexString(files[0].Id), .. hash, 0, 0, 0, 32, .. body, (byte)'O', complete ? (byte)'K' : (byte)'X'];
            using var channel = new Channel(frame);
            var path = SalesOrderContract.StorageKey(Convert.ToHexStringLower(hash));
            var ct = TestContext.Current.CancellationToken;
            Task Transfer() => SalesOrderFileTransfer.ReceiveMissingAsync(channel, storage, new() { [files[0].Id] = (files, 0) }, ct);
            if (complete)
            {
                await Transfer();
                Assert.Equal(Convert.ToHexStringLower(hash), files[0].Sha256);
                Assert.True(await storage.ExistsAsync(path, ct));
            }
            else
            {
                await Assert.ThrowsAsync<SyncGuardException>(Transfer);
                Assert.False(await storage.ExistsAsync(path, ct));
            }
        }
        finally { root.Delete(true); }
    }

    [Fact]
    public void OnlyJpegAttachmentsMayHaveDifferentDownloadSize()
    {
        var original = new SalesOrderContract(new string('a', 64), "example.pdf", 32, new string('b', 64));
        Assert.False(original.AcceptsLength(80));
        var image = original with { Name = "image.JPG" };
        Assert.True(image.AcceptsLength(80));
        Assert.False(image.AcceptsLength(0));
        Assert.False(image.AcceptsLength(65 * 1024 * 1024));
    }

    [Fact]
    public void RejectIncompleteIndexesAndUnrequestedDetailsEvenWhenCountsMatch()
    {
        var key = new OrderListItem("abcd01234567890123456789", "45", 1760000000000L, new string('a', 64), 1);
        var other = key with { Id = new string('e', 24) };
        Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([], 0));
        Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([key], 2));
        Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([key, key], 2));
        Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([other, key], 2));
        Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([key with { Digest = "" }], 1));
        foreach (var invalid in new[] { 0L, 253402300800000L })
        {
            Assert.Throws<SyncGuardException>(() => SalesOrderIndex.Validate([key with { Modified = invalid }], 1));
            Assert.Throws<SyncGuardException>(() => Parse([Sample(modified: invalid)]));
        }
        var keys = SalesOrderIndex.Validate([key, other], 2);
        var index = new SalesOrderSelection(false, keys.ToDictionary(x => x.Id), [], [key.Id]);
        byte[] Reply(object[] orders) => JsonSerializer.SerializeToUtf8Bytes(new { scope = Scope, total = orders.Length, orders }, JsonSerializerOptions.Web);
        Assert.Single(SalesOrderWebSource.Parse(Scope, Reply([Sample()]), index).Rows);
        Assert.Throws<SyncGuardException>(() => SalesOrderWebSource.Parse(Scope, Reply([]), index));
        Assert.Throws<SyncGuardException>(() => SalesOrderWebSource.Parse(Scope, Reply([Sample()]), index with { Requested = [other.Id] }));
        Assert.Throws<SyncGuardException>(() => SalesOrderWebSource.Parse(Scope, Reply([Sample(owner: "46")]), index));
        Assert.Throws<SyncGuardException>(() => index.CheckDetail(0, key.Id, key.OwnerId, key.Modified + 1, 1));
        Assert.Throws<SyncGuardException>(() => index.CheckDetail(0, key.Id, key.OwnerId, key.Modified, 0));
    }

    [Fact]
    public void RejectTruncatedDuplicateOutOfScopeOrPartialResponses()
    {
        Assert.Throws<SyncGuardException>(() => Parse([], 0));
        Assert.Throws<SyncGuardException>(() => Parse([Sample()], 2));
        Assert.Throws<SyncGuardException>(() => Parse([Sample(), Sample()], 2));
        Assert.Throws<SyncGuardException>(() => Parse([Sample("商业组")]));
        Assert.Throws<SyncGuardException>(() => Parse([Sample(owner: "")]));
        Assert.Throws<SyncGuardException>(() => Parse([Sample(tenant: "26")]));
        Assert.Throws<SyncGuardException>(() => Parse([Sample()], other: Scope with { EmployeeId = "14" }));
        var wrong = new Dictionary<string, string?>(Fields) { ["signedUrl"] = "unused" };
        wrong.Remove("contracts");
        Assert.Throws<SyncGuardException>(() => Parse([Sample(fields: wrong)]));
        Assert.Throws<SyncGuardException>(() => SalesOrderWebSource.Parse(Scope, "{}"u8));
    }
}
