using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class SalesProjectSchema
{
    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync("""
        SELECT pg_advisory_xact_lock(1789402237);
        CREATE TABLE IF NOT EXISTS "SalesLeads" (
            "Id" uuid PRIMARY KEY,
            "Code" varchar(40) NOT NULL,
            "Name" varchar(200) NOT NULL,
            "CustomerId" uuid NOT NULL REFERENCES "Customers"("Id") ON DELETE RESTRICT,
            "OwnerId" uuid NOT NULL REFERENCES "AspNetUsers"("Id") ON DELETE RESTRICT,
            "Requirement" varchar(4000) NOT NULL,
            "Budget" varchar(2000) NOT NULL,
            "ExpectedDate" date NOT NULL,
            "CreatedAt" timestamptz NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesLeads_Code" ON "SalesLeads"("Code");
        CREATE TABLE IF NOT EXISTS "SalesProjects" (
            "Id" uuid PRIMARY KEY,
            "Code" varchar(40) NOT NULL,
            "Name" varchar(200) NOT NULL,
            "CustomerId" uuid NOT NULL REFERENCES "Customers"("Id") ON DELETE RESTRICT,
            "OwnerId" uuid NOT NULL REFERENCES "AspNetUsers"("Id") ON DELETE RESTRICT,
            "LeadId" uuid NULL REFERENCES "SalesLeads"("Id") ON DELETE RESTRICT,
            "Stage" integer NOT NULL,
            "Result" varchar(16) NOT NULL,
            "ExpectedDate" date NULL,
            "CompletedDate" date NULL,
            "CreatedAt" timestamptz NOT NULL,
            "UpdatedAt" timestamptz NOT NULL,
            "Version" bigint NOT NULL,
            "Content" text NOT NULL,
            CONSTRAINT "CK_SalesProjects_State" CHECK (
                ("Stage" BETWEEN 1 AND 5 AND "Result" = 'open' AND "CompletedDate" IS NULL)
                OR ("Stage" = 6 AND "Result" IN ('won','lost','invalid') AND "CompletedDate" IS NOT NULL))
        );
        ALTER TABLE "SalesProjects"
            ADD COLUMN IF NOT EXISTS "ContactId" uuid NULL,
            ADD COLUMN IF NOT EXISTS "ContactName" varchar(100) NULL,
            ADD COLUMN IF NOT EXISTS "OpportunityAmount" numeric(12,2) NOT NULL DEFAULT 0,
            ALTER COLUMN "ExpectedDate" DROP NOT NULL;
        -- EnsureCreated already creates the decimal column on a fresh database.
        ALTER TABLE "SalesProjects" ALTER COLUMN "OpportunityAmount" SET DEFAULT 0;
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_OpportunityAmount') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_OpportunityAmount"
                    CHECK ("OpportunityAmount" BETWEEN 0 AND 9999999999.99);
            END IF;
        END $$;
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesProjects_Code" ON "SalesProjects"("Code");
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesProjects_LeadId" ON "SalesProjects"("LeadId");
        CREATE INDEX IF NOT EXISTS "IX_SalesProjects_OwnerId_UpdatedAt" ON "SalesProjects"("OwnerId", "UpdatedAt");
        CREATE TABLE IF NOT EXISTS "SalesApprovalConfigurations" (
            "Id" integer PRIMARY KEY, "Version" bigint NOT NULL, "Content" text NOT NULL
        );
        INSERT INTO "SalesApprovalConfigurations" ("Id", "Version", "Content") VALUES (1, 1, '[]') ON CONFLICT DO NOTHING;
        """);
}
