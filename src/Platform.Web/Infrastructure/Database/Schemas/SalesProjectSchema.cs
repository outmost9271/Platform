namespace Platform.Web.Infrastructure.Database.Schemas;

internal static class SalesProjectSchema
{
    internal const string StagePathCheck = "\"ProjectType\" = 'initialContact' OR \"Stage\" IN (1, 4, 6)";
    internal const string ProjectStatusCheck = "\"ProjectStatus\" IN ('committed', 'sprint', 'highRisk')";
    internal const string ProjectTypeCheck = "\"ProjectType\" IN ('initialContact', 'under100k', 'renewal')";
    internal const string ExpectedSigningDateCheck = "\"ExpectedSigningDate\" BETWEEN DATE '0001-01-02' AND DATE '9999-12-30'";
    internal const string OpportunityAmountCheck = "\"OpportunityAmount\" BETWEEN 1 AND 9999999999 AND \"OpportunityAmount\" = trunc(\"OpportunityAmount\")";
    internal const string AnalysisVersionCheck = "\"Version\" > 0";
}
