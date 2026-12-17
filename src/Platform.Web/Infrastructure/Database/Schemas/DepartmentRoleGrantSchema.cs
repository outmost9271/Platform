using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class DepartmentRoleGrantSchema
{
    internal static async Task EnsureAsync(AppDbContext context)
    {
        await context.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "DepartmentRoleGrants" (
                "DepartmentId" uuid NOT NULL REFERENCES "Departments" ("Id") ON DELETE CASCADE,
                "RoleId" uuid NOT NULL REFERENCES "AspNetRoles" ("Id") ON DELETE CASCADE,
                PRIMARY KEY ("DepartmentId", "RoleId")
            );
            CREATE INDEX IF NOT EXISTS "IX_DepartmentRoleGrants_RoleId" ON "DepartmentRoleGrants" ("RoleId");
            """);
    }
}
