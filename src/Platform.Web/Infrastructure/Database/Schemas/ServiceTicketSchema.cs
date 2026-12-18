namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class ServiceTicketSchema
{
    internal const string IdentityCheck = """
        "Number" > 0 AND "Version" > 0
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
}
