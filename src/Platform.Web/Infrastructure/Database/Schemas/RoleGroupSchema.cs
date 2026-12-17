using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class RoleGroupSchema
{
    internal static async Task EnsureAsync(AppDbContext context)
    {
        // Add the role hierarchy without changing existing roles or assignments.
        await context.Database.ExecuteSqlRawAsync("""
            SELECT pg_advisory_xact_lock(1789402231);
            CREATE TABLE IF NOT EXISTS "RoleGroups" (
                "Id" uuid PRIMARY KEY,
                "ParentId" uuid REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT,
                "Name" text NOT NULL,
                CONSTRAINT "CK_RoleGroups_Root" CHECK (("Id" = '00000000-0000-0000-0000-000000000002') = ("ParentId" IS NULL))
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_RoleGroups_ParentId_Name" ON "RoleGroups" ("ParentId", "Name");
            CREATE TABLE IF NOT EXISTS "UserRoleGroupGrants" (
                "UserId" uuid NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
                "GroupId" uuid NOT NULL REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT,
                PRIMARY KEY ("UserId", "GroupId")
            );
            CREATE INDEX IF NOT EXISTS "IX_UserRoleGroupGrants_GroupId" ON "UserRoleGroupGrants" ("GroupId");
            ALTER TABLE "AspNetRoles" ADD COLUMN IF NOT EXISTS "GroupId" uuid REFERENCES "RoleGroups" ("Id") ON DELETE RESTRICT;
            CREATE INDEX IF NOT EXISTS "IX_AspNetRoles_GroupId" ON "AspNetRoles" ("GroupId");
            INSERT INTO "RoleGroups" ("Id", "Name") VALUES ('00000000-0000-0000-0000-000000000002', '角色总组')
                ON CONFLICT ("Id") DO NOTHING;
            DO $upgrade$
            BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                    AND table_name = 'AspNetRoles' AND column_name = 'GroupId' AND column_default IS NULL) THEN
                    -- On the old schema NULL meant the root, not an unassigned role.
                    UPDATE "AspNetRoles" SET "GroupId" = '00000000-0000-0000-0000-000000000002' WHERE "GroupId" IS NULL;
                    UPDATE "RoleGroups" SET "Name" = '角色总组'
                        WHERE "Id" = '00000000-0000-0000-0000-000000000002' AND "Name" = '全部角色';
                    ALTER TABLE "AspNetRoles" ALTER COLUMN "GroupId" SET DEFAULT '00000000-0000-0000-0000-000000000002';
                END IF;
            END $upgrade$;
            """);
    }
}
