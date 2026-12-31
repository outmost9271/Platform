using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

internal static partial class SalesProjectBoard
{
    private sealed record Facts(Guid Id, bool Followed, bool Quoted, string? Candidates);

    // Project just the approval evidence, not line items, opinions, contact snapshots or the event history.
    // Keep every active candidate so a second approval or pending quote invalidates the selection.
    private static IQueryable<Facts> ContentFacts(AppDbContext db) => db.Database.SqlQuery<Facts>($"""
        SELECT p."Id", doc."followUps" -> 0 IS NOT NULL AS "Followed", doc.quotes -> 0 IS NOT NULL AS "Quoted",
            (SELECT jsonb_agg(jsonb_build_object(
                'id', q -> 'id', 'code', q -> 'code', 'kind', coalesce(q ->> 'kind', 'standard'),
                'status', q -> 'status', 'pricing', q -> 'pricing',
                'companyRoles', q -> 'companyRoles', 'winningTier', q -> 'winningTier', 'partners', q -> 'partners',
                'total', q -> 'total', 'costTotal', q -> 'costTotal', 'withdrawnAt', q -> 'withdrawnAt',
                'steps', (SELECT jsonb_agg(jsonb_build_object('status', s -> 'status'))
                          FROM jsonb_path_query(q, '$.steps[*]') AS s)))::text
             FROM jsonb_array_elements(doc.quotes) AS q
             WHERE q ->> 'status' IN ('approved', 'pending')) AS "Candidates"
        FROM "SalesProjects" p
        CROSS JOIN LATERAL jsonb_to_record(p."Content"::jsonb) AS doc("followUps" jsonb, quotes jsonb)
        """);

    private static (bool Pending, ProjectQuote? Approved) ReadQuotes(string? candidates)
    {
        if (candidates == null) return default;
        List<ProjectQuote>? quotes;
        try { quotes = JsonSerializer.Deserialize<List<ProjectQuote>>(candidates, ProjectJson.Options); }
        catch (JsonException) { return default; }
        if (quotes == null) return default;
        var pending = quotes.Any(q => q.Status == "pending");
        if (quotes.Any(q => q.Steps == null)) return (pending, null);
        var approved = SalesProjectRules.ApprovedQuote(new() { Quotes = quotes });
        return (pending, approved is { Total: > 0, CostTotal: >= 0 } ? approved : null);
    }

    private sealed record Row(Guid CustomerId, decimal Amount, decimal EstimatedGrossProfit, int Stage, string Status, string Type, string Result,
        DateOnly SigningDate, DateOnly? CompletedDate, DateTimeOffset CreatedAt, bool IsImportant, bool IsLowRisk,
        Guid OwnerId, string OwnerName, Facts Facts)
    {
        public (bool Pending, ProjectQuote? Approved) Quote { get; } = ReadQuotes(Facts.Candidates);
    }

    private readonly record struct AmountCount(decimal Amount, int Count)
    {
        public static AmountCount operator +(AmountCount total, decimal amount) =>
            new(total.Amount + amount, total.Count + 1);
        public static AmountCount operator +(AmountCount a, AmountCount b) => new(a.Amount + b.Amount, a.Count + b.Count);
    }

    private sealed class Metrics
    {
        private readonly HashSet<Guid> customers = [];
        private AmountCount total, open, highRisk, overdue;
        public int Count => total.Count;
        public decimal OpportunityAmount => total.Amount;
        public int ApprovedCount { get; private set; }
        public decimal ApprovedAmount { get; private set; }
        public int ContractCount { get; private set; }
        public decimal ContractAmount { get; private set; }
        // Every effective quote carries its own costs, including explicit zero costs.
        public int PairedCount => ContractCount;
        public decimal PairedAmount => ContractAmount;
        public decimal CostAmount { get; private set; }
        public decimal GrossProfit => PairedAmount - CostAmount;
        public decimal? GrossMargin => Percent(GrossProfit, PairedAmount);
        public int Open => open.Count;
        public int Won { get; private set; }
        public int Lost { get; private set; }
        public int Invalid { get; private set; }
        public decimal? WinRate => Percent(Won, Won + Lost);
        public int HighRisk => highRisk.Count;
        public int Overdue => overdue.Count;
        public int Pending { get; private set; }
        public int Unfollowed { get; private set; }
        public int CustomerCount => customers.Count;
        public decimal OpenAmount => open.Amount;
        public decimal HighRiskAmount => highRisk.Amount;
        public decimal OverdueAmount => overdue.Amount;
        public int NegativeProfitCount { get; private set; }
        public int QuotedCount { get; private set; }
        public int QuotePairedCount => ApprovedCount;
        public decimal QuotePairedAmount => ApprovedAmount;
        public decimal QuoteCostAmount { get; private set; }
        public decimal QuoteProfit => QuotePairedAmount - QuoteCostAmount;
        public decimal? QuoteMargin => Percent(QuoteProfit, QuotePairedAmount);

        private static decimal? Percent(decimal numerator, decimal denominator) => denominator == 0 ? null :
            decimal.Round(numerator * 100 / denominator, 2, MidpointRounding.AwayFromZero);

        public void Add(Row row, DateOnly today)
        {
            total += row.Amount;
            customers.Add(row.CustomerId);
            switch (row.Result)
            {
                case "open":
                    open += row.Amount;
                    if (row.Status == "highRisk") highRisk += row.Amount;
                    if (row.SigningDate < today) overdue += row.Amount;
                    if (!row.Facts.Followed) Unfollowed++;
                    break;
                case "won": Won++; break;
                case "lost": Lost++; break;
                case "invalid": Invalid++; break;
            }
            if (row.Facts.Quoted) QuotedCount++;
            if (row.Quote.Pending) Pending++;
            if (row.Quote.Approved is not { } quote) return;
            ApprovedCount++;
            ApprovedAmount += quote.Total;
            QuoteCostAmount += quote.CostTotal;
            if (row.Result != "won") return;
            ContractCount++;
            ContractAmount += quote.Total;
            CostAmount += quote.CostTotal;
            if (quote.CostTotal > quote.Total) NegativeProfitCount++;
        }
    }

    private sealed record Group(string Key, string Label)
    {
        public Group(string key) : this(key, key) { }
        public Metrics Metrics { get; } = new();
    }

    private static Dictionary<string, Group> Groups(IEnumerable<string> keys) =>
        keys.ToDictionary(key => key, key => new Group(key));

    internal static async Task<object> Load(AppDbContext db, IQueryable<SalesProject> projects, SalesProjectListQuery filter,
        Guid actorId, DateOnly today, ForecastSelection? selection, SyncHistory history, CancellationToken token)
    {
        var forecast = await Forecast.Create(db, projects, filter, actorId, today, selection, history, token);
        var signingRange = selection?.SigningRange;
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
            select new Row(p.CustomerId, p.OpportunityAmount, p.EstimatedGrossProfit, p.Stage, p.ProjectStatus, p.ProjectType, p.Result,
                p.ExpectedSigningDate, p.CompletedDate, p.CreatedAt, p.IsImportant, p.IsLowRisk,
                p.OwnerId, u.RealName == "" ? u.UserName! : u.RealName, facts);
        await foreach (var row in rows.AsAsyncEnumerable().WithCancellation(token))
        {
            var inRange = signingRange == null || row.SigningDate >= signingRange.From && row.SigningDate <= signingRange.To;
            forecast.Add(row, inRange);
            if (!inRange) continue;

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
            months = months.Values, forecast
        };
    }
}
