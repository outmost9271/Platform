using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.MarketingPlans;

internal readonly record struct MarketingPeriod(string Kind, DateOnly Start)
{
    private int LastMonth => Kind switch { "year" => 12, "quarter" => Start.Month + 2, _ => Start.Month };
    public DateOnly End => Kind == "week" ? Start.AddDays(6) : new(Start.Year, LastMonth, DateTime.DaysInMonth(Start.Year, LastMonth));

    internal static MarketingPeriod Containing(string kind, DateOnly day) => new(kind, kind switch
    {
        "year" => new(day.Year, 1, 1),
        "quarter" => new(day.Year, day.Month - (day.Month - 1) % 3, 1),
        "month" => new(day.Year, day.Month, 1),
        "week" => day.AddDays(-(((int)day.DayOfWeek + 6) % 7)),
        _ => throw new ArgumentOutOfRangeException(nameof(kind))
    });

    public static MarketingPeriod? From(string kind, string date)
    {
        if (kind is not ("year" or "quarter" or "month" or "week") ||
            !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return null;

        var period = Containing(kind, day);
        // Both midnight boundaries must be representable as UTC instants, including the day after the period.
        if (period.Start == DateOnly.MinValue || (kind == "week" && period.Start.DayNumber + 7 > DateOnly.MaxValue.DayNumber) ||
            period.End == DateOnly.MaxValue) return null;
        return period;
    }

    // Always ascend from the normalized start: even a Sunday in January can belong to December's plan.
    public MarketingPeriod? Parent => Kind switch
    {
        "week" => Containing("month", Start),
        "month" => Containing("quarter", Start),
        "quarter" => Containing("year", Start),
        _ => null
    };

    public IEnumerable<MarketingPeriod> Hierarchy()
    {
        for (MarketingPeriod? current = this; current is { } period; current = period.Parent)
            yield return period;
    }

    public string Label => Kind switch
    {
        "year" => $"年计划（{Start.Year} 年）",
        "quarter" => $"季度计划（{Start.Year} 年第 {(Start.Month - 1) / 3 + 1} 季度）",
        "month" => $"月计划（{Start.Year} 年 {Start.Month} 月）",
        _ => $"周计划（{Start:yyyy-MM-dd} 起）"
    };
}

internal readonly record struct PerformanceRange(Guid PlanId, Guid OwnerId, DateOnly Start, DateOnly End);

internal readonly record struct WonAmounts(decimal Performance, decimal GrossProfit)
{
    public static WonAmounts operator +(WonAmounts a, WonAmounts b) =>
        new(a.Performance + b.Performance, a.GrossProfit + b.GrossProfit);
}

internal readonly record struct ProjectProgress(int? ActualStage, DateOnly? FollowUpDate)
{
    public static ProjectProgress From(SalesProject project, DateOnly start, DateOnly end) => new(project.Stage,
        project.Read().FollowUps.Where(f => f.Date >= start && f.Date <= end).Max(f => (DateOnly?)f.Date));

    public bool Completed(ProjectTarget target) => FollowUpDate != null &&
        ActualStage >= target.CurrentStage && ActualStage >= target.TargetStage;
}

internal sealed class MarketingPlanService(AppDbContext db)
{
    internal sealed record WonProject(Guid Id, Guid OwnerId, Guid CustomerId, string Name, string Code,
        DateOnly CompletedDate, Guid[] PlanIds, string? QuotesJson)
    {
        public WonAmounts? ApprovedAmounts()
        {
            if (QuotesJson == null) return null;
            List<ProjectQuote>? quotes;
            try
            {
                quotes = JsonSerializer.Deserialize<List<ProjectQuote>>(QuotesJson, ProjectJson.Options);
            }
            catch (JsonException)
            {
                // An unreadable quote set cannot establish a unique approval for this win.
                return null;
            }
            if (quotes == null || quotes.Any(q => q == null || q.Steps == null || q.Steps.Any(s => s == null))) return null;
            return SalesProjectRules.ApprovedQuote(new() { Quotes = quotes }) is { Total: > 0, CostTotal: >= 0 } quote
                ? new WonAmounts(quote.Total, quote.Total - quote.CostTotal) : null;
        }
    }

    internal IQueryable<WonProject> Wins(PerformanceRange[] ranges)
    {
        var ids = ranges.Select(r => r.PlanId).ToArray();
        var owners = ranges.Select(r => r.OwnerId).ToArray();
        var starts = ranges.Select(r => r.Start).ToArray();
        var ends = ranges.Select(r => r.End).ToArray();
        // Read only active candidates, never a positional quote. Preserve duplicates for ambiguity checks.
        return db.Database.SqlQuery<WonProject>($"""
            SELECT p."Id", p."OwnerId", p."CustomerId", p."Name", p."Code", p."CompletedDate",
                array_agg(r.id) AS "PlanIds", jsonb_path_query_array(p."Content"::jsonb,
                    '$.quotes[*] ? (@.status == "approved" || @.status == "pending")')::text AS "QuotesJson"
            FROM unnest({ids}, {owners}, {starts}, {ends}) AS r(id, owner_id, start_date, end_date)
            JOIN "SalesProjects" p ON p."OwnerId" = r.owner_id AND p."CompletedDate" BETWEEN r.start_date AND r.end_date
            WHERE p."Stage" = {SalesProjectRules.ClosedStage} AND p."Result" = 'won'
            GROUP BY p."Id"
            """);
    }

    internal async Task<Dictionary<Guid, WonAmounts>> PerformanceTotals(PerformanceRange[] ranges, CancellationToken token)
    {
        var totals = ranges.ToDictionary(r => r.PlanId, _ => default(WonAmounts));
        if (ranges.Length == 0) return totals;
        await foreach (var win in Wins(ranges).AsAsyncEnumerable().WithCancellation(token))
        {
            if (win.ApprovedAmounts() is not { } amounts) continue;
            foreach (var id in win.PlanIds) totals[id] += amounts;
        }
        return totals;
    }

    public async Task<decimal?> ParentAmount(Guid userId, MarketingPeriod period, CancellationToken token)
    {
        if (period.Parent is not { } parent) return null;
        return await db.MarketingPlans.Where(p => p.UserId == userId && p.Kind == parent.Kind && p.Start == parent.Start && p.Version != 0)
            .Select(p => (decimal?)p.OpportunityAmount).SingleOrDefaultAsync(token);
    }

    private sealed record EntryAmount(Guid Id, decimal Amount);

    public async Task<MarketingPlanEntry[]> Entries(Guid userId, CancellationToken token)
    {
        var entries = await db.MarketingPlans.AsNoTracking().Where(p => p.UserId == userId)
            .OrderByDescending(p => p.Start).ThenByDescending(p => p.Kind)
            .Select(p => new MarketingPlanEntry(p.Id, p.Kind, p.Start, new MarketingPeriod(p.Kind, p.Start).End,
                p.Version, p.OpportunityCount, p.OpportunityAmount, p.PerformanceGoal, p.GrossProfitGoal,
                null, null, null, p.ReviewedAt))
            .ToArrayAsync(token);
        var live = entries.Where(e => e.Version != 0).ToArray();
        if (live.Length == 0) return entries;

        // Join each full period independently: a week can extend beyond its parent month or year.
        var ids = live.Select(e => e.Id).ToArray();
        var starts = live.Select(e => BusinessDate.StartUtc(e.Start)).ToArray();
        var exclusiveEnds = live.Select(e => BusinessDate.StartUtc(e.End.AddDays(1))).ToArray();
        var amounts = await db.Database.SqlQuery<EntryAmount>($"""
            SELECT ranges.id AS "Id", SUM(p."OpportunityAmount") AS "Amount"
            FROM unnest({ids}, {starts}, {exclusiveEnds}) AS ranges(id, start_utc, until_utc)
            JOIN "SalesProjects" p ON p."OwnerId" = {userId}
                AND p."CreatedAt" >= ranges.start_utc AND p."CreatedAt" < ranges.until_utc
            WHERE p."OpportunityAmount" IS NOT NULL
            GROUP BY ranges.id
            """).ToDictionaryAsync(row => row.Id, row => row.Amount, token);
        var totals = await PerformanceTotals(
            live.Select(e => new PerformanceRange(e.Id, userId, e.Start, e.End)).ToArray(), token);
        return entries.Select(e => e.Version == 0 ? e : e with
        {
            CompletedAmount = amounts.GetValueOrDefault(e.Id),
            CompletedPerformance = totals[e.Id].Performance,
            CompletedGrossProfit = totals[e.Id].GrossProfit
        }).ToArray();
    }

    internal static string? SearchPattern(string? search) => search?.Trim() is { Length: > 0 } term
        ? $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%" : null;

    private static int[] StagePath(string projectType) => [.. SalesProjectRules.StagePath(SalesProjectRules.IsSimplifiedType(projectType))];

    public async Task<MarketingOptions> Options(string? search, int offset, CancellationToken token)
    {
        // As in the project list, projects.access grants team-wide read access.
        var projects = db.SalesProjects.AsNoTracking().Where(p => p.Stage < SalesProjectRules.ClosedStage);
        if (SearchPattern(search) is { } pattern) projects = projects.Where(p => EF.Functions.ILike(p.Name, pattern, "\\") ||
            EF.Functions.ILike(p.Code, pattern, "\\"));
        var total = await projects.CountAsync(token);
        var items = await projects.OrderByDescending(p => p.UpdatedAt).ThenBy(p => p.Id).Skip(offset).Take(30)
            .Select(p => new MarketingOption(p.Id, p.Name, p.Code, p.Stage, StagePath(p.ProjectType))).ToArrayAsync(token);
        return new(items, total);
    }

    public async Task<string?> SetTargets(MarketingPlan plan, MarketingPlanInput input, CancellationToken token)
    {
        if (plan.Kind != input.Kind) return "不能更改计划所属周期。";
        if (input.TargetError() is { } error) return error;

        // Match project edits' lock order: projects first, then customers and their contacts.
        var previous = plan.Read();
        var projects = await ProjectTargets(input.Projects!, previous.Projects, token);
        if (projects == null) return "请核对项目，并选择记录阶段、该流程的后续阶段或「已完结」。";
        var opportunities = input.OpportunityItems ?? [];
        var breakthroughs = input.Breakthroughs!;
        var customerIds = opportunities.Select(o => o.CustomerId).Union(breakthroughs.Select(b => b.CustomerId)).ToArray();
        var customers = customerIds.Length == 0 ? [] : await db.Customers.FromSql($"""
            SELECT * FROM "Customers" WHERE "Id" = ANY({customerIds}) ORDER BY "Id" FOR SHARE
            """).Select(c => new { c.Id, c.FullName }).ToDictionaryAsync(c => c.Id, c => c.FullName, token);
        if (customers.Count != customerIds.Length || customers.Values.Any(string.IsNullOrWhiteSpace)) return "请选择有效客户。";

        var contactIds = breakthroughs.SelectMany(b => b.ContactIds).Distinct().ToArray();
        var contacts = contactIds.Length == 0 ? [] : await db.CustomerContacts.FromSql($"""
            SELECT * FROM "CustomerContacts" WHERE "CustomerId" = ANY({customerIds}) AND "Id" = ANY({contactIds})
            ORDER BY "Id" FOR SHARE
            """).Select(c => new { c.CustomerId, c.Id, c.Name }).ToDictionaryAsync(c => (c.CustomerId, c.Id), c => c.Name, token);
        var targets = new List<BreakthroughTarget>();
        foreach (var item in breakthroughs)
        {
            var people = new List<MarketingContact>();
            foreach (var id in item.ContactIds)
            {
                if (!contacts.TryGetValue((item.CustomerId, id), out var name) || string.IsNullOrWhiteSpace(name))
                    return "请选择属于该客户的有效联系人。";
                people.Add(new(id, name));
            }
            targets.Add(new(item.CustomerId, customers[item.CustomerId], people.ToArray(), item.Description.Trim()));
        }

        var items = opportunities.Select(o => new MarketingOpportunityItem(o.CustomerId, customers[o.CustomerId],
            o.Name.Trim(), o.Description.Trim(), o.Amount)).ToArray();
        plan.OpportunityCount = items.Length;
        plan.OpportunityAmount = input.OpportunityAmount ?? items.Sum(o => o.Amount);
        plan.PerformanceGoal = input.PerformanceGoal!.Value;
        plan.GrossProfitGoal = input.GrossProfitGoal;
        var next = new MarketingTargets(items, projects, targets.ToArray());
        if (plan.ReviewedAt != null && !SameWork(previous, next)) plan.ReviewedAt = null;
        plan.Write(next);
        return null;
    }

    // Compare the ordered work, not amounts, refreshed display names or the form's selection-time stage.
    private static bool SameWork(MarketingTargets previous, MarketingTargets next)
    {
        static bool Same<T>(T[] before, T[] after, Func<T, T, bool> equal) =>
            before.Length == after.Length && before.Zip(after, equal).All(match => match);

        return Same(previous.OpportunityItems, next.OpportunityItems, (a, b) =>
                a.CustomerId == b.CustomerId && a.Name == b.Name && a.Description == b.Description) &&
            Same(previous.Projects, next.Projects, (a, b) => a.Id == b.Id && a.CurrentStage == b.CurrentStage &&
                a.TargetStage == b.TargetStage && a.StagePath.SequenceEqual(b.StagePath) && a.Description == b.Description) &&
            Same(previous.Breakthroughs, next.Breakthroughs, (a, b) => a.CustomerId == b.CustomerId &&
                a.Description == b.Description && a.Contacts.Select(c => c.Id).Order().SequenceEqual(b.Contacts.Select(c => c.Id).Order()));
    }

    private async Task<ProjectTarget[]?> ProjectTargets(MarketingProjectInput[] requested, ProjectTarget[] previous, CancellationToken token)
    {
        if (requested.Length == 0) return [];
        var ids = requested.Select(p => p.Id).ToArray();
        var selected = await db.SalesProjects.FromSql($"""
            SELECT * FROM "SalesProjects" WHERE "Id" = ANY({ids}) ORDER BY "Id" FOR SHARE
            """).Select(p => new { p.Id, p.Stage, p.ProjectType }).ToDictionaryAsync(p => p.Id, token);
        var saved = previous.ToDictionary(p => p.Id);
        var targets = new List<ProjectTarget>();
        foreach (var item in requested)
        {
            if (!selected.TryGetValue(item.Id, out var project)) return null;
            // Only retained rows use their original snapshot. New or re-added rows use the locked project,
            // not the stage displayed when the user selected it.
            var snapshot = saved.GetValueOrDefault(item.Id);
            if (item.Restart)
            {
                if (snapshot == null) return null;
                snapshot = null;
            }
            var current = snapshot?.CurrentStage ?? project.Stage;
            var path = snapshot?.StagePath ?? StagePath(project.ProjectType);
            var index = Array.IndexOf(path, current);
            if (index < 0 || (item.TargetStage != SalesProjectRules.ClosedStage && Array.IndexOf(path, item.TargetStage) < index))
                return null;
            targets.Add(new(item.Id, current, item.TargetStage, path, item.Description.Trim()));
        }
        return targets.ToArray();
    }

    public async Task<MarketingPlanModel> Details(MarketingPlan plan, DateOnly end, CancellationToken token)
    {
        var from = BusinessDate.StartUtc(plan.Start);
        var until = BusinessDate.StartUtc(end.AddDays(1));
        var opportunities = await db.SalesProjects.AsNoTracking()
            .Where(p => p.OwnerId == plan.UserId && p.CreatedAt >= from && p.CreatedAt < until)
            .OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
            .Select(p => new MarketingOpportunity(p.Id, p.Name, p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt)))
            .ToArrayAsync(token);

        WonAmounts? totals = plan.Version == 0 ? null :
            (await PerformanceTotals([new(plan.Id, plan.UserId, plan.Start, end)], token))[plan.Id];
        var targets = plan.Read();
        var projects = await Projects(targets.Projects, plan.Start, end, token);
        var progress = await BreakthroughProgress.Load(db, targets.Breakthroughs, plan.Start, end, token);
        return new(plan.Id, plan.Kind, plan.Start, end, plan.Version, plan.OpportunityCount, plan.OpportunityAmount,
            plan.PerformanceGoal, plan.GrossProfitGoal, totals?.Performance, totals?.GrossProfit,
            opportunities, targets.OpportunityItems, projects,
            [.. targets.Breakthroughs.Select(b => new MarketingBreakthrough(
                b.CustomerId, b.CustomerName, b.Contacts, b.Description, progress.Latest(b)))], plan.ReviewedAt,
            BusinessDate.FromInstant(plan.CreatedAt) > end);
    }

    private async Task<MarketingProject[]> Projects(ProjectTarget[] targets, DateOnly start, DateOnly end, CancellationToken token)
    {
        if (targets.Length == 0) return [];
        var ids = targets.Select(p => p.Id).ToArray();
        var projects = await db.SalesProjects.AsNoTracking().Where(p => ids.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => new { p.Name, Progress = ProjectProgress.From(p, start, end) }, token);
        return targets.Select(target =>
        {
            var project = projects.GetValueOrDefault(target.Id);
            var progress = project?.Progress ?? default;
            return new MarketingProject(target.Id, project?.Name ?? "项目不存在", progress.FollowUpDate,
                target.CurrentStage, target.TargetStage, target.StagePath, target.Description,
                progress.ActualStage, progress.Completed(target));
        }).ToArray();
    }
}
