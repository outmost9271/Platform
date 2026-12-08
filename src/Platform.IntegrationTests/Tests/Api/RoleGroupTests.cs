using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Controllers;
using Platform.Web.Models.Data;
using Platform.Web.Utils;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class RoleGroupTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task GroupGrantsIncludeDescendantsAndRecalculateAfterMovingRoles()
    {
        var token = TestContext.Current.CancellationToken;
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        const string groups = "/api/admin/role-groups";
        const string roles = "/api/admin/roles";

        async Task<T> Create<T>(string url, object body) where T : class
        {
            using var response = await admin.PostAsJsonAsync(url, body, token);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<T>(cancellationToken: token))!;
        }

        var root = Assert.Single((await admin.GetFromJsonAsync<RoleGroup[]>(groups, token))!, group => group.ParentId is null);
        var parent = await Create<RoleGroup>(groups, new { name = TestDataSeeder.RandomName() });
        var leaf = await Create<RoleGroup>(groups, new { name = TestDataSeeder.RandomName(), parentId = parent.Id });
        var destination = await Create<RoleGroup>(groups, new { name = TestDataSeeder.RandomName() });
        var roleName = TestDataSeeder.RandomName();
        var permissions = new[] { PermissionCatalog.CreatePost };
        var role = await Create<BusinessRoleModel>(roles, new { name = roleName, permissions, groupId = leaf.Id });
        var groupGrant = $"{groups}/users/{user.Id}/{parent.Id}";
        var directGrant = $"{roles}/users/{user.Id}/{role.Id}";
        var post = new { title = $"Group permission {roleName}" };
        Assert.Equal(leaf.Id, role.GroupId);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync($"{groups}/{root.Id}", token)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"{groups}/{leaf.Id}", token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync($"{groups}/{parent.Id}",
            new { parent.Name, parentId = leaf.Id }, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync(groupGrant, null, token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);

        (await admin.PutAsync(groupGrant, null, token)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"{groups}/{parent.Id}", token)).StatusCode);
        var assignment = await admin.GetFromJsonAsync<RoleAssignmentModel>($"{roles}/users/{user.Id}/assignment", token);
        Assert.Contains(parent.Id, assignment!.Groups!);
        Assert.Contains(role.Id, assignment.Inherited);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);

        (await admin.PutAsJsonAsync($"{roles}/{role.Id}", new { name = roleName, permissions, groupId = destination.Id }, token))
            .EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        var destinationGrant = $"{groups}/users/{user.Id}/{destination.Id}";
        (await admin.PutAsync(destinationGrant, null, token)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        using var unassigned = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
            new { name = roleName, permissions, groupId = (Guid?)null }, token);
        unassigned.EnsureSuccessStatusCode();
        Assert.Null((await unassigned.Content.ReadFromJsonAsync<BusinessRoleModel>(cancellationToken: token))!.GroupId);
        var allRoles = await admin.GetFromJsonAsync<BusinessRoleModel[]>(roles, token);
        Assert.Null(Assert.Single(allRoles!, item => item.Id == role.Id).GroupId);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        (await admin.PutAsync(directGrant, null, token)).EnsureSuccessStatusCode();
        (await admin.DeleteAsync(destinationGrant, token)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
        (await admin.DeleteAsync(directGrant, token)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/Edit/Posts", post, token)).StatusCode);
    }
}
