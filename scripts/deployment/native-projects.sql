-- One-time upgrade after project-import.sql. Does not alter any historic batch or
-- insert business rows; preview and apply the projects-v2 scope after deployment.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "ImportedProjects" ADD COLUMN "NativeBaseline" text;
ALTER TABLE "SalesProjects"
    ADD COLUMN "SourceId" text,
    ADD COLUMN "SourceStage" text,
    ADD COLUMN "SourceStatus" text,
    ADD COLUMN "SourceType" text,
    ADD COLUMN "SourceIssue" text,
    ALTER COLUMN "OpportunityAmount" DROP NOT NULL,
    DROP CONSTRAINT "CK_SalesProjects_OpportunityAmount",
    DROP CONSTRAINT "CK_SalesProjects_Contacts",
    DROP CONSTRAINT "CK_SalesProjects_ProjectStatus",
    DROP CONSTRAINT "CK_SalesProjects_State",
    ADD CONSTRAINT "CK_SalesProjects_SourceId" CHECK ("SourceId" IS NULL OR length(btrim("SourceId")) > 0),
    ADD CONSTRAINT "CK_SalesProjects_OpportunityAmount" CHECK (
        ("OpportunityAmount" IS NULL AND "SourceId" IS NOT NULL) OR
        ("OpportunityAmount" IS NOT NULL AND "OpportunityAmount" BETWEEN 0.01 AND 9999999999.99 AND scale("OpportunityAmount") <= 2)),
    ADD CONSTRAINT "CK_SalesProjects_Contacts" CHECK (
        ("SourceId" IS NOT NULL OR cardinality("ContactIds") > 0)
        AND cardinality("ContactIds") = cardinality("ContactNames")
        AND array_position("ContactIds", NULL) IS NULL
        AND array_position("ContactIds", '00000000-0000-0000-0000-000000000000'::uuid) IS NULL
        AND array_position("ContactNames", NULL) IS NULL AND array_position("ContactNames", '') IS NULL),
    ADD CONSTRAINT "CK_SalesProjects_ProjectStatus" CHECK (
        "ProjectStatus" IN ('committed','sprint','highRisk') OR ("SourceId" IS NOT NULL AND "ProjectStatus" = 'unknown')),
    ADD CONSTRAINT "CK_SalesProjects_State" CHECK (
        ("Stage" BETWEEN 1 AND 6 AND "Result" = 'open' AND "CompletedDate" IS NULL)
        OR ("Stage" = 7 AND "Result" IN ('won','lost','invalid') AND ("CompletedDate" IS NOT NULL OR "SourceId" IS NOT NULL)));
CREATE UNIQUE INDEX "IX_SalesProjects_SourceId" ON "SalesProjects" ("SourceId") WHERE "SourceId" IS NOT NULL;
COMMIT;
