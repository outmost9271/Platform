using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Controllers;
using Platform.Web.Models.Request.Account;
using Platform.Web.Utils;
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
        var post = new { title = $"Department authorization {TestDataSeeder.RandomName()}" };

        async Task<Guid> Department(Guid parentId)
        {
            using var response = await admin.PostAsJsonAsync("/api/admin/departments",
                new { name = TestDataSeeder.RandomName(), parentId }, token);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<Platform.Web.Models.Request.Admin.DepartmentModel>(
                IntegrationTestClient.JsonOptions, token))!.Id;
        }

        var parent = await Department(root);
        var leaf = await Department(parent);
        using var created = await admin.PostAsJsonAsync("/api/admin/roles",
            new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.CreatePost } }, token);
        created.EnsureSuccessStatusCode();
        var role = (await created.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token))!;
        var rootGrant = $"/api/admin/roles/departments/{root}/{role.Id}";
        var parentGrant = $"/api/admin/roles/departments/{parent}/{role.Id}";
        var direct = $"/api/admin/roles/users/{user.Id}/{role.Id}";

        try
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync(rootGrant, null, token)).StatusCode);
            (await admin.PutAsync(rootGrant, null, token)).EnsureSuccessStatusCode();
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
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
            Assert.Contains(PermissionCatalog.CreatePost, profile!.Permissions);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);

            (await admin.PutAsync(parentGrant, null, token)).EnsureSuccessStatusCode();
            (await admin.DeleteAsync(rootGrant, token)).EnsureSuccessStatusCode();
            profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
                IntegrationTestClient.JsonOptions, token);
            Assert.Contains(PermissionCatalog.CreatePost, profile!.Permissions);
            (await admin.PutAsJsonAsync($"/api/admin/users/{user.Id}", new { primaryDepartmentId = root }, token))
                .EnsureSuccessStatusCode();
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);

            (await admin.PutAsync(direct, null, token)).EnsureSuccessStatusCode();
            await admin.DeleteAsync(parentGrant, token);
            profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
                IntegrationTestClient.JsonOptions, token);
            Assert.Contains(PermissionCatalog.CreatePost, profile!.Permissions);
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
        var post = new { title = "Test role authorization" };
        var roleModel = new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.CreatePost } };

        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/admin/roles", roleModel, token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/admin/roles",
            new { name = TestDataSeeder.RandomName(), permissions = new[] { "iam.admin" } }, token)).StatusCode);

        var response = await admin.PostAsJsonAsync("/api/admin/roles", roleModel, token);
        response.EnsureSuccessStatusCode();
        var role = await response.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token);
        Assert.NotNull(role);
        var assignment = $"/api/admin/roles/users/{user.Id}/{role.Id}";
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsync(assignment, null, token)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsync(assignment, null, token)).StatusCode);

        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
            IntegrationTestClient.JsonOptions, token);
        Assert.NotNull(profile);
        Assert.Equal(Role.User, profile.Role);
        Assert.Equal(new[] { PermissionCatalog.CreatePost }, profile.Permissions);

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.DeleteAsync("/api/Edit/Posts/12345678", token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/Admin/Users", token)).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync(assignment, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
    }
}
