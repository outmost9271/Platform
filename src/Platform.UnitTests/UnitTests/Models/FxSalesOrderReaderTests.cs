using System;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Platform.Web.Features.DirectorySync;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class FxSalesOrderReaderTests
{
    private sealed class Source
    {
        public string Department = "云信安-销售部";
        public string[] Owner = ["FSUID_sales"];
        public bool Move;
        public int ReturnedDepartment = 31;
        public int Pages;
        private int _reads;

        public Task<SalesOrderSnapshot> Read() => FxReader.ReadSalesOrdersAsync("tenant", 31, Post, TestContext.Current.CancellationToken);

        private Task<JsonDocument> Post(string api, string path, object content, CancellationToken ct)
        {
            var request = JsonSerializer.SerializeToElement(content);
            static Task<JsonDocument> Result(object value) => Task.FromResult(JsonSerializer.SerializeToDocument(value));
            if (path == "/cgi/department/list") return Result(new
            {
                departments = new[] { new { id = 31, name = Department, parentId = 1, order = 1, isStop = false },
                    new { id = 32, name = "子部门", parentId = 31, order = 2, isStop = false } }
            });
            if (path == "/cgi/user/list")
            {
                Assert.Equal(31, request.GetProperty("departmentId").GetInt32());
                Assert.False(request.GetProperty("fetchChild").GetBoolean());
                Assert.True(request.GetProperty("showDepartmentIdsDetail").GetBoolean());
                return Result(new
                {
                    userList = new[] {
                        new { openUserId = "FSUID_sales", mainDepartmentId = ++_reads > 1 && Move ? 32 : 31, name = "销售", isStop = false },
                        new { openUserId = "FSUID_older", mainDepartmentId = 31, name = "原员工", isStop = true },
                        new { openUserId = "FSUID_other", mainDepartmentId = 32, name = "子部门", isStop = false },
                        new { openUserId = "FSUID_extra", mainDepartmentId = 34, name = "附属", isStop = false } }
                });
            }
            Assert.Equal("SalesOrderObj", api);
            if (path == "/cgi/crm/v2/object/describe")
            {
                var fields = new[] { "_id", "owner", "owner_department", "name", "life_status", "last_modified_time", "order_amount", "field_s6ne4__c", "project_name__c", "secret", "my_date__c" }
                    .ToDictionary(x => x, x => new { is_active = true, label = x == "my_date__c" ? "下单日期" : x });
                return Result(new { data = new { describe = new { fields } } });
            }
            Assert.Equal("/cgi/crm/v2/data/query", path);
            Assert.True(request.GetProperty("convertUserId").GetBoolean());
            var query = request.GetProperty("data").GetProperty("search_query_info");
            var filters = query.GetProperty("filters");
            Assert.Equal("owner", filters[0].GetProperty("field_name").GetString());
            Assert.Equal("IN", filters[0].GetProperty("operator").GetString());
            Assert.Equal(["FSUID_older", "FSUID_sales"], filters[0].GetProperty("field_values").EnumerateArray().Select(x => x.GetString()));
            Assert.DoesNotContain("secret", query.GetProperty("fieldProjection").ToString());
            if (++Pages == 1) return Result(new { data = new { total = 2, dataList = new[]
                { new { _id = "a", name = "SO-01", owner = "FSUID_older", owner_department = new[] { 31 }, secret = "extra",
                    order_amount = 0, field_s6ne4__c = "103.89", project_name__c = "园区布线", my_date__c = "2026-06-02" } } } });
            Assert.Equal("a", filters[1].GetProperty("field_values")[0].GetString());
            return Result(new { data = new { total = 1, dataList = new[] { new { _id = "b", owner = Owner, owner_department = ReturnedDepartment } } } });
        }
    }

    [Fact]
    public async Task EveryPageUsesOnlyCurrentDirectMembersAndPreservesMoneyAndDate()
    {
        var result = await new Source().Read();
        Assert.Equal(2, result.Rows.Count);
        Assert.False(result.Rows[0].TryGetProperty("secret", out _));
        var order = SalesOrderPlan.Project(result, result.Rows[0], "a", [], [], [], Guid.NewGuid(), DateTimeOffset.UtcNow);
        Assert.Equal(103.89m, order.Amount);
        Assert.Equal(new DateOnly(2026, 6, 2), order.OrderDate);
        Assert.Equal("原员工(已停用)", order.OwnerName);
        Assert.Equal("SO-01", order.Number);
        Assert.Null(order.Name);
        Assert.Equal("园区布线", order.ProjectName);
    }

    [Fact]
    public async Task NeverQueryOrdersForUnverifiedDepartment()
    {
        var source = new Source { Department = "其他公司销售部" };
        await Assert.ThrowsAsync<SyncGuardException>(source.Read);
        Assert.Equal(0, source.Pages);
    }

    [Fact]
    public async Task RejectOutsidersMultipleOwnersAndChangesDuringScan()
    {
        foreach (var owners in new string[][] { [], ["FSUID_other"], ["FSUID_extra"], ["FSUID_sales", "FSUID_older"] })
            await Assert.ThrowsAsync<SyncGuardException>(new Source { Owner = owners }.Read);
        await Assert.ThrowsAsync<SyncGuardException>(new Source { Move = true }.Read);
        await Assert.ThrowsAsync<SyncGuardException>(new Source { ReturnedDepartment = 32 }.Read);
    }
}
