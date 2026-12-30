using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Platform.Web.Features.DirectorySync;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class FxSalesOrderReaderTests
{
    private static readonly SalesOrderScope Scope = new("test", "25", "13", "31");
    private static readonly Dictionary<string, string?> Fields = SalesOrderWebFields.Labels.Keys.ToDictionary(k => k,
        k => k switch { "purchaseCost" => "0.00", "grossMargin" => "18.230%", "contracts" => "example.pdf（32 B）", _ => null });

    private static object Sample(string department = "云信安-销售部", string owner = "45", string tenant = "25",
        Dictionary<string, string?>? fields = null, string? unresolvedProjectId = null) => new
    {
        id = "abcd01234567890123456789", tenantId = tenant, departmentId = "31", department, ownerId = owner,
        ownerName = "销售", modified = 1760000000000L, number = "SO-01", customer = "示例客户", project = unresolvedProjectId == null ? "示例项目" : null, unresolvedProjectId,
        amount = "12345678901234567.123456", remark = (string?)null, date = "2026-06-02", status = "正常",
        currency = (string?)null, fields = fields ?? Fields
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
    public void ProjectWebSnapshotWithoutRoundingOrRequiringLocalReferences()
    {
        var source = Parse([Sample()]);
        var row = Assert.Single(source.Rows);
        var id = row.GetProperty("_id").GetString()!;
        var order = SalesOrderPlan.Project(source, row, id, [], [], [], Guid.NewGuid(), DateTimeOffset.UtcNow);
        Assert.Equal("SO-01", order.Number);
        Assert.Null(order.Name);
        Assert.Equal("示例客户", order.CustomerName);
        Assert.Equal("示例项目", order.ProjectName);
        Assert.Equal("销售", order.OwnerName);
        Assert.Equal(12345678901234567.123456m, order.Amount);
        Assert.Equal(new DateOnly(2026, 6, 2), order.OrderDate);
        Assert.Equal(29, source.WebDetails![id].Fields.Count);
        Assert.Equal(Fields, source.WebDetails[id].Fields);
    }

    [Fact]
    public void UnresolvedHistoricalProjectIsReportedWithoutInventingAName()
    {
        const string reference = "0123456789abcdef12345678";
        var source = Parse([Sample(unresolvedProjectId: reference)]);
        var row = Assert.Single(source.Rows);
        var issues = new List<string>();
        var order = SalesOrderPlan.Project(source, row, row.GetProperty("_id").GetString()!, [], [], issues, Guid.NewGuid(), DateTimeOffset.UtcNow);
        Assert.Null(order.ProjectName);
        Assert.Contains(reference, Assert.Single(issues));
        Assert.Throws<SyncGuardException>(() => Parse([Sample(unresolvedProjectId: "invalid")]));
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
