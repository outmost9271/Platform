using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Utils;

public static class PermissionCatalog
{
    public const string CreatePost = "posts.create";
    public const string UpdatePost = "posts.update";
    public const string DeletePost = "posts.delete";

    internal const string ClaimType = "yiixcrm.permission";
    public static IReadOnlyList<string> Codes { get; } = Array.AsReadOnly(new[] { CreatePost, UpdatePost, DeletePost });

    public static bool Contains(string code) => Codes.Contains(code, StringComparer.Ordinal);

    internal static IQueryable<string> GrantedCodes(AppDbContext context, Guid userId) =>
        from membership in context.UserRoles
        join claim in context.RoleClaims on membership.RoleId equals claim.RoleId
        where membership.UserId == userId && claim.ClaimType == ClaimType && claim.ClaimValue != null
        select claim.ClaimValue!;

    internal static Task<bool> HasGrantAsync(AppDbContext context, Guid userId, string code, CancellationToken token) =>
        Contains(code) ? GrantedCodes(context, userId).AnyAsync(value => value == code, token) : Task.FromResult(false);
}
