namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class DailyReportSchema
{
    internal const string UniqueDay = "IX_DailyReports_UserId_Date";
    internal const string DateCheck = """
        "Date" BETWEEN DATE '0001-01-02' AND
            ((COALESCE("SubmittedAt", "UpdatedAt") AT TIME ZONE 'UTC') + INTERVAL '8 hours')::date
        """;
    internal const string SubmissionCheck = """
        jsonb_typeof("FollowUps"::jsonb) = 'array' AND
        CASE WHEN "SubmittedAt" IS NULL THEN "FollowUps"::jsonb = '[]'::jsonb
             ELSE "Review" ~ '[^[:space:]]' AND "Tomorrow" ~ '[^[:space:]]'
        END
        """;
}
