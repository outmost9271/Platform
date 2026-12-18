using Microsoft.AspNetCore.Identity;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Infrastructure.Database.Initialization;

internal static class AdministratorInitializer
{
    internal static async Task EnsureAsync(UserManager<UserInfo> userManager, string? password)
    {
        var admin = await userManager.FindByNameAsync(UserInfo.BuiltInAdministratorName);
        if (admin is not null && admin.Role != Role.Admin)
            throw new InvalidOperationException("The reserved built-in administrator username is already in use.");

        if (admin is not null || password is null) return;

        var result = await userManager.CreateAsync(new UserInfo
        {
            UserName = UserInfo.BuiltInAdministratorName,
            RealName = UserInfo.BuiltInAdministratorRealName,
            Email = "xiaoshae@example.invalid",
            Role = Role.Admin,
            EmailConfirmed = true,
            RegisterTimeUtc = DateTimeOffset.UtcNow
        }, password);

        if (!result.Succeeded)
            throw new InvalidOperationException(StaticLocalizer[nameof(Resources.Program.Init_AdminCreationFailed),
                string.Join("; ", result.Errors.Select(error => error.Description))]);
    }
}
