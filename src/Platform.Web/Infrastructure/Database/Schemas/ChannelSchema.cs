using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class ChannelSchema
{
    internal const string FullNameCheck = "length(btrim(\"FullName\")) > 0";
    internal const string TypeCheck = "\"ChannelType\" IN ('Core', 'HighValue', 'Standard')";

    internal const string FollowUpContentCheck = "\"Content\" ~ '[^[:space:]]'";
    internal const string FollowUpDateCheck = "\"Date\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";

    private const string Schema = $"""
        SELECT pg_advisory_xact_lock(1789402238);
        CREATE TABLE IF NOT EXISTS "Channels" (
            "Id" uuid NOT NULL CONSTRAINT "PK_Channels" PRIMARY KEY,
            "FullName" varchar(200) NOT NULL,
            "ChannelType" varchar(32) NOT NULL,
            "Scale" varchar(200) NULL,
            "MainVendors" varchar(1000) NULL,
            "CooperationNeeds" varchar(2000) NULL,
            "CooperationOpportunities" varchar(2000) NULL,
            "CooperationRecognition" varchar(2000) NULL,
            "CreatedAt" timestamptz NOT NULL,
            CONSTRAINT "CK_Channels_FullName" CHECK ({FullNameCheck}),
            CONSTRAINT "CK_Channels_ChannelType" CHECK ({TypeCheck})
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_Channels_FullName" ON "Channels" ("FullName");
        CREATE INDEX IF NOT EXISTS "IX_Channels_CreatedAt_Id" ON "Channels" ("CreatedAt" DESC, "Id");

        CREATE TABLE IF NOT EXISTS "ChannelFollowUps" (
            "Id" uuid NOT NULL CONSTRAINT "PK_ChannelFollowUps" PRIMARY KEY,
            "ChannelId" uuid NOT NULL CONSTRAINT "FK_ChannelFollowUps_Channels_ChannelId" REFERENCES "Channels" ("Id") ON DELETE CASCADE,
            "Date" date NOT NULL,
            "UserId" uuid NOT NULL,
            "UserName" varchar(128) NOT NULL,
            "Content" varchar(4000) NOT NULL,
            "CreatedAt" timestamptz NOT NULL,
            CONSTRAINT "CK_ChannelFollowUps_Date" CHECK ({FollowUpDateCheck}),
            CONSTRAINT "CK_ChannelFollowUps_Content" CHECK ({FollowUpContentCheck})
        );
        CREATE INDEX IF NOT EXISTS "IX_ChannelFollowUps_ChannelId_Date_CreatedAt_Id"
            ON "ChannelFollowUps" ("ChannelId", "Date" DESC, "CreatedAt" DESC, "Id" DESC);
        """;

    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync(Schema);
}
