using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Data;
using Platform.Web.Models.Internal;
using Platform.Web.Models.Request.Account;
using Platform.Web.Shared;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class AccountWorkflowTests(WebApplicationTestFactory factory)
{
    private async Task<HttpResponseMessage> Login(string userName, string password)
    {
        using var client = factory.CreateClient();
        return await client.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = userName, Password = password }, IntegrationTestClient.JsonOptions,
            TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task Register_RejectsExistingConfirmedAccount()
    {
        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "P@ssw0rd!123", token: TestContext.Current.CancellationToken);
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/Account/Register", new RegisterModel
        {
            UserName = seeded.UserName,
            Email = seeded.Email,
            Password = "New@12345"
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RegistrationPolicy_RejectsDisabledAndMismatchedDomain()
    {
        using var client = factory.CreateClient();
        try
        {
            await TestConfiguration.SaveAccountPolicyAsync(factory, new AccountPolicy { AllowRegister = false });
            var disabled = await client.PostAsJsonAsync("/api/Account/Register", new RegisterModel
            {
                UserName = TestDataSeeder.RandomName(), Email = $"{TestDataSeeder.RandomName()}@example.local",
                Password = "P@ssw0rd!123"
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, disabled.StatusCode);

            await TestConfiguration.SaveAccountPolicyAsync(factory,
                new AccountPolicy { EmailDomainList = "company.local" });
            var mismatch = await client.PostAsJsonAsync("/api/Account/Register", new RegisterModel
            {
                UserName = TestDataSeeder.RandomName(), Email = $"{TestDataSeeder.RandomName()}@example.local",
                Password = "P@ssw0rd!123"
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, mismatch.StatusCode);

            var userName = TestDataSeeder.RandomName();
            var accepted = await client.PostAsJsonAsync("/api/Account/Register", new RegisterModel
            {
                UserName = userName, Email = $"{userName}@company.local", Password = "P@ssw0rd!123"
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
            var payload = await accepted.Content.ReadJsonAsync<RequestResponse<RegisterStatus>>();
            Assert.Equal(RegisterStatus.LoggedIn, payload!.Data);
        }
        finally
        {
            await TestConfiguration.ResetAsync(factory);
        }
    }

    [Fact]
    public async Task EmailConfirmation_RegisterVerifyAndLogin()
    {
        var userName = TestDataSeeder.RandomName();
        var email = $"{userName}@example.local";
        try
        {
            await TestConfiguration.SaveAccountPolicyAsync(factory,
                new AccountPolicy { ActiveOnRegister = false, EmailConfirmationRequired = true });
            using var client = factory.CreateClient();
            var register = await client.PostAsJsonAsync("/api/Account/Register", new RegisterModel
            {
                UserName = userName, Email = email, Password = "P@ssw0rd!123"
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, register.StatusCode);
            var payload = await register.Content.ReadJsonAsync<RequestResponse<RegisterStatus>>();
            Assert.Equal(RegisterStatus.EmailConfirmationRequired, payload!.Data);

            var rejected = await Login(userName, "P@ssw0rd!123");
            Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);

            using var scope = factory.Services.CreateScope();
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
            var user = await userManager.FindByEmailAsync(email);
            Assert.NotNull(user);
            Assert.False(user.EmailConfirmed);
            var token = await userManager.GenerateEmailConfirmationTokenAsync(user);

            var verify = await client.PostAsJsonAsync("/api/Account/Verify", new AccountVerifyModel
            {
                Email = Codec.Base64.Encode(email), Token = Codec.Base64.Encode(token)
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, verify.StatusCode);
            using (var verifyScope = factory.Services.CreateScope())
            {
                var verifyManager = verifyScope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
                Assert.True((await verifyManager.FindByEmailAsync(email))!.EmailConfirmed);
            }

            var accepted = await Login(email, "P@ssw0rd!123");
            Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        }
        finally
        {
            await TestConfiguration.ResetAsync(factory);
        }
    }

    [Fact]
    public async Task RecoveryAndPasswordReset_WorksWithRealToken()
    {
        var seeded = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "Old@12345", token: TestContext.Current.CancellationToken);
        try
        {
            await TestConfiguration.SaveAccountPolicyAsync(factory,
                new AccountPolicy { EmailConfirmationRequired = true });
            using var client = factory.CreateClient();
            var recovery = await client.PostAsJsonAsync("/api/Account/Recovery",
                new RecoveryModel { Email = seeded.Email }, IntegrationTestClient.JsonOptions,
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, recovery.StatusCode);

            using var scope = factory.Services.CreateScope();
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
            var user = await userManager.FindByEmailAsync(seeded.Email);
            var token = await userManager.GeneratePasswordResetTokenAsync(user!);
            const string newPassword = "New@12345";
            var reset = await client.PostAsJsonAsync("/api/Account/PasswordReset", new PasswordResetModel
            {
                Email = Codec.Base64.Encode(seeded.Email),
                RToken = Codec.Base64.Encode(token),
                Password = newPassword
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, reset.StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await Login(seeded.UserName, newPassword)).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(seeded.UserName, seeded.Password)).StatusCode);

            var missing = await client.PostAsJsonAsync("/api/Account/Recovery",
                new RecoveryModel { Email = "missing@example.local" }, IntegrationTestClient.JsonOptions,
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
        finally
        {
            await TestConfiguration.ResetAsync(factory);
        }
    }

    [Fact]
    public async Task ChangePassword_EnforcesCurrentPassword()
    {
        const string oldPassword = "Old@12345";
        const string newPassword = "New@12345";
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User, oldPassword);

        var wrong = await client.PutAsJsonAsync("/api/Account/ChangePassword", new PasswordChangeModel
        {
            Old = "Wrong@123", New = newPassword
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        var changed = await client.PutAsJsonAsync("/api/Account/ChangePassword", new PasswordChangeModel
        {
            Old = oldPassword, New = newPassword
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(user.UserName, newPassword)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(user.UserName, oldPassword)).StatusCode);
    }

    [Fact]
    public async Task ChangeEmail_WithConfirmation_WorksAndRejectsDuplicate()
    {
        var (client, user, password) = await IntegrationTestClient.CreateUserClientAsync(factory);
        var other = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "Other@12345", token: TestContext.Current.CancellationToken);
        try
        {
            await TestConfiguration.SaveAccountPolicyAsync(factory,
                new AccountPolicy { EmailConfirmationRequired = true });

            var duplicate = await client.PutAsJsonAsync("/api/Account/ChangeEmail",
                new MailChangeModel { NewMail = other.Email }, IntegrationTestClient.JsonOptions,
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);

            var newEmail = $"{TestDataSeeder.RandomName()}@example.local";
            var changed = await client.PutAsJsonAsync("/api/Account/ChangeEmail",
                new MailChangeModel { NewMail = newEmail }, IntegrationTestClient.JsonOptions,
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
            var payload = await changed.Content.ReadJsonAsync<RequestResponse<bool>>();
            Assert.True(payload!.Data);

            using var scope = factory.Services.CreateScope();
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
            var entity = await userManager.FindByIdAsync(user.Id.ToString());
            var token = await userManager.GenerateChangeEmailTokenAsync(entity!, newEmail);
            var confirm = await client.PostAsJsonAsync("/api/Account/MailChangeConfirm", new AccountVerifyModel
            {
                Email = Codec.Base64.Encode(newEmail), Token = Codec.Base64.Encode(token)
            }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, confirm.StatusCode);
            using (var confirmScope = factory.Services.CreateScope())
            {
                var confirmManager = confirmScope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
                Assert.Equal(newEmail, (await confirmManager.FindByIdAsync(user.Id.ToString()))!.Email);
            }

            Assert.Equal(HttpStatusCode.OK, (await Login(newEmail, password)).StatusCode);
        }
        finally
        {
            await TestConfiguration.ResetAsync(factory);
        }
    }

    [Fact]
    public async Task UpdateProfileAndAvatar_WorksAndValidatesFiles()
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory);
        var newName = TestDataSeeder.RandomName();
        var update = await client.PutAsJsonAsync("/api/Account/Update", new ProfileUpdateModel
        {
            UserName = newName,
            Bio = "CRM profile",
            RealName = "CRM User",
            Phone = "10086"
        }, IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile",
            IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
        Assert.Equal(newName, profile!.UserName);
        Assert.Equal("CRM profile", profile.Bio);
        Assert.Equal("CRM User", profile.RealName);
        Assert.Equal("10086", profile.Phone);

        using var avatar = TestFiles.CreatePngUpload(formName: "file");
        var avatarResponse = await client.PutAsync("/api/Account/Avatar", avatar,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, avatarResponse.StatusCode);
        var avatarUrl = await avatarResponse.Content.ReadJsonAsync<string>();
        var asset = await client.GetAsync(avatarUrl, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);

        using var empty = TestFiles.CreateUpload([], "empty.png", "image/png", "file");
        var emptyResponse = await client.PutAsync("/api/Account/Avatar", empty,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, emptyResponse.StatusCode);

        using var invalid = TestFiles.CreateUpload("not-image"u8.ToArray(), "invalid.png", "image/png", "file");
        var invalidResponse = await client.PutAsync("/api/Account/Avatar", invalid,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);

        using var large = TestFiles.CreateUpload(new byte[3 * 1024 * 1024 + 1], "large.png", "image/png", "file");
        var largeResponse = await client.PutAsync("/api/Account/Avatar", large,
            TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, largeResponse.StatusCode);
    }

    [Fact]
    public async Task Login_RejectsDisabledUserAndWrongPasswordButAcceptsEmail()
    {
        var disabled = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "Disabled@123", token: TestContext.Current.CancellationToken);
        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var account = await userManager.FindByIdAsync(disabled.Id.ToString());
        Assert.NotNull(account);
        account.IsDisabled = true;
        Assert.True((await userManager.UpdateAsync(account)).Succeeded);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(disabled.UserName, disabled.Password)).StatusCode);

        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(),
            "User@12345", token: TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(user.UserName, "Wrong@123")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(user.Email, user.Password)).StatusCode);
    }

    [Fact]
    public async Task Logout_RevokesCurrentCookie()
    {
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var response = await client.PostAsync("/api/Account/LogOut", null, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var profile = await client.GetAsync("/api/Account/Profile", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, profile.StatusCode);
    }
}
