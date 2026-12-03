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
