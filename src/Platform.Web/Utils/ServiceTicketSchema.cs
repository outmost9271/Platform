using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Utils;

// Fresh-schema initialization only. During development, reset ticket tables for structural changes.
public static class ServiceTicketSchema
{
    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync("""
        SELECT pg_advisory_xact_lock(1789402235);
        CREATE UNIQUE INDEX IF NOT EXISTS "AK_CustomerContacts_Id_CustomerId" ON "CustomerContacts" ("Id", "CustomerId");
        CREATE TABLE IF NOT EXISTS "ProductLines" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "Name" varchar(100) NOT NULL,
            "Description" varchar(1000) NOT NULL,
            CONSTRAINT "CK_ProductLines_Name" CHECK (length(btrim("Name")) > 0)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_ProductLines_Name" ON "ProductLines" ("Name");
        CREATE TABLE IF NOT EXISTS "ServiceTickets" (
            "Id" uuid NOT NULL PRIMARY KEY,
            "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id") ON DELETE RESTRICT,
            "ContactId" uuid NULL,
            "Type" varchar(32) NOT NULL,
            "StartDate" date NOT NULL,
            "CreatedAt" timestamp with time zone NOT NULL,
            "WithdrawnAt" timestamp with time zone NULL,
            "CompletedAt" timestamp with time zone NULL,
            "CompletionDetails" varchar(4000) NULL,
            CONSTRAINT "CK_ServiceTickets_Completion" CHECK (
                ("CompletedAt" IS NULL AND "CompletionDetails" IS NULL)
                OR ("CompletedAt" IS NOT NULL AND "WithdrawnAt" IS NULL AND "CompletionDetails" IS NOT NULL AND length(btrim("CompletionDetails")) > 0)
            ),
            FOREIGN KEY ("ContactId", "CustomerId") REFERENCES "CustomerContacts" ("Id", "CustomerId") ON DELETE RESTRICT,
            CONSTRAINT "CK_ServiceTickets_Type" CHECK ("Type" = 'fault'),
            CONSTRAINT "CK_ServiceTickets_StartDate" CHECK ("StartDate" >= DATE '0001-01-02')
        );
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
            "WithdrawnAt" timestamp with time zone NULL,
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
        """);
}
