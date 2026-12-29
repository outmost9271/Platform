using System;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class OrganizationPlanTests
{
    private static readonly FxEmployee Member = new("source-id", "测试成员", 3, "销售组长", false);

    [Fact]
    public void InitialAssignmentDoesNotAuthorizeOrProvideLoginCredentials()
    {
        var dept = Guid.NewGuid();
        var user = OrganizationPlan.Draft("tenant", Member, dept);
        Assert.Equal(dept, user.PrimaryDepartmentId);
        Assert.Equal(Member.Name, user.RealName);
        Assert.Equal(Member.Position, user.Position);
        Assert.Equal(Role.User, user.Role);
        Assert.True(user.IsDisabled);
        Assert.False(user.EmailConfirmed);
        Assert.Null(user.PasswordHash);
        Assert.Null(user.PhoneNumber);
        Assert.EndsWith("@staff.invalid", user.Email);
        Assert.InRange(user.UserName!.Length, Limits.MinUserNameLength, Limits.MaxUserNameLength);
    }

    [Fact]
    public void IdentifierDoesNotDependOnDisplayNameAndIsTenantSpecific()
    {
        var dept = Guid.NewGuid();
        var login = OrganizationPlan.Draft("first", Member, dept).UserName;
        Assert.Equal(login, OrganizationPlan.Draft("first", Member with { Name = "新姓名" }, dept).UserName);
        Assert.NotEqual(login, OrganizationPlan.Draft("first", Member with { Id = "other" }, dept).UserName);
        Assert.NotEqual(login, OrganizationPlan.Draft("second", Member, dept).UserName);
    }

    [Theory]
    [InlineData(10, null, "分部-总部", "分部-总部")]
    [InlineData(11, 10, "分部-销售部", "销售部")]
    [InlineData(11, 10, "销售部", "销售部")]
    [InlineData(11, 10, "业务分部-销售部", "业务分部-销售部")]
    [InlineData(11, 10, "分部-", "分部-")]
    [InlineData(11, 12, "分部-销售部", "分部-销售部")]
    [InlineData(12, 10, "分部-技术部", "分部-技术部")]
    public void StripOnlyConfiguredDirectChildPrefixes(int id, int? parent, string name, string expected)
    {
        var policy = new SyncPolicy(24, []) { OrganizationRootId = 10, DepartmentPrefixes = new() { [10] = "分部-", [11] = "分部-" } };
        Assert.Equal(expected, policy.LocalName(new FxDepartment(id, name, parent, 0)));
    }

    [Fact]
    public void StoppedAccountCannotBeProvisioned() => Assert.Throws<SyncGuardException>(() =>
        OrganizationPlan.Draft("tenant", Member with { Stopped = true }, Guid.NewGuid()));
}
