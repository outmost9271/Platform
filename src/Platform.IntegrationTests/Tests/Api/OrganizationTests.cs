using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Serialization;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

/// <summary>
/// Reusable end-to-end coverage for departments, employee organization assignment,
/// authorization boundaries, and strict employee creation.
/// </summary>
[Collection(nameof(IntegrationTestCollection))]
public class OrganizationTests(WebApplicationTestFactory factory)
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

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task EmployeeOptionalFields_AcceptBlankPhoneAndClearItOnUpdate(string? blankPhone)
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _) = await CreateAdminClientAsync();
        using var admin = client;
        var userName = TestDataSeeder.RandomName();
        var email = $"{userName}@example.local";
        (await admin.PostAsJsonAsync("/api/admin/users", new[]
        {
            new { userName, email, password = TestPassword, phone = blankPhone, position = "", primaryDepartmentId = (Guid?)null }
        }, token)).EnsureSuccessStatusCode();

        async Task<UserInfoModel> GetEmployeeAsync() => Assert.Single((await GetUsersAsync(admin, $"&keyword={userName}")).Data);
        var employee = await GetEmployeeAsync();
        Assert.True(employee.Active);
        Assert.Null(employee.Phone);
        Assert.Null(employee.PrimaryDepartmentId);
        Assert.Equal(string.Empty, employee.Position);
        var url = $"/api/admin/users/{employee.Id}";

        var invalid = await admin.PutAsJsonAsync(url, new { phone = "not a phone" }, token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Null((await GetEmployeeAsync()).Phone);
        (await admin.PutAsJsonAsync(url, new { phone = " 13800138000 " }, token)).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync(url, new { bio = "" }, token)).EnsureSuccessStatusCode();
        Assert.Equal("13800138000", (await GetEmployeeAsync()).Phone);
        (await admin.PutAsJsonAsync(url, new { phone = blankPhone }, token)).EnsureSuccessStatusCode();
        Assert.Null((await GetEmployeeAsync()).Phone);
    }

    [Fact]
    public async Task NewEmployeeActivation_ControlsLoginAndStartsWithoutADepartmentWhenOmitted()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _) = await CreateAdminClientAsync();
        using var admin = client;
        var name = TestDataSeeder.RandomName();
        var email = $"{name}@example.local";
        var credentials = new { userName = name, password = TestPassword };
        var invalid = await admin.PostAsJsonAsync("/api/admin/users", new[]
        {
            new { userName = name, email, password = TestPassword, phone = "not a phone" }
        }, token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        (await admin.PostAsJsonAsync("/api/admin/users", new[]
        {
            new { userName = name, email, password = TestPassword, active = false }
        }, token)).EnsureSuccessStatusCode();
        var employee = Assert.Single((await GetUsersAsync(admin, $"&keyword={name}&active=false&unassigned=true")).Data);
        Assert.False(employee.Active);
        Assert.Null(employee.Phone);

        using var user = factory.CreateClient();
        var before = await user.PostAsJsonAsync("/api/Account/LogIn", credentials, token);
        Assert.Equal(HttpStatusCode.Unauthorized, before.StatusCode);
        (await admin.PutAsJsonAsync($"/api/admin/users/{employee.Id}", new { active = true }, token)).EnsureSuccessStatusCode();
        (await user.PostAsJsonAsync("/api/Account/LogIn", credentials, token)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task DepartmentOptionalFields_CanBeOmittedAndLeaderCanBeCleared()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, admin) = await CreateAdminClientAsync();
        using var actor = client;
        var name = $"Optional-{Guid.NewGuid():N}";
        var created = await actor.PostAsJsonAsync("/api/admin/departments", new { name }, token);
        created.EnsureSuccessStatusCode();
        var department = await created.Content.ReadFromJsonAsync<DepartmentModel>(JsonOptions, token);
        Assert.NotNull(department);
        Assert.NotNull(department.ParentId);
        Assert.Null(department.LeaderId);
        Assert.Equal(0, department.SortOrder);

        var url = $"/api/admin/departments/{department.Id}";
        (await actor.PutAsJsonAsync(url, new { name, leaderId = admin.Id }, token)).EnsureSuccessStatusCode();
        var cleared = await actor.PutAsJsonAsync(url, new { name, parentId = (Guid?)null, leaderId = (Guid?)null }, token);
        cleared.EnsureSuccessStatusCode();
        var updated = await cleared.Content.ReadFromJsonAsync<DepartmentModel>(JsonOptions, token);
        Assert.NotNull(updated);
        Assert.Equal(department.ParentId, updated.ParentId);
        Assert.Null(updated.LeaderId);
        Assert.Equal(0, updated.SortOrder);
    }

    private sealed class UserListResponse
    {
        public UserInfoModel[] Data { get; set; } = [];
        public int Total { get; set; }
    }

    [Fact]
    public async Task BuiltInAdministrator_HasFixedIdentityAndAvatar()
    {
        var token = TestContext.Current.CancellationToken;
        using var self = factory.CreateClient();
        (await self.PostAsJsonAsync("/api/Account/LogIn", new { userName = "xiaoshae", password = "Admin@2022" }, token))
            .EnsureSuccessStatusCode();

        var profile = await self.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", JsonOptions, token);
        Assert.NotNull(profile);
        Assert.Equal("xiaoshae", profile.UserName);
        Assert.Equal("小沙鳄Crocodile", profile.RealName);
        Assert.Equal("/assets/builtin-admin-avatar.png", profile.Avatar);
        Assert.True(profile.IsBuiltInAdministrator);
        using var avatar = await factory.CreateClient().GetAsync(profile.Avatar, token);
        avatar.EnsureSuccessStatusCode();
        Assert.Equal("image/png", avatar.Content.Headers.ContentType?.MediaType);

        Assert.Equal(HttpStatusCode.BadRequest, (await self.PutAsJsonAsync("/api/Account/Update",
            new { userName = "anothername" }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await self.PutAsJsonAsync("/api/Account/Update",
            new { realName = "另一个姓名" }, token)).StatusCode);
        (await self.PutAsJsonAsync("/api/Account/Update", new { profile.UserName, profile.RealName }, token))
            .EnsureSuccessStatusCode();
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(await avatar.Content.ReadAsByteArrayAsync(token)), "file", "avatar.png");
        Assert.Equal(HttpStatusCode.BadRequest, (await self.PutAsync("/api/Account/Avatar", form, token)).StatusCode);

        using var otherAdmin = (await CreateAdminClientAsync()).Client;
        var url = $"/api/admin/users/{profile.UserId}";
        Assert.Equal(HttpStatusCode.BadRequest, (await otherAdmin.PutAsJsonAsync(url,
            new { realName = "另一个姓名" }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await otherAdmin.PutAsJsonAsync(url,
            new { userName = "anothername" }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await otherAdmin.DeleteAsync(url, token)).StatusCode);
    }

    [Theory]
    [InlineData("ADMIN")]
    [InlineData("Admin")]
    [InlineData("aDmIN")]
    [InlineData("bAdmin")]
    public async Task ReservedUsername_IsRejectedInRegistrationAndAdminCreation(string userName)
    {
        var token = TestContext.Current.CancellationToken;
        using var admin = (await CreateAdminClientAsync()).Client;
        using var anonymous = factory.CreateClient();
        var payload = new { userName, email = $"{userName}@example.invalid", password = TestPassword };
        Assert.Equal(HttpStatusCode.BadRequest,
            (await anonymous.PostAsJsonAsync("/api/Account/Register", payload, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/admin/users", new[] { payload }, token)).StatusCode);
    }

    [Theory]
    [InlineData("bdmin")]
    [InlineData("admim")]
    public async Task SimilarUsername_IsAllowedButCannotBeRenamedToAReservedName(string userName)
    {
        var token = TestContext.Current.CancellationToken;
        using var employee = factory.CreateClient();
        using var admin = (await CreateAdminClientAsync()).Client;
        var payload = new { userName, email = $"{userName}@example.invalid", password = TestPassword };
        (await employee.PostAsJsonAsync("/api/Account/Register", payload, token)).EnsureSuccessStatusCode();
        (await employee.PostAsJsonAsync("/api/Account/LogIn", new { userName, password = TestPassword }, token))
            .EnsureSuccessStatusCode();
        var profile = await employee.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", JsonOptions, token);
        Assert.NotNull(profile);
        Assert.Equal(userName, profile.UserName);

        var rename = new { userName = "bAdmin" };
        Assert.Equal(HttpStatusCode.BadRequest,
            (await employee.PutAsJsonAsync("/api/Account/Update", rename, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PutAsJsonAsync($"/api/admin/users/{profile.UserId}", rename, token)).StatusCode);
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
    public async Task Headquarters_IsDefaultParentAndCanBeRenamedButNotMovedOrDeleted()
    {
        using var client = (await CreateAdminClientAsync()).Client;
        var token = TestContext.Current.CancellationToken;
        const string treeUrl = "/api/admin/departments/tree";
        var initial = await client.GetFromJsonAsync<DepartmentModel[]>(treeUrl, JsonOptions, token);
        var headquarters = Assert.Single(initial!, d => d.ParentId is null);
        Assert.Equal("公司总部", headquarters.Name);
        var url = $"/api/admin/departments/{headquarters.Id}";
        Assert.Equal(HttpStatusCode.BadRequest, (await client.DeleteAsync(url, token)).StatusCode);

        var name = $"Company-{TestDataSeeder.RandomName(8)}";
        var child = await CreateDepartmentAsync(client, $"Branch-{TestDataSeeder.RandomName(8)}");
        try
        {
            Assert.Equal(headquarters.Id, child.ParentId);
            Assert.Equal(HttpStatusCode.BadRequest,
                (await client.PutAsJsonAsync(url, new { name, parentId = child.Id }, token)).StatusCode);
            (await client.PutAsJsonAsync(url, new { name }, token)).EnsureSuccessStatusCode();

            var updated = await client.GetFromJsonAsync<DepartmentModel[]>(treeUrl, JsonOptions, token);
            var renamed = Assert.Single(updated!, d => d.ParentId is null);
            Assert.Equal(headquarters.Id, renamed.Id);
            Assert.Equal(name, renamed.Name);
            Assert.Contains(updated!, d => d.Id == child.Id && d.ParentId == renamed.Id);
        }
        finally
        {
            (await client.PutAsJsonAsync(url, new { name = headquarters.Name }, token)).EnsureSuccessStatusCode();
            (await client.DeleteAsync($"/api/admin/departments/{child.Id}", token)).EnsureSuccessStatusCode();
        }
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
        var headquarters = Assert.Single(tree, d => d.ParentId is null);
        Assert.Contains(tree, d => d.Id == root.Id && d.ParentId == headquarters.Id);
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
        Assert.Equal(leader.UserName, department.LeaderUserName);
        var before = await client.GetFromJsonAsync<DepartmentModel[]>("/api/admin/departments/tree", JsonOptions,
            TestContext.Current.CancellationToken);
        Assert.Equal(leader.UserName, Assert.Single(before!, d => d.Id == department.Id).LeaderUserName);

        (await client.DeleteAsync($"/api/admin/users/{leader.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        var tree = await client.GetFromJsonAsync<DepartmentModel[]>("/api/admin/departments/tree", JsonOptions,
            TestContext.Current.CancellationToken);
        var updated = Assert.Single(tree!, d => d.Id == department.Id);
        Assert.Null(updated.LeaderId);
        Assert.Null(updated.LeaderName);
        Assert.Null(updated.LeaderUserName);

        (await client.DeleteAsync($"/api/admin/departments/{department.Id}",
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task EmployeeSearch_ReturnsDefaultCandidatesForBlankHintAndMatchesTrimmedHint()
    {
        var (client, admin) = await CreateAdminClientAsync();
        using (client)
        {
            const string url = "/api/admin/users/search";
            var token = TestContext.Current.CancellationToken;

            async Task<UserInfoModel[]> Search(string query)
            {
                using var response = await client.PostAsync(url + query, null, token);
                response.EnsureSuccessStatusCode();
                var result = await response.Content.ReadFromJsonAsync<UserListResponse>(JsonOptions, token);
                Assert.NotNull(result);
                return result.Data;
            }

            var candidates = await Search("");
            Assert.InRange(candidates.Length, 1, 30);
            Assert.Equal(candidates.Select(u => u.Id), (await Search("?hint=")).Select(u => u.Id));
            Assert.Equal(candidates.Select(u => u.Id), (await Search("?hint=%20%20")).Select(u => u.Id));

            var matched = await Search($"?hint=%20{Uri.EscapeDataString(admin.UserName.ToUpperInvariant())}%20");
            Assert.Equal(admin.Id, Assert.Single(matched).Id);
        }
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
