using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

internal static class SalesProjectBoard
{
    private sealed record Facts(Guid Id, bool Followed, bool Quoted, decimal? Cost, string? Candidates);

    // Project just the approval evidence, not line items, opinions, contact snapshots or the event history.
    // Keep every active candidate so a second approval or pending quote invalidates the selection.
    private static IQueryable<Facts> ContentFacts(AppDbContext db) => db.Database.SqlQuery<Facts>($"""
        SELECT p."Id", doc."followUps" -> 0 IS NOT NULL AS "Followed", doc.quotes -> 0 IS NOT NULL AS "Quoted",
            CASE WHEN doc."costSheet" -> 'lines' -> 0 IS NOT NULL
                THEN (doc."costSheet" ->> 'total')::numeric END AS "Cost",
            (SELECT jsonb_agg(jsonb_build_object(
                'id', q -> 'id', 'code', q -> 'code', 'status', q -> 'status',
                'total', q -> 'total', 'withdrawnAt', q -> 'withdrawnAt',
                'steps', (SELECT jsonb_agg(jsonb_build_object('status', s -> 'status'))
                          FROM jsonb_path_query(q, '$.steps[*]') AS s)))::text
             FROM jsonb_array_elements(doc.quotes) AS q
             WHERE q ->> 'status' IN ('approved', 'pending')) AS "Candidates"
        FROM "SalesProjects" p
        CROSS JOIN LATERAL jsonb_to_record(p."Content"::jsonb) AS doc("followUps" jsonb, quotes jsonb, "costSheet" jsonb)
        """);

    private static (bool Pending, decimal? Amount) ReadQuotes(string? candidates)
    {
        if (candidates == null) return default;
        List<ProjectQuote>? quotes;
        try { quotes = JsonSerializer.Deserialize<List<ProjectQuote>>(candidates, ProjectJson.Options); }
        catch (JsonException) { return default; }
        if (quotes == null) return default;
        var pending = quotes.Any(q => q.Status == "pending");
        if (quotes.Any(q => q.Steps == null)) return (pending, null);
        var approved = SalesProjectRules.ApprovedQuote(new() { Quotes = quotes });
        return (pending, approved is { Total: > 0 } ? approved.Total : null);
    }

    private sealed record Row(Guid CustomerId, decimal Amount, int Stage, string Status, string Type, string Result,
        DateOnly SigningDate, Guid OwnerId, string OwnerName, Facts Facts)
    {
        public (bool Pending, decimal? Amount) Quote { get; } = ReadQuotes(Facts.Candidates);
    }

    private sealed class Metrics
    {
        private readonly HashSet<Guid> customers = [];
        public int Count { get; private set; }
        public decimal OpportunityAmount { get; private set; }
        public int ApprovedCount { get; private set; }
        public decimal ApprovedAmount { get; private set; }
        public int ContractCount { get; private set; }
        public decimal ContractAmount { get; private set; }
        public int PairedCount { get; private set; }
        public decimal PairedAmount { get; private set; }
        public decimal CostAmount { get; private set; }
        public decimal GrossProfit => PairedAmount - CostAmount;
        public decimal? GrossMargin => Percent(GrossProfit, PairedAmount);
        public int Open { get; private set; }
        public int Won { get; private set; }
        public int Lost { get; private set; }
        public int Invalid { get; private set; }
        public decimal? WinRate => Percent(Won, Won + Lost);
        public int HighRisk { get; private set; }
        public int Overdue { get; private set; }
        public int Pending { get; private set; }
        public int Unfollowed { get; private set; }
        public int CustomerCount => customers.Count;
        public decimal OpenAmount { get; private set; }
        public decimal HighRiskAmount { get; private set; }
        public decimal OverdueAmount { get; private set; }
        public int NegativeProfitCount { get; private set; }
        public int QuotedCount { get; private set; }
        public int QuotePairedCount { get; private set; }
        public decimal QuotePairedAmount { get; private set; }
        public decimal QuoteCostAmount { get; private set; }
        public decimal QuoteProfit => QuotePairedAmount - QuoteCostAmount;
        public decimal? QuoteMargin => Percent(QuoteProfit, QuotePairedAmount);

        private static decimal? Percent(decimal numerator, decimal denominator) => denominator == 0 ? null :
            decimal.Round(numerator * 100 / denominator, 2, MidpointRounding.AwayFromZero);

        public void Add(Row row, DateOnly today)
        {
            Count++;
            customers.Add(row.CustomerId);
            OpportunityAmount += row.Amount;
            switch (row.Result)
            {
                case "open":
                    Open++;
                    OpenAmount += row.Amount;
                    if (row.Status == "highRisk") { HighRisk++; HighRiskAmount += row.Amount; }
                    if (row.SigningDate < today) { Overdue++; OverdueAmount += row.Amount; }
                    if (!row.Facts.Followed) Unfollowed++;
                    break;
                case "won": Won++; break;
                case "lost": Lost++; break;
                case "invalid": Invalid++; break;
            }
            if (row.Facts.Quoted) QuotedCount++;
            if (row.Quote.Pending) Pending++;
            if (row.Quote.Amount is not decimal amount) return;
            ApprovedCount++;
            ApprovedAmount += amount;
            if (row.Result == "won") { ContractCount++; ContractAmount += amount; }

            // A saved zero-cost line is a pair; a missing sheet is not.
            if (row.Facts.Cost is not decimal cost) return;
            QuotePairedCount++;
            QuotePairedAmount += amount;
            QuoteCostAmount += cost;
            if (row.Result != "won") return;
            PairedCount++;
            PairedAmount += amount;
            CostAmount += cost;
            if (cost > amount) NegativeProfitCount++;
        }
    }

    private sealed record Group(string Key, string Label)
    {
        public Group(string key) : this(key, key) { }
        public Metrics Metrics { get; } = new();
    }

    private static Dictionary<string, Group> Groups(IEnumerable<string> keys) =>
        keys.ToDictionary(key => key, key => new Group(key));

    internal static async Task<object> Load(AppDbContext db, IQueryable<SalesProject> projects, DateOnly today, CancellationToken token)
    {
        var summary = new Metrics();
        var stages = Enumerable.Range(1, SalesProjectRules.ClosedStage).Select(n => new Group(n.ToString(CultureInfo.InvariantCulture))).ToArray();
        var statuses = Groups(SalesProjectRules.ProjectStatuses);
        var types = Groups(SalesProjectRules.AllTypes);
        var results = Groups(["open", .. SalesProjectRules.CompletionResults]);
        var owners = new Dictionary<Guid, Group>();
        var months = new SortedDictionary<string, Group>(StringComparer.Ordinal);
        var rows = from p in projects
            join u in db.Users on p.OwnerId equals u.Id
            join facts in ContentFacts(db) on p.Id equals facts.Id
            select new Row(p.CustomerId, p.OpportunityAmount, p.Stage, p.ProjectStatus, p.ProjectType, p.Result,
                p.ExpectedSigningDate, p.OwnerId, u.RealName == "" ? u.UserName! : u.RealName, facts);
        await foreach (var row in rows.AsAsyncEnumerable().WithCancellation(token))
        {
            var month = row.SigningDate.ToString("yyyy-MM", CultureInfo.InvariantCulture);
            if (!months.TryGetValue(month, out var period)) months[month] = period = new(month);
            if (!owners.TryGetValue(row.OwnerId, out var owner))
                owners[row.OwnerId] = owner = new(row.OwnerId.ToString(), row.OwnerName);
            summary.Add(row, today);
            stages[row.Stage - 1].Metrics.Add(row, today);
            statuses[row.Status].Metrics.Add(row, today);
            types[row.Type].Metrics.Add(row, today);
            results[row.Result].Metrics.Add(row, today);
            owner.Metrics.Add(row, today);
            period.Metrics.Add(row, today);
        }
        return new {
            today, summary, stages, statuses = statuses.Values, types = types.Values, results = results.Values,
            owners = owners.Values.OrderBy(g => g.Label, StringComparer.Ordinal).ThenBy(g => g.Key, StringComparer.Ordinal),
            months = months.Values
        };
    }
}
