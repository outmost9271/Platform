using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class BusinessRoleTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task DepartmentGrants_FlowDownToEmployees_AndRespectDepartmentChanges()
    {
        var token = TestContext.Current.CancellationToken;
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var root = Guid.Parse("00000000-0000-0000-0000-000000000001");

        async Task<Guid> Department(Guid parentId)
        {
            using var response = await admin.PostAsJsonAsync("/api/admin/departments",
                new { name = TestDataSeeder.RandomName(), parentId }, token);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<DepartmentModel>(
                IntegrationTestClient.JsonOptions, token))!.Id;
        }

        var parent = await Department(root);
        var leaf = await Department(parent);
        using var created = await admin.PostAsJsonAsync("/api/admin/roles",
            new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ProjectsAccess } }, token);
        created.EnsureSuccessStatusCode();
        var role = (await created.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token))!;
        var rootGrant = $"/api/admin/roles/departments/{root}/{role.Id}";
        var parentGrant = $"/api/admin/roles/departments/{parent}/{role.Id}";
        var direct = $"/api/admin/roles/users/{user.Id}/{role.Id}";

        try
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync(rootGrant, null, token)).StatusCode);
            (await admin.PutAsync(rootGrant, null, token)).EnsureSuccessStatusCode();
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/sales-projects", token)).StatusCode);
            (await admin.PutAsJsonAsync($"/api/admin/users/{user.Id}", new { primaryDepartmentId = leaf }, token))
                .EnsureSuccessStatusCode();
            var assignment = await admin.GetFromJsonAsync<RoleAssignmentModel>(
                $"/api/admin/roles/departments/{leaf}/assignment", token);
            Assert.Empty(assignment!.Direct);
            Assert.Contains(role.Id, assignment.Inherited);
            var employee = await admin.GetFromJsonAsync<RoleAssignmentModel>(
                $"/api/admin/roles/users/{user.Id}/assignment", token);
            Assert.Empty(employee!.Direct);
            Assert.Contains(role.Id, employee.Inherited);
            var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
                IntegrationTestClient.JsonOptions, token);
            Assert.Contains(PermissionCatalog.ProjectsAccess, profile!.Permissions);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/sales-projects", token)).StatusCode);

            (await admin.PutAsync(parentGrant, null, token)).EnsureSuccessStatusCode();
            (await admin.DeleteAsync(rootGrant, token)).EnsureSuccessStatusCode();
            profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
                IntegrationTestClient.JsonOptions, token);
            Assert.Contains(PermissionCatalog.ProjectsAccess, profile!.Permissions);
            (await admin.PutAsJsonAsync($"/api/admin/users/{user.Id}", new { primaryDepartmentId = root }, token))
                .EnsureSuccessStatusCode();
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/sales-projects", token)).StatusCode);

            (await admin.PutAsync(direct, null, token)).EnsureSuccessStatusCode();
            await admin.DeleteAsync(parentGrant, token);
            profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
                IntegrationTestClient.JsonOptions, token);
            Assert.Contains(PermissionCatalog.ProjectsAccess, profile!.Permissions);
        }
        finally
        {
            await admin.DeleteAsync($"/api/admin/roles/{role.Id}", token);
            await admin.DeleteAsync($"/api/admin/users/{user.Id}", token);
            await admin.DeleteAsync($"/api/admin/departments/{leaf}", token);
            await admin.DeleteAsync($"/api/admin/departments/{parent}", token);
        }
    }

    [Fact]
    public async Task StandardAccount_UsesOnlyAssignedBusinessPermissions_AndRevocationIsImmediate()
    {
        var token = TestContext.Current.CancellationToken;
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var roleModel = new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ProjectsAccess } };

        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/sales-projects", token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/admin/roles", roleModel, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/roles",
            new { name = TestDataSeeder.RandomName(), permissions = new[] { "iam.admin" } }, token)).StatusCode);

        var response = await admin.PostAsJsonAsync("/api/admin/roles", roleModel, token);
        response.EnsureSuccessStatusCode();
        var role = await response.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token);
        Assert.NotNull(role);
        Assert.Null(role.GroupId);
        var assignment = $"/api/admin/roles/users/{user.Id}/{role.Id}";
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsync(assignment, null, token)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsync(assignment, null, token)).StatusCode);

        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
            IntegrationTestClient.JsonOptions, token);
        Assert.NotNull(profile);
        Assert.Equal(Role.User, profile.Role);
        Assert.Equal(new[] { PermissionCatalog.ProjectsAccess }, profile.Permissions);

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/sales-projects", token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/sales-projects/approvals", token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/Admin/Users", token)).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync(assignment, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/sales-projects", token)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/sales-projects", token)).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RetiredPermissions_AreHiddenAndDoNotBlockRoleEdits(bool hasProjectPermissions)
    {
        var token = TestContext.Current.CancellationToken;
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        const string roles = "/api/admin/roles";
        string[] projects = ["projects.access", "projects.approve"];
        string[] retired = ["posts.create", "posts.update", "posts.delete"];
        var catalog = await admin.GetFromJsonAsync<string[]>($"{roles}/permissions", token);
        Assert.Equal(["channels.access", "performance.access", .. projects, "salesOrders.access", "suppliers.access"],
            catalog!.Order(StringComparer.Ordinal));
        var permissions = hasProjectPermissions ? projects : Array.Empty<string>();
        using var created = await admin.PostAsJsonAsync(roles, new { name = TestDataSeeder.RandomName(), permissions }, token);
        created.EnsureSuccessStatusCode();
        var role = (await created.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token))!;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.RoleClaims.AddRange(retired.Select(code => new IdentityRoleClaim<Guid>
            {
                RoleId = role.Id, ClaimType = "platform.permission", ClaimValue = code
            }));
            await db.SaveChangesAsync(token);
        }
        (await admin.PutAsync($"{roles}/users/{user.Id}/{role.Id}", null, token)).EnsureSuccessStatusCode();

        var listed = Assert.Single((await admin.GetFromJsonAsync<BusinessRoleModel[]>(roles, token))!, r => r.Id == role.Id);
        Assert.Equal(permissions, listed.Permissions);
        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
            IntegrationTestClient.JsonOptions, token);
        Assert.Equal(permissions, profile!.Permissions.Order(StringComparer.Ordinal));
        var expected = hasProjectPermissions ? HttpStatusCode.OK : HttpStatusCode.Forbidden;
        Assert.Equal(expected, (await client.GetAsync("/api/sales-projects/approvals", token)).StatusCode);

        using var invalid = await admin.PutAsJsonAsync($"{roles}/{role.Id}", new { listed.Name, permissions = retired }, token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var renamed = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
            new { name = TestDataSeeder.RandomName(), listed.Permissions }, token);
        renamed.EnsureSuccessStatusCode();
        Assert.Equal(permissions, (await renamed.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token))!.Permissions);
        Assert.Equal(expected, (await client.GetAsync("/api/sales-projects/approvals", token)).StatusCode);
    }
}
