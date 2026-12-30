-- Install or upgrade sales orders in a directory-sync database. New databases use EnsureCreated.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Only completed full order scans establish the 24-hour calibration clock. Legacy batches have no list index.
ALTER TABLE "DirectorySyncRuns" ADD COLUMN IF NOT EXISTS "OwnerSet" text,
    ADD COLUMN IF NOT EXISTS "FullOrderScan" boolean;
CREATE TABLE IF NOT EXISTS "SalesOrders" (
    "Id" uuid CONSTRAINT "PK_SalesOrders" PRIMARY KEY,
    "Tenant" text NOT NULL, "SourceId" text NOT NULL, "Number" text, "Name" text,
    "OwnerId" text NOT NULL, "OwnerName" text NOT NULL, "CustomerName" text,
    "Amount" numeric, "Currency" text, "OrderDate" date, "Status" text, "ProjectName" text, "Remark" text,
    "SourceModifiedAt" timestamptz, "SyncedAt" timestamptz NOT NULL, "Active" boolean NOT NULL,
    "RunId" uuid NOT NULL,
    CONSTRAINT "CK_SalesOrders_OwnerId" CHECK ("OwnerId" ~ '^(FSUID_[!-~]+|[1-9][0-9]*)$'),
    CONSTRAINT "FK_SalesOrders_DirectorySyncRuns_RunId" FOREIGN KEY ("RunId") REFERENCES "DirectorySyncRuns" ("Id") ON DELETE RESTRICT
);
-- Leave existing orders without protected snapshots until sync supplies them.
ALTER TABLE "SalesOrders" ADD COLUMN IF NOT EXISTS "WebFields" text;
ALTER TABLE "SalesOrders" ADD COLUMN IF NOT EXISTS "ContractFiles" text;
CREATE UNIQUE INDEX IF NOT EXISTS "IX_SalesOrders_Tenant_SourceId" ON "SalesOrders" ("Tenant", "SourceId");
CREATE INDEX IF NOT EXISTS "IX_SalesOrders_OwnerId_SyncedAt" ON "SalesOrders" ("OwnerId", "SyncedAt") WHERE "Active";
CREATE INDEX IF NOT EXISTS "IX_SalesOrders_RunId" ON "SalesOrders" ("RunId");
COMMIT;
