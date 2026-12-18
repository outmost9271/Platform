using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Infrastructure.Database.Schemas;

public static class CustomerChannelSchema
{
    public static Task EnsureAsync(AppDbContext context) => context.Database.ExecuteSqlRawAsync("""
        SELECT pg_advisory_xact_lock(1789402242);
        CREATE TABLE IF NOT EXISTS "CustomerChannels" (
            "CustomerId" uuid NOT NULL CONSTRAINT "FK_CustomerChannels_Customers_CustomerId" REFERENCES "Customers" ("Id") ON DELETE CASCADE,
            "ChannelId" uuid NOT NULL CONSTRAINT "FK_CustomerChannels_Channels_ChannelId" REFERENCES "Channels" ("Id") ON DELETE CASCADE,
            CONSTRAINT "PK_CustomerChannels" PRIMARY KEY ("CustomerId", "ChannelId")
        );
        CREATE INDEX IF NOT EXISTS "IX_CustomerChannels_ChannelId" ON "CustomerChannels" ("ChannelId");
        """);
}
