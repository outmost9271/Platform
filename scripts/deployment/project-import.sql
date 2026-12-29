-- Upgrade a directory-sync installation once, without rewriting any business rows.
-- New installations use AppDbContext.EnsureCreated instead.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "SalesProjects"
    DROP CONSTRAINT "CK_SalesProjects_OpportunityAmount",
    ADD CONSTRAINT "CK_SalesProjects_OpportunityAmount" CHECK ("OpportunityAmount" BETWEEN 0.01 AND 9999999999.99 AND scale("OpportunityAmount") <= 2),
    DROP CONSTRAINT "CK_SalesProjects_ProjectType",
    ADD CONSTRAINT "CK_SalesProjects_ProjectType" CHECK ("ProjectType" IN ('initialContact','other','under100k','renewal')),
    DROP CONSTRAINT "CK_SalesProjects_StagePath",
    ADD CONSTRAINT "CK_SalesProjects_StagePath" CHECK ("ProjectType" IN ('initialContact','other') OR "Stage" IN (1,4,6,7));
ALTER TABLE "DirectorySyncRuns" ADD COLUMN "OwnerSet" text;
CREATE TABLE "ImportedProjects" (
    "Id" uuid PRIMARY KEY, "Tenant" text NOT NULL, "SourceId" text NOT NULL, "SourceOwnerId" text NOT NULL,
    "OwnerId" uuid NOT NULL, "CustomerId" uuid, "ChannelId" uuid, "Name" text NOT NULL,
    "CustomerName" text, "ChannelName" text, "Stage" text, "OpportunityAmount" numeric,
    "Active" boolean NOT NULL, "Issue" text NOT NULL, "UpdatedAt" timestamptz NOT NULL, "SourceModifiedAt" timestamptz,
    "Detail" text NOT NULL, "RunId" uuid NOT NULL REFERENCES "DirectorySyncRuns"("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_ImportedProjects_Amount" CHECK ("OpportunityAmount" BETWEEN 0.01 AND 9999999999.99 AND "OpportunityAmount" = round("OpportunityAmount", 2))
);
CREATE UNIQUE INDEX "IX_ImportedProjects_Tenant_SourceId" ON "ImportedProjects" ("Tenant", "SourceId");
CREATE INDEX "IX_ImportedProjects_OwnerId_UpdatedAt" ON "ImportedProjects" ("OwnerId", "UpdatedAt");
CREATE INDEX "IX_ImportedProjects_RunId" ON "ImportedProjects" ("RunId");
COMMIT;
