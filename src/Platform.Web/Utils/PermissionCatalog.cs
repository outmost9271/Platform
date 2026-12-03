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

    internal static IQueryable<Guid> DepartmentRoleIds(AppDbContext context, Guid? departmentId = null, Guid? userId = null)
    {
        // Keep the hierarchy and grants in the same query snapshot; UNION also stops a malformed cycle.
        var ancestry = context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM (
                WITH RECURSIVE ancestry AS (
                    SELECT "Id", "ParentId" FROM "Departments"
                    WHERE "Id" = COALESCE(CAST({departmentId} AS uuid),
                        (SELECT "PrimaryDepartmentId" FROM "AspNetUsers" WHERE "Id" = CAST({userId} AS uuid)))
                    UNION
                    SELECT parent."Id", parent."ParentId" FROM "Departments" parent
                    JOIN ancestry child ON parent."Id" = child."ParentId"
                )
                SELECT "Id" FROM ancestry
            ) AS department_ancestry
            """);
        var grants = context.DepartmentRoleGrants.Where(grant => ancestry.Contains(grant.DepartmentId));
        if (departmentId is Guid id) grants = grants.Where(grant => grant.DepartmentId != id);
        return grants.Select(grant => grant.RoleId);
    }

    internal static IQueryable<string> GrantedCodes(AppDbContext context, Guid userId)
    {
        var roleIds = context.UserRoles.Where(grant => grant.UserId == userId).Select(grant => grant.RoleId)
            .Union(DepartmentRoleIds(context, userId: userId));
        return context.RoleClaims.Where(claim => roleIds.Contains(claim.RoleId) && claim.ClaimType == ClaimType &&
            claim.ClaimValue != null).Select(claim => claim.ClaimValue!);
    }

    internal static Task<bool> HasGrantAsync(AppDbContext context, Guid userId, string code, CancellationToken token) =>
        Contains(code) ? GrantedCodes(context, userId).AnyAsync(value => value == code, token) : Task.FromResult(false);
}
