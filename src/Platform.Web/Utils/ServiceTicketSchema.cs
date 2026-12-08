using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Utils;

// Initializes ticket tables and applies the compatible optional-title constraint change.
public static class ServiceTicketSchema
{
    internal const string IdentityCheck = """
        "Number" > 0 AND "Version" > 0 AND "Title" !~ '[\r\n]'
        """;
    internal const string EventCheck = """
        "TicketVersion" > 1 AND length(btrim("Details")) > 0 AND ("Type" = 'completed' OR ("Type" = 'reopened' AND length("Details") <= 1000))
        """;
    internal const string OperationCheck = """
        ("Outcome" = 'applied' AND "RequestHash" IS NOT NULL AND "OperationType" IS NOT NULL AND "TicketId" IS NOT NULL
         AND "OriginalStatus" IS NOT NULL AND "OriginalStatus" IN (200, 201)
         AND (("OperationType" = 'ticket.delete' AND "ResultingVersion" IS NULL) OR
              ("OperationType" <> 'ticket.delete' AND "ResultingVersion" IS NOT NULL AND "ResultingVersion" > 0)))
        OR ("Outcome" = 'not_applied' AND "RequestHash" IS NULL AND "OperationType" IS NULL AND "TicketId" IS NULL
            AND "FollowUpId" IS NULL AND "ResultingVersion" IS NULL AND "OriginalStatus" IS NULL)
        """;

    private const string Schema = $"""
        SELECT pg_advisory_xact_lock(1789402235);
        CREATE UNIQUE INDEX IF NOT EXISTS "AK_CustomerContacts_Id_CustomerId" ON "CustomerContacts" ("Id", "CustomerId");
        CREATE TABLE IF NOT EXISTS "ProductLines" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "Name" varchar(100) NOT NULL,
            "Description" varchar(1000) NOT NULL,
            CONSTRAINT "CK_ProductLines_Name" CHECK (length(btrim("Name")) > 0)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_ProductLines_Name" ON "ProductLines" ("Name");
        CREATE SEQUENCE IF NOT EXISTS "ServiceTicketNumbers" AS bigint;
        CREATE TABLE IF NOT EXISTS "ServiceTickets" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "Number" bigint NOT NULL DEFAULT nextval('"ServiceTicketNumbers"'),
            "Title" varchar(120) NOT NULL,
            "Description" varchar(4000) NOT NULL,
            "Version" bigint NOT NULL,
            "CreatorId" uuid NULL REFERENCES "AspNetUsers" ("Id") ON DELETE SET NULL,
            "CreatorName" varchar(100) NOT NULL,
            "ModifiedById" uuid NULL REFERENCES "AspNetUsers" ("Id") ON DELETE SET NULL,
            "ModifiedByName" varchar(100) NULL,
            "ModifiedAt" timestamp with time zone NOT NULL,
            CONSTRAINT "CK_ServiceTickets_IdentityWithOptionalTitle" CHECK ({IdentityCheck}),
            "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id") ON DELETE RESTRICT,
            "ContactId" uuid NULL,
            "Type" varchar(32) NOT NULL,
            "StartDate" date NOT NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            "CompletedAt" timestamp with time zone NULL,
            "CompletionDetails" varchar(4000) NULL,
            CONSTRAINT "CK_ServiceTickets_Completion" CHECK (
                ("CompletedAt" IS NULL AND "CompletionDetails" IS NULL)
                OR ("CompletedAt" IS NOT NULL AND "CompletionDetails" IS NOT NULL AND length(btrim("CompletionDetails")) > 0)
            ),
            FOREIGN KEY ("ContactId", "CustomerId") REFERENCES "CustomerContacts" ("Id", "CustomerId") ON DELETE RESTRICT,
            CONSTRAINT "CK_ServiceTickets_Type" CHECK ("Type" = 'fault'),
            CONSTRAINT "CK_ServiceTickets_StartDate" CHECK ("StartDate" >= DATE '0001-01-02')
        );
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ServiceTickets"'::regclass AND conname = 'CK_ServiceTickets_Identity') THEN
                ALTER TABLE "ServiceTickets" DROP CONSTRAINT "CK_ServiceTickets_Identity",
                    ADD CONSTRAINT "CK_ServiceTickets_IdentityWithOptionalTitle" CHECK ({IdentityCheck});
            END IF;
        END $$;
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_ServiceTickets_Number" ON "ServiceTickets" ("Number");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTickets_CreatorId" ON "ServiceTickets" ("CreatorId");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTickets_ModifiedById" ON "ServiceTickets" ("ModifiedById");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTickets_CustomerId" ON "ServiceTickets" ("CustomerId");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTickets_ContactId_CustomerId" ON "ServiceTickets" ("ContactId", "CustomerId");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTickets_CreatedAt_Id" ON "ServiceTickets" ("CreatedAt", "Id");
        CREATE TABLE IF NOT EXISTS "FaultHandlingTickets" (
            "TicketId" uuid NOT NULL PRIMARY KEY REFERENCES "ServiceTickets" ("Id") ON DELETE CASCADE,
            "ProblemLevel" varchar(32) NOT NULL,
            "ProductLineId" uuid NOT NULL REFERENCES "ProductLines" ("Id") ON DELETE RESTRICT,
            CONSTRAINT "CK_FaultHandlingTickets_Level" CHECK ("ProblemLevel" IN
                ('p1_data_loss', 'p1_security', 'p1_complaint', 'p1_key_function', 'p2_function_hardware',
                 'p2_network_business', 'p2_virus', 'p3_analysis', 'p4_consultation'))
        );
        CREATE INDEX IF NOT EXISTS "IX_FaultHandlingTickets_ProductLineId" ON "FaultHandlingTickets" ("ProductLineId");
        CREATE TABLE IF NOT EXISTS "ServiceTicketFollowUps" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "TicketId" uuid NOT NULL REFERENCES "ServiceTickets" ("Id") ON DELETE CASCADE,
            "Content" varchar(4000) NOT NULL,
            "FollowUpDate" date NOT NULL,
            "TimeSlots" text[] NOT NULL,
            "HandlingMethod" varchar(16) NOT NULL,
            "TravelHours" integer NULL,
            "AuthorName" varchar(100) NOT NULL,
            "AuthorId" uuid NULL REFERENCES "AspNetUsers" ("Id") ON DELETE SET NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            "ModifiedById" uuid NULL REFERENCES "AspNetUsers" ("Id") ON DELETE SET NULL,
            "ModifiedByName" varchar(100) NULL,
            "ModifiedAt" timestamp with time zone NULL,
            CONSTRAINT "CK_ServiceTicketFollowUps_Content" CHECK (length(btrim("Content")) > 0),
            CONSTRAINT "CK_ServiceTicketFollowUps_Schedule" CHECK (
                "FollowUpDate" >= DATE '0001-01-02'
                AND cardinality("TimeSlots") BETWEEN 1 AND 3
                AND "TimeSlots" <@ ARRAY['morning', 'afternoon', 'evening']::text[]
                AND array_position("TimeSlots", NULL) IS NULL
                AND (("HandlingMethod" = 'remote' AND "TravelHours" IS NULL)
                OR ("HandlingMethod" = 'on_site' AND "TravelHours" IS NOT NULL AND "TravelHours" BETWEEN 1 AND 24))
            )
        );
        CREATE INDEX IF NOT EXISTS "IX_ServiceTicketFollowUps_TicketId_CreatedAt_Id" ON "ServiceTicketFollowUps" ("TicketId", "CreatedAt", "Id");
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_ServiceTicketFollowUps_TicketId_FollowUpDate"
            ON "ServiceTicketFollowUps" ("TicketId", "FollowUpDate");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTicketFollowUps_AuthorId" ON "ServiceTicketFollowUps" ("AuthorId");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTicketFollowUps_ModifiedById" ON "ServiceTicketFollowUps" ("ModifiedById");
        CREATE TABLE IF NOT EXISTS "ServiceTicketLifecycleEvents" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "TicketId" uuid NOT NULL REFERENCES "ServiceTickets" ("Id") ON DELETE CASCADE,
            "Type" varchar(16) NOT NULL,
            "OccurredAt" timestamp with time zone NOT NULL,
            "ActorId" uuid NULL REFERENCES "AspNetUsers" ("Id") ON DELETE SET NULL,
            "ActorName" varchar(100) NOT NULL,
            "Details" varchar(4000) NOT NULL,
            "TicketVersion" bigint NOT NULL,
            CONSTRAINT "CK_ServiceTicketLifecycleEvents_Event" CHECK ({EventCheck})
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_ServiceTicketLifecycleEvents_TicketId_TicketVersion" ON "ServiceTicketLifecycleEvents" ("TicketId", "TicketVersion");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTicketLifecycleEvents_TicketId_OccurredAt_Id" ON "ServiceTicketLifecycleEvents" ("TicketId", "OccurredAt", "Id");
        CREATE INDEX IF NOT EXISTS "IX_ServiceTicketLifecycleEvents_ActorId" ON "ServiceTicketLifecycleEvents" ("ActorId");
        CREATE TABLE IF NOT EXISTS "ServiceTicketOperations" (
            "ActorId" uuid NOT NULL,
            "OperationId" uuid NOT NULL,
            "Outcome" varchar(16) NOT NULL,
            "RequestHash" varchar(64) NULL,
            "OperationType" varchar(32) NULL,
            "TicketId" uuid NULL,
            "FollowUpId" uuid NULL,
            "ResultingVersion" bigint NULL,
            "OriginalStatus" integer NULL,
            "RecordedAt" timestamp with time zone NOT NULL,
            PRIMARY KEY ("ActorId", "OperationId"),
            CONSTRAINT "CK_ServiceTicketOperations_Outcome" CHECK ({OperationCheck})
        );
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
