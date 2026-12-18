using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class CustomerFollowUpSchema
{
    internal const string DateCheck = "\"Date\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string ContactCheck = "\"ContactId\" IS NULL OR (\"ContactName\" IS NOT NULL AND length(btrim(\"ContactName\")) > 0)";
    internal const string MethodCheck = "\"Method\" IN ('phone', 'wechat', 'visit', 'other')";
    internal const string ContentCheck = "\"Content\" ~ '[^[:space:]]'";
    internal const string TargetsCheck = """
        cardinality("TargetIds") = cardinality("TargetNames")
        AND array_position("TargetIds", NULL) IS NULL
        AND array_position("TargetIds", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("TargetNames", NULL) IS NULL AND array_position("TargetNames", '') IS NULL
        AND CASE WHEN "FollowUpType" IS NULL THEN cardinality("TargetIds") = 0
            ELSE "ContactId" IS NULL AND "ContactName" IS NULL AND "Method" IS NULL
                AND ("FollowUpType" = 'opportunitySource'
                    OR ("FollowUpType" = 'keyContactBreakthrough' AND cardinality("TargetIds") > 0))
            END
        """;

    private const string Schema = $"""
        SELECT pg_advisory_xact_lock(1789402241);
        CREATE UNIQUE INDEX IF NOT EXISTS "AK_CustomerContacts_Id_CustomerId" ON "CustomerContacts" ("Id", "CustomerId");
        CREATE TABLE IF NOT EXISTS "CustomerFollowUps" (
            "Id" uuid NOT NULL CONSTRAINT "PK_CustomerFollowUps" PRIMARY KEY,
            "CustomerId" uuid NOT NULL CONSTRAINT "FK_CustomerFollowUps_Customers_CustomerId" REFERENCES "Customers" ("Id") ON DELETE CASCADE,
            "Date" date NOT NULL,
            "ContactId" uuid NULL,
            "ContactName" varchar(100) NULL,
            "Method" varchar(16) NULL,
            "Content" varchar(4000) NOT NULL,
            "NextPlan" varchar(4000) NULL,
            "AuthorId" uuid NOT NULL,
            "AuthorName" varchar(128) NOT NULL,
            "CreatedAt" timestamptz NOT NULL,
            CONSTRAINT "CK_CustomerFollowUps_Date" CHECK ({DateCheck}),
            CONSTRAINT "CK_CustomerFollowUps_Contact" CHECK ({ContactCheck}),
            CONSTRAINT "CK_CustomerFollowUps_Method" CHECK ({MethodCheck}),
            CONSTRAINT "CK_CustomerFollowUps_Content" CHECK ({ContentCheck})
        );
        ALTER TABLE "CustomerFollowUps"
            ADD COLUMN IF NOT EXISTS "FollowUpType" varchar(32) NULL,
            ADD COLUMN IF NOT EXISTS "TargetIds" uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
            ADD COLUMN IF NOT EXISTS "TargetNames" text[] NOT NULL DEFAULT ARRAY[]::text[];
        CREATE INDEX IF NOT EXISTS "IX_CustomerFollowUps_CustomerId_Date_CreatedAt_Id"
            ON "CustomerFollowUps" ("CustomerId", "Date" DESC, "CreatedAt" DESC, "Id" DESC);
        CREATE INDEX IF NOT EXISTS "IX_CustomerFollowUps_ContactId_CustomerId" ON "CustomerFollowUps" ("ContactId", "CustomerId");
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerFollowUps"'::regclass
                AND conname = 'CK_CustomerFollowUps_Targets') THEN
                ALTER TABLE "CustomerFollowUps" ADD CONSTRAINT "CK_CustomerFollowUps_Targets" CHECK ({TargetsCheck});
            END IF;
            -- EF cannot express a column list for SET NULL. Keep the FK for legacy entries.
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CustomerFollowUps"'::regclass
                AND conname = 'FK_CustomerFollowUps_Contact') THEN
                ALTER TABLE "CustomerFollowUps" ADD CONSTRAINT "FK_CustomerFollowUps_Contact"
                    FOREIGN KEY ("ContactId", "CustomerId") REFERENCES "CustomerContacts" ("Id", "CustomerId")
                    ON DELETE SET NULL ("ContactId");
            END IF;
        END $$;
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
