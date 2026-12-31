-- Existing databases only. Back up first and pause project/order writes.
-- This creates storage only: never infer business links on startup or during order sync.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS "SalesProjectOrders" (
    "OrderId" uuid NOT NULL,
    "ProjectId" uuid NOT NULL,
    "LinkedAt" timestamp with time zone NOT NULL,
    "LinkedBy" uuid,
    CONSTRAINT "PK_SalesProjectOrders" PRIMARY KEY ("OrderId"),
    CONSTRAINT "FK_SalesProjectOrders_SalesOrders_OrderId" FOREIGN KEY ("OrderId") REFERENCES "SalesOrders" ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_SalesProjectOrders_SalesProjects_ProjectId" FOREIGN KEY ("ProjectId") REFERENCES "SalesProjects" ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_SalesProjectOrders_AspNetUsers_LinkedBy" FOREIGN KEY ("LinkedBy") REFERENCES "AspNetUsers" ("Id") ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS "IX_SalesProjectOrders_ProjectId" ON "SalesProjectOrders" ("ProjectId");
CREATE INDEX IF NOT EXISTS "IX_SalesProjectOrders_LinkedBy" ON "SalesProjectOrders" ("LinkedBy");
COMMIT;
