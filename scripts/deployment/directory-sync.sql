-- One-time upgrade for a populated pre-directory-sync database. Take a verified
-- backup first. Fresh databases use AppDbContext.EnsureCreated, not this script.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "DirectorySyncRuns" (
    "Id" uuid PRIMARY KEY, "Mode" text NOT NULL, "Trigger" text NOT NULL,
    "Status" text NOT NULL, "Message" text NOT NULL, "Tenant" text,
    "StartedAt" timestamptz NOT NULL, "ClaimedAt" timestamptz, "FinishedAt" timestamptz,
    "Counts" text NOT NULL, "Rules" text NOT NULL
);
CREATE UNIQUE INDEX "IX_DirectorySyncRuns_Status" ON "DirectorySyncRuns" ("Status") WHERE "Status" = 'running';
CREATE INDEX "IX_DirectorySyncRuns_StartedAt" ON "DirectorySyncRuns" ("StartedAt");
CREATE TABLE "DirectorySyncLinks" (
    "Tenant" text NOT NULL, "Kind" text NOT NULL, "SourceId" text NOT NULL,
    "SourceCode" text, "Name" text NOT NULL, "TargetId" uuid NOT NULL,
    "AppliedRunId" uuid NOT NULL REFERENCES "DirectorySyncRuns"("Id") ON DELETE RESTRICT,
    "MergedInto" text, "Baseline" text NOT NULL,
    PRIMARY KEY ("Tenant", "Kind", "SourceId")
);
CREATE UNIQUE INDEX "IX_DirectorySyncLinks_Kind_TargetId" ON "DirectorySyncLinks" ("Kind", "TargetId") WHERE "MergedInto" IS NULL;
CREATE INDEX "IX_DirectorySyncLinks_AppliedRunId" ON "DirectorySyncLinks" ("AppliedRunId");
CREATE TABLE "DirectorySyncEntries" (
    "RunId" uuid NOT NULL REFERENCES "DirectorySyncRuns"("Id") ON DELETE RESTRICT,
    "Kind" text NOT NULL, "SourceId" text NOT NULL, "SourceCode" text, "Name" text NOT NULL,
    "TargetId" uuid, "SourceModifiedAt" timestamptz, "Action" text NOT NULL, "Reason" text NOT NULL,
    "Issue" boolean NOT NULL, "Changes" text, "SourceDigest" text,
    PRIMARY KEY ("RunId", "Kind", "SourceId")
);
CREATE INDEX "IX_DirectorySyncEntries_Kind_SourceId" ON "DirectorySyncEntries" ("Kind", "SourceId");
CREATE INDEX "IX_DirectorySyncEntries_TargetId" ON "DirectorySyncEntries" ("TargetId");
ALTER TABLE "Customers" ADD COLUMN "CreditCode" varchar(64), ADD COLUMN "Industry" varchar(200),
    ADD COLUMN "Address" varchar(500), ADD COLUMN "Notes" varchar(2000),
    DROP CONSTRAINT "CK_Customers_RegistrationStatus",
    ADD CONSTRAINT "CK_Customers_RegistrationStatus" CHECK ("RegistrationStatus" IN
        ('normal','cancelled','revoked','revoked_not_cancelled','abnormal','other_abnormal','unverified'));
ALTER TABLE "Channels" ALTER COLUMN "Scale" TYPE varchar(2000),
    DROP CONSTRAINT "CK_Channels_ChannelType",
    ADD CONSTRAINT "CK_Channels_ChannelType" CHECK ("ChannelType" IN ('Core','HighValue','Standard','Unspecified','NoValue','Other'));
ALTER TABLE "Suppliers" ADD COLUMN "Phone" varchar(100), ADD COLUMN "Email" varchar(254), ADD COLUMN "Website" varchar(500),
    ADD CONSTRAINT "CK_Suppliers_Phone" CHECK ("Phone" <> '' AND "Phone" !~ '^[[:space:]]|[[:space:]]$'),
    ADD CONSTRAINT "CK_Suppliers_Email" CHECK ("Email" <> '' AND "Email" !~ '^[[:space:]]|[[:space:]]$'),
    ADD CONSTRAINT "CK_Suppliers_Website" CHECK ("Website" <> '' AND "Website" !~ '^[[:space:]]|[[:space:]]$');
DO $$
DECLARE directory text;
BEGIN
    FOREACH directory IN ARRAY ARRAY['CustomerContacts','ChannelContacts','SupplierContacts'] LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK
            (cardinality("Phones") BETWEEN 0 AND 10 AND array_position("Phones", NULL) IS NULL)',
            directory, 'CK_' || directory || '_Phones', 'CK_' || directory || '_Phones');
    END LOOP;
END $$;
COMMIT;
