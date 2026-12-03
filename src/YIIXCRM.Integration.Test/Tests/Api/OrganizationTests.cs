using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using YIIXCRM.Integration.Test.Base;
using YIIXCRM.Models.Request.Admin;
using YIIXCRM.Utils;
using Xunit;

namespace YIIXCRM.Integration.Test.Tests.Api;

/// <summary>
/// Reusable end-to-end coverage for departments, employee organization assignment,
/// authorization boundaries, and strict employee creation.
/// </summary>
[Collection(nameof(IntegrationTestCollection))]
public class OrganizationTests(YIIXCRMApplicationFactory factory)
{
    private const string TestPassword = "OrgTest!Pass123";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new DateTimeOffsetJsonConverter(), new IPAddressJsonConverter() }
    };

    private async Task<(HttpClient Client, TestDataSeeder.SeededUser Admin)> CreateAdminClientAsync()
    {
        var userName = TestDataSeeder.RandomName();
        var admin = await TestDataSeeder.CreateUserAsync(factory.Services, userName, TestPassword,
            role: Role.Admin, token: TestContext.Current.CancellationToken);
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/Account/LogIn", new
        {
            userName = admin.UserName,
            password = TestPassword
        }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (client, admin);
    }

    private static async Task<DepartmentModel> CreateDepartmentAsync(HttpClient client, string name,
        Guid? parentId = null, Guid? leaderId = null)
    {
        var response = await client.PostAsJsonAsync("/api/admin/departments", new
        {
            name,
            parentId,
            leaderId,
            sortOrder = 0
        }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        var department = await response.Content.ReadFromJsonAsync<DepartmentModel>(JsonOptions,
            TestContext.Current.CancellationToken);
        Assert.NotNull(department);
        Assert.NotEqual(Guid.Empty, department.Id);
        return department;
    }

    private static async Task<UserListResponse> GetUsersAsync(HttpClient client, string query = "")
    {
        var response = await client.GetAsync($"/api/admin/users?count=500{query}",
            TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<UserListResponse>(JsonOptions,
            TestContext.Current.CancellationToken);
        Assert.NotNull(result);
        return result;
    }

    private sealed class UserListResponse
    {
        public UserInfoModel[] Data { get; set; } = [];
        public int Total { get; set; }
    }

    [Fact]
    public async Task DisabledEmployee_LosesSessionAndCannotRegisterOrSignInUntilReactivated()
    {
        var token = TestContext.Current.CancellationToken;
        using var admin = (await CreateAdminClientAsync()).Client;
        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(), TestPassword,
            token: token);
        using var employee = factory.CreateClient();
        var login = new { userName = user.UserName, password = TestPassword };
        (await employee.PostAsJsonAsync("/api/Account/LogIn", login, token)).EnsureSuccessStatusCode();
        (await employee.GetAsync("/api/Account/Profile", token)).EnsureSuccessStatusCode();

        var url = $"/api/admin/users/{user.Id}";
        (await admin.PutAsJsonAsync(url, new { active = false }, token)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await employee.GetAsync("/api/Account/Profile", token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await employee.PostAsJsonAsync("/api/Account/Register",
            new { userName = user.UserName, email = user.Email, password = TestPassword }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await employee.PostAsJsonAsync("/api/Account/LogIn", login, token)).StatusCode);

        (await admin.PutAsJsonAsync(url, new { active = true }, token)).EnsureSuccessStatusCode();
        (await employee.PostAsJsonAsync("/api/Account/LogIn", login, token)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task DepartmentLifecycle_EnforcesHierarchyAndDeleteConstraints()
    {
        using var client = (await CreateAdminClientAsync()).Client;
        var suffix = TestDataSeeder.RandomName(8);
        var root = await CreateDepartmentAsync(client, $"Root-{suffix}");
        var child = await CreateDepartmentAsync(client, $"Child-{suffix}", root.Id);

        var cycle = await client.PutAsJsonAsync($"/api/admin/departments/{root.Id}", new
        {
            name = root.Name,
            parentId = child.Id,
            leaderId = (Guid?)null,
            sortOrder = 0
        }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, cycle.StatusCode);

        var duplicate = await client.PostAsJsonAsync("/api/admin/departments", new
        {
            name = child.Name.ToLowerInvariant(),
            parentId = root.Id,
            leaderId = (Guid?)null,
            sortOrder = 0
        }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);

        var deleteParent = await client.DeleteAsync($"/api/admin/departments/{root.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, deleteParent.StatusCode);

        var tree = await client.GetFromJsonAsync<DepartmentModel[]>("/api/admin/departments/tree", JsonOptions,
            TestContext.Current.CancellationToken);
        Assert.NotNull(tree);
        Assert.Contains(tree, d => d.Id == root.Id && d.ParentId == null);
        Assert.Contains(tree, d => d.Id == child.Id && d.ParentId == root.Id);

        (await client.DeleteAsync($"/api/admin/departments/{child.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/admin/departments/{root.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task EmployeeOrganization_SupportsRecursiveFilterStrictCreateAndExplicitClear()
    {
        using var client = (await CreateAdminClientAsync()).Client;
        var suffix = TestDataSeeder.RandomName(8);
        var root = await CreateDepartmentAsync(client, $"Sales-{suffix}");
        var child = await CreateDepartmentAsync(client, $"Inside-{suffix}", root.Id);
        var other = await CreateDepartmentAsync(client, $"Engineering-{suffix}");

        var userName = TestDataSeeder.RandomName();
        var createPayload = new
        {
            userName,
            password = TestPassword,
            email = $"{userName}@example.local",
            realName = "组织测试员工",
            position = "销售专员",
            phone = "13800138000",
            primaryDepartmentId = child.Id,
            role = Role.User
        };

        var created = await client.PostAsJsonAsync("/api/admin/users", new[] { createPayload },
            TestContext.Current.CancellationToken);
        created.EnsureSuccessStatusCode();

        var recursive = await GetUsersAsync(client, $"&departmentId={root.Id}&includeChildren=true");
        var employee = Assert.Single(recursive.Data);
        Assert.Equal(userName, employee.UserName);
        Assert.Equal(child.Id, employee.PrimaryDepartmentId);
        Assert.Equal("销售专员", employee.Position);

        var deleteAssignedDepartment = await client.DeleteAsync($"/api/admin/departments/{child.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, deleteAssignedDepartment.StatusCode);

        var directOnly = await GetUsersAsync(client, $"&departmentId={root.Id}&includeChildren=false");
        Assert.DoesNotContain(directOnly.Data, u => u.UserName == userName);

        var duplicate = await client.PostAsJsonAsync("/api/admin/users", new[]
        {
            new
            {
                userName,
                password = "Changed!Pass456",
                email = $"changed-{userName}@example.local",
                realName = "不应覆盖",
                primaryDepartmentId = other.Id,
                role = Role.Admin
            }
        }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);

        var afterDuplicate = await GetUsersAsync(client, $"&departmentId={root.Id}");
        var unchanged = Assert.Single(afterDuplicate.Data);
        Assert.Equal("组织测试员工", unchanged.RealName);
        Assert.Equal(child.Id, unchanged.PrimaryDepartmentId);
        Assert.Equal(Role.User, unchanged.Role);

        var deactivate = await client.PutAsJsonAsync($"/api/admin/users/{employee.Id}", new
        {
            active = false
        }, TestContext.Current.CancellationToken);
        deactivate.EnsureSuccessStatusCode();

        var afterPartialUpdate = await GetUsersAsync(client, $"&departmentId={root.Id}&active=false");
        var deactivated = Assert.Single(afterPartialUpdate.Data);
        Assert.Equal(child.Id, deactivated.PrimaryDepartmentId);
        Assert.False(deactivated.Active);
        Assert.True(deactivated.EmailConfirmed);

        var clearDepartment = await client.PutAsJsonAsync($"/api/admin/users/{employee.Id}", new
        {
            primaryDepartmentId = (Guid?)null,
            position = "待安排"
        }, TestContext.Current.CancellationToken);
        clearDepartment.EnsureSuccessStatusCode();

        var unassigned = await GetUsersAsync(client, "&unassigned=true");
        var cleared = Assert.Single(unassigned.Data, u => u.Id == employee.Id);
        Assert.Null(cleared.PrimaryDepartmentId);
        Assert.Equal("待安排", cleared.Position);

        (await client.DeleteAsync($"/api/admin/users/{employee.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/admin/departments/{child.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/admin/departments/{root.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/admin/departments/{other.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task DeletingDepartmentLeader_ClearsBusinessRelation()
    {
        using var client = (await CreateAdminClientAsync()).Client;
        var leaderName = TestDataSeeder.RandomName();
        var leader = await TestDataSeeder.CreateUserAsync(factory.Services, leaderName, TestPassword,
            role: Role.User, token: TestContext.Current.CancellationToken);
        var department = await CreateDepartmentAsync(client, $"Led-{TestDataSeeder.RandomName(8)}",
            leaderId: leader.Id);

        (await client.DeleteAsync($"/api/admin/users/{leader.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        var tree = await client.GetFromJsonAsync<DepartmentModel[]>("/api/admin/departments/tree", JsonOptions,
            TestContext.Current.CancellationToken);
        var updated = Assert.Single(tree!, d => d.Id == department.Id);
        Assert.Null(updated.LeaderId);
        Assert.Null(updated.LeaderName);

        (await client.DeleteAsync($"/api/admin/departments/{department.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task OrganizationEndpoints_RequireAdministrator()
    {
        var anonymous = factory.CreateClient();
        var anonymousResponse = await anonymous.GetAsync("/api/admin/departments/tree",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        var userName = TestDataSeeder.RandomName();
        var regular = await TestDataSeeder.CreateUserAsync(factory.Services, userName, TestPassword,
            role: Role.User, token: TestContext.Current.CancellationToken);
        using var client = factory.CreateClient();
        (await client.PostAsJsonAsync("/api/Account/LogIn", new
        {
            userName = regular.UserName,
            password = TestPassword
        }, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        var forbidden = await client.GetAsync("/api/admin/departments/tree",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
    }

    [Fact]
    public async Task Administrator_CannotDemoteOrDeactivateSelf()
    {
        var (client, admin) = await CreateAdminClientAsync();
        using (client)
        {
            var demote = await client.PutAsJsonAsync($"/api/admin/users/{admin.Id}", new
            {
                role = Role.User
            }, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, demote.StatusCode);

            var deactivate = await client.PutAsJsonAsync($"/api/admin/users/{admin.Id}", new
            {
                active = false
            }, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, deactivate.StatusCode);
        }
    }

    [Fact]
    public async Task OpenApi_ContainsOrganizationAndOmitsRemovedLegacyField()
    {
        var document = await factory.CreateClient().GetStringAsync("/openapi/v1.json",
            TestContext.Current.CancellationToken);

        Assert.Contains("/api/admin/departments/tree", document);
        Assert.Contains("primaryDepartmentId", document);
        Assert.DoesNotContain("stdNumber", document, StringComparison.OrdinalIgnoreCase);
    }
}
