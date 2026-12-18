using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class SalesProjectSchema
{
    internal const string StagePathCheck = "NOT \"IsSimplified\" OR \"Stage\" IN (1, 4, 6)";
    internal const string ProjectStatusCheck = "\"ProjectStatus\" IN ('committed', 'sprint', 'highRisk')";
    internal const string ProjectTypeCheck = "\"ProjectType\" IN ('initialContact', 'under100k', 'renewal')";
    internal const string ExpectedSigningDateCheck = "\"ExpectedSigningDate\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";

    private const string Schema = $"""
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
            ADD COLUMN IF NOT EXISTS "IsSimplified" boolean NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS "ProjectStatus" varchar(16) NULL,
            ADD COLUMN IF NOT EXISTS "ProjectType" varchar(16) NULL,
            ADD COLUMN IF NOT EXISTS "ExpectedSigningDate" date NULL,
            DROP COLUMN IF EXISTS "ExpectedDate";
        -- Zero only backfills pre-amount rows. Keep historical cents but require amounts on new writes.
        ALTER TABLE "SalesProjects" ALTER COLUMN "OpportunityAmount" DROP DEFAULT;
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_OpportunityAmount') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_OpportunityAmount"
                    CHECK ("OpportunityAmount" BETWEEN 0 AND 9999999999.99);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_StagePath') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_StagePath" CHECK ({StagePathCheck});
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_ProjectStatus') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_ProjectStatus" CHECK ({ProjectStatusCheck});
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_ProjectType') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_ProjectType" CHECK ({ProjectTypeCheck});
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SalesProjects"'::regclass AND conname = 'CK_SalesProjects_ExpectedSigningDate') THEN
                ALTER TABLE "SalesProjects" ADD CONSTRAINT "CK_SalesProjects_ExpectedSigningDate" CHECK ({ExpectedSigningDateCheck});
            END IF;
        END $$;
        -- Before the approval gate moved, bidding projects could still be awaiting a quote.
        -- Keep the active review and all saved stage data. Moving to stage 4 makes this idempotent.
        UPDATE "SalesProjects"
        SET "Stage" = 4, "Version" = "Version" + 1, "UpdatedAt" = CURRENT_TIMESTAMP,
            "Content" = jsonb_set("Content"::jsonb, ARRAY['events'],
                COALESCE("Content"::jsonb->'events', '[]'::jsonb) || jsonb_build_object(
                    'time', CURRENT_TIMESTAMP, 'userId', '00000000-0000-0000-0000-000000000000', 'userName', '系统',
                    'type', 'stageMigration', 'description', '报价审批移至引导采购，项目由制定投标策略转回引导采购，已保存的资料与审批进度保留。'))::text
        WHERE "Stage" = 5 AND "Result" = 'open'
          AND ("Content"::jsonb->'quotes'->-1->>'status') IS DISTINCT FROM 'approved';
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesProjects_Code" ON "SalesProjects"("Code");
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesProjects_LeadId" ON "SalesProjects"("LeadId");
        CREATE INDEX IF NOT EXISTS "IX_SalesProjects_OwnerId_UpdatedAt" ON "SalesProjects"("OwnerId", "UpdatedAt");
        CREATE TABLE IF NOT EXISTS "SalesApprovalConfigurations" (
            "Id" integer PRIMARY KEY, "Version" bigint NOT NULL, "Content" text NOT NULL
        );
        INSERT INTO "SalesApprovalConfigurations" ("Id", "Version", "Content") VALUES (1, 1, '[]') ON CONFLICT DO NOTHING;
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);

    // Version zero is represented by the absence of a row, never by a backfill or a cleared analysis.
    internal const string AnalysisVersionCheck = "\"Version\" > 0";
    private const string AnalysisSchema = $"""
        SELECT pg_advisory_xact_lock(1789402242);
        CREATE TABLE IF NOT EXISTS "SalesProjectAnalyses" (
            "ProjectId" uuid PRIMARY KEY REFERENCES "SalesProjects"("Id") ON DELETE CASCADE,
            "Version" bigint NOT NULL CONSTRAINT "CK_SalesProjectAnalyses_Version" CHECK ({AnalysisVersionCheck}),
            "Content" text NOT NULL
        );
        """;

    public static Task EnsureAnalysisAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(AnalysisSchema);
}
