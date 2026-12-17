using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

namespace Platform.IntegrationTests.Base;

public static class TestDataSeeder
{
    public static async Task<SeededUser> CreateUserAsync(IServiceProvider services, string userName,
        string password, string? email = null, Role role = Role.User, CancellationToken token = default)
    {
        using var scope = services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();

        var normalizedUserName = NormalizeUserName(userName);
        var normalizedEmail = string.IsNullOrWhiteSpace(email)
            ? $"{normalizedUserName}@example.local"
            : email;

        var user = await userManager.Users.IgnoreQueryFilters()
            .FirstOrDefaultAsync(u => u.UserName == normalizedUserName, token);

        if (user is null)
        {
            user = new UserInfo
            {
                UserName = normalizedUserName,
                Email = normalizedEmail,
                EmailConfirmed = true,
                Role = role
            };

            var result = await userManager.CreateAsync(user, password);
            if (!result.Succeeded)
                throw new InvalidOperationException($"Failed to create user {normalizedUserName}: " +
                                                    string.Join(", ", result.Errors.Select(e => e.Description)));
        }
        else
        {
            user.UserName = normalizedUserName;
            user.Email = normalizedEmail;
            user.EmailConfirmed = true;
            user.Role = role;
            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded)
                throw new InvalidOperationException($"Failed to update user {normalizedUserName}: " +
                                                    string.Join(", ", updateResult.Errors.Select(e => e.Description)));
        }

        return new SeededUser(user.Id, user.UserName, user.Email!, password, role);
    }

    public static string RandomName(int length = 15)
    {
        if (length is < 1 or > 32)
            throw new ArgumentOutOfRangeException(nameof(length));

        return Guid.NewGuid().ToString("N")[..length];
    }

    private static string NormalizeUserName(string? userName)
    {
        var trimmed = (userName ?? string.Empty).Trim();

        if (trimmed.Length > Limits.MaxUserNameLength)
            trimmed = trimmed[..Limits.MaxUserNameLength];

        if (trimmed.Length < Limits.MinUserNameLength)
            trimmed = trimmed.PadRight(Limits.MinUserNameLength, '0');

        return trimmed;
    }

    public record SeededUser(Guid Id, string UserName, string Email, string Password, Role Role);
}
