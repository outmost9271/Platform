using Microsoft.AspNetCore.Identity;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Infrastructure.Database.Initialization;

internal static class AdministratorInitializer
{
    internal static async Task EnsureAsync(UserManager<UserInfo> userManager, string? password)
    {
        var admin = await userManager.FindByNameAsync(UserInfo.BuiltInAdministratorName);
        var legacy = await userManager.FindByNameAsync("admin");
        if (admin is not null && (admin.Role != Role.Admin || legacy?.Role == Role.Admin))
            throw new InvalidOperationException("The reserved built-in administrator username is already in use.");

        admin ??= legacy?.Role == Role.Admin ? legacy : null;
        IdentityResult result;
        if (admin is not null)
        {
            if (admin.UserName == UserInfo.BuiltInAdministratorName &&
                admin.RealName == UserInfo.BuiltInAdministratorRealName && admin.AvatarHash is null)
                return;

            admin.RealName = UserInfo.BuiltInAdministratorRealName;
            admin.AvatarHash = null;
            // Rename the old account in place, preserving its ID, password and relationships.
            result = admin.UserName == UserInfo.BuiltInAdministratorName
                ? await userManager.UpdateAsync(admin)
                : await userManager.SetUserNameAsync(admin, UserInfo.BuiltInAdministratorName);
        }
        else
        {
            if (password is null) return;
            result = await userManager.CreateAsync(new UserInfo
            {
                UserName = UserInfo.BuiltInAdministratorName,
                RealName = UserInfo.BuiltInAdministratorRealName,
                Email = "xiaoshae@example.invalid",
                Role = Role.Admin,
                EmailConfirmed = true,
                RegisterTimeUtc = DateTimeOffset.UtcNow
            }, password);
        }

        if (!result.Succeeded)
            throw new InvalidOperationException(StaticLocalizer[nameof(Resources.Program.Init_AdminCreationFailed),
                string.Join("; ", result.Errors.Select(error => error.Description))]);
    }
}
