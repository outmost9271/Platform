using System;
using System.Collections.Generic;
using System.Text.Json;
using Platform.Web.Features.DirectorySync;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class FxOrganizationTests
{
    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(999999)]
    public void RejectsInvalidOrCompanyRootBeforeAuthorization(int rootId) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => FxReader.UserListQuery(rootId));

    [Fact]
    public void OnlyEnabledSubtreeIsReturnedInParentFirstOrder()
    {
        var query = FxReader.UserListQuery(10);
        Assert.Equal(10, query["departmentId"]!.GetValue<int>());
        Assert.True(query["fetchChild"]!.GetValue<bool>());
        Assert.True(query["showDepartmentIdsDetail"]!.GetValue<bool>());

        var departments = Departments(Department(13, 11), Department(12, 10, order: 2), Department(9, 999999),
            Department(10, 9), Department(11, 10, order: 1), Department(14, 10, stopped: true),
            Department(15, 14), Department(16, 9), Department(999999, 0));
        Assert.Equal(new[]
        {
            new FxDepartment(10, "部门10", null, 0), new FxDepartment(11, "部门11", 10, 1),
            new FxDepartment(12, "部门12", 10, 2), new FxDepartment(13, "部门13", 11, 0)
        }, departments);

        var employees = Employees(departments,
            new { openUserId = "FSUID_A", mainDepartmentId = 13, nickName = "显示名", name = "其他名",
                position = "岗位", isStop = false },
            new { openUserId = "FSUID_B", mainDepartmentId = 10, nickName = " ", name = "备用名", isStop = true },
            new { openUserId = "FSUID_C", mainDepartmentId = 16, departmentIds = new[] { 11 },
                name = "外部", isStop = false },
            new { openUserId = "FSUID_D", mainDepartmentId = 15, name = "停用分支", isStop = true });
        Assert.Equal(new[]
        {
            new FxEmployee("FSUID_A", "显示名", 13, "岗位", false),
            new FxEmployee("FSUID_B", "备用名", 10, "", true)
        }, employees);
    }

    [Fact]
    public void InvalidDepartmentBatchFailsClosed()
    {
        var root = Department(10, 9);
        Assert.Throws<InvalidOperationException>(() => Departments());
        Assert.Throws<InvalidOperationException>(() => Departments(Department(9, 0)));
        Assert.Throws<InvalidOperationException>(() => Departments(Department(10, 9, stopped: true)));
        Assert.Throws<InvalidOperationException>(() => Departments(root, root));
        Assert.Throws<InvalidOperationException>(() => Departments(root, Department(9, 10)));
        Assert.Throws<InvalidOperationException>(() => Departments(root,
            new { id = 11, parentId = 10, name = "无状态", order = 1 }));
    }

    [Fact]
    public void EmptyOutOfScopeAndMalformedEmployeesCannotProducePartialResults()
    {
        var departments = Departments(Department(10, 9));
        var valid = new { openUserId = "FSUID_A", mainDepartmentId = 10, name = "示例", isStop = false };
        Assert.Throws<InvalidOperationException>(() => Employees(departments));
        Assert.Throws<InvalidOperationException>(() => Employees(departments,
            new { openUserId = "FSUID_B", mainDepartmentId = 9, name = "外部", isStop = false }));
        Assert.Throws<InvalidOperationException>(() => Employees(departments, valid, valid));
        Assert.Throws<InvalidOperationException>(() => Employees(departments, valid,
            new { openUserId = "FSUID_B", mainDepartmentId = "10", name = "示例", isStop = false }));
        Assert.Throws<InvalidOperationException>(() => Employees(departments, valid,
            new { openUserId = "FSUID_B", mainDepartmentId = 10, name = "示例", isStop = "false" }));
        Assert.Throws<InvalidOperationException>(() => Employees(departments, valid,
            new { openUserId = "FSUID_B", mainDepartmentId = 10, nickName = " ", isStop = true }));
        var error = Assert.Throws<InvalidOperationException>(() => Employees(departments, valid,
            new { openUserId = "FSCID_INVALID", mainDepartmentId = 10, name = "示例", isStop = false }));
        Assert.DoesNotContain("FSCID_INVALID", error.ToString());
        Assert.DoesNotContain("示例", error.ToString());
    }

    private static object Department(int id, int parentId, bool stopped = false, int order = 0) =>
        new { id, name = $"部门{id}", parentId, order, isStop = stopped };

    private static List<FxDepartment> Departments(params object[] rows) =>
        FxReader.ParseDepartments(JsonSerializer.SerializeToElement(new { departments = rows }), 10);

    private static List<FxEmployee> Employees(List<FxDepartment> departments, params object[] rows) =>
        FxReader.ParseEmployees(JsonSerializer.SerializeToElement(new { userList = rows }), departments);
}
