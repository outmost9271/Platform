using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Data;
using Platform.Web.Models.Request.Account;
using Platform.Web.Models.Request.Admin;
using Platform.Web.Utils;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class AdminUserManagementTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task Users_CanBeListedAndSearched()
    {
        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);

        var list = await client.GetFromJsonAsync<TestArrayResponse<UserInfoModel>>("/api/Admin/Users?count=500",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Contains(list!.Data, user => user.Id == seeded.Id);
        Assert.True(list.Total >= list.Length);

        var search = await client.PostAsync($"/api/Admin/Users/Search?hint={seeded.UserName}", null,
            TestContext.Current.CancellationToken);
        var results = await search.Content.ReadJsonAsync<TestArrayResponse<UserInfoModel>>();
        Assert.Contains(results!.Data, user => user.Id == seeded.Id);
    }

    [Fact]
    public async Task AddUsers_RejectsDuplicateWithoutChangingExistingAccount()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var userName = TestDataSeeder.RandomName();
        var model = new UserCreateModel
        {
            UserName = userName,
            Email = $"{userName}@example.local",
            Password = "First@123",
            RealName = "Initial"
        };

        var create = await client.PostAsJsonAsync("/api/Admin/Users", new[] { model },
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);

        model.Password = "Second@123";
        model.RealName = "Updated";
        var duplicate = await client.PostAsJsonAsync("/api/Admin/Users", new[] { model },
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);

        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var user = await userManager.FindByNameAsync(userName);
        Assert.NotNull(user);
        Assert.Equal("Initial", user!.RealName);
        Assert.True(await userManager.CheckPasswordAsync(user, "First@123"));
        Assert.False(await userManager.CheckPasswordAsync(user, model.Password));
    }

    [Fact]
    public async Task AddUsers_RollsBackBatchWhenOneUserIsInvalid()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var validName = TestDataSeeder.RandomName();
        var models = new[]
        {
            new UserCreateModel { UserName = validName, Email = $"{validName}@example.local", Password = "Valid@123" },
            new UserCreateModel
            {
                UserName = TestDataSeeder.RandomName(), Email = $"{TestDataSeeder.RandomName()}@example.local",
                Password = "x"
            }
        };

        var response = await client.PostAsJsonAsync("/api/Admin/Users", models,
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        Assert.Null(await userManager.FindByNameAsync(validName));
    }

    [Fact]
    public async Task UpdateUserInfo_ChangesProfileAndRole()
    {
        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var newName = TestDataSeeder.RandomName();
        var newEmail = $"{newName}@example.local";

        var response = await client.PutAsJsonAsync($"/api/Admin/Users/{seeded.Id}", new AdminUserInfoModel
        {
            UserName = newName,
            Email = newEmail,
            Bio = "Updated bio",
            RealName = "Updated name",
            Position = "Sales manager",
            Phone = "10086",
            Role = Role.Monitor
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var user = await userManager.FindByIdAsync(seeded.Id.ToString());
        Assert.NotNull(user);
        Assert.Equal(newName, user.UserName);
        Assert.Equal(newEmail, user.Email);
        Assert.Equal("Updated bio", user.Bio);
        Assert.Equal("Sales manager", user.Position);
        Assert.Equal(Role.Monitor, user.Role);
    }

    [Fact]
    public async Task ResetPassword_AllowsOnlyNewPassword()
    {
        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "Old@12345", token: TestContext.Current.CancellationToken);
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);

        var response = await client.DeleteAsync($"/api/Admin/Users/{seeded.Id}/Password",
            TestContext.Current.CancellationToken);
        var newPassword = await response.Content.ReadJsonAsync<string>();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(string.IsNullOrWhiteSpace(newPassword));

        using var loginClient = factory.CreateClient();
        var login = await loginClient.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = seeded.UserName, Password = newPassword },
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        using var oldClient = factory.CreateClient();
        var oldLogin = await oldClient.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = seeded.UserName, Password = seeded.Password },
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, oldLogin.StatusCode);
    }

    [Fact]
    public async Task DeleteUser_RejectsSelfDeletionAndDeletesOthers()
    {
        var (adminClient, admin, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var self = await adminClient.DeleteAsync($"/api/Admin/Users/{admin.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, self.StatusCode);

        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        var response = await adminClient.DeleteAsync($"/api/Admin/Users/{seeded.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var missing = await adminClient.DeleteAsync($"/api/Admin/Users/{seeded.Id}",
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task AdminEndpoints_RejectAnonymousAndRegularUsers()
    {
        using var anonymous = factory.CreateClient();
        var anonymousResponse = await anonymous.GetAsync("/api/Admin/Users", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        var (userClient, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var userResponse = await userClient.GetAsync("/api/Admin/Users", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, userResponse.StatusCode);

        var editResponse = await userClient.PostAsJsonAsync("/api/Edit/Posts", new { title = "Denied" },
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, editResponse.StatusCode);
    }
}
