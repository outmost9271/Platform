using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class CustomerSchema
{
    internal static async Task EnsureAsync(AppDbContext context)
    {
        await context.Database.ExecuteSqlRawAsync("""
            SELECT pg_advisory_xact_lock(1789402233);
            CREATE TABLE IF NOT EXISTS "Customers" (
                "Id" uuid NOT NULL CONSTRAINT "PK_Customers" PRIMARY KEY,
                "FullName" varchar(200) NOT NULL,
                "RegistrationStatus" varchar(32) NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL,
                CONSTRAINT "CK_Customers_FullName" CHECK (length(btrim("FullName")) > 0),
                CONSTRAINT "CK_Customers_RegistrationStatus" CHECK ("RegistrationStatus" IN
                    ('normal', 'cancelled', 'revoked', 'revoked_not_cancelled', 'abnormal', 'other_abnormal'))
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Customers_FullName" ON "Customers" ("FullName");
            CREATE INDEX IF NOT EXISTS "IX_Customers_CreatedAt_Id" ON "Customers" ("CreatedAt", "Id");
            """);
        await context.Database.ExecuteSqlRawAsync("""
            SELECT pg_advisory_xact_lock(1789402234);
            CREATE TABLE IF NOT EXISTS "CustomerAliases" (
                "CustomerId" uuid NOT NULL PRIMARY KEY REFERENCES "Customers" ("Id") ON DELETE CASCADE,
                "Name" varchar(100) NOT NULL,
                CONSTRAINT "CK_CustomerAliases_Name" CHECK (length(btrim("Name")) > 0)
            );
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                    AND table_name = 'Customers' AND column_name = 'ShortName') THEN
                    INSERT INTO "CustomerAliases" ("CustomerId", "Name")
                        SELECT "Id", btrim("ShortName") FROM "Customers" WHERE length(btrim("ShortName")) > 0
                        ON CONFLICT ("CustomerId") DO NOTHING;
                    ALTER TABLE "Customers" DROP COLUMN "ShortName";
                END IF;
            END $$;
            """);
    }
}
