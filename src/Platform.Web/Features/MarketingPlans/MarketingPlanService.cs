using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.MarketingPlans;

internal readonly record struct MarketingPeriod(string Kind, DateOnly Start)
{
    private int LastMonth => Kind switch { "year" => 12, "quarter" => Start.Month + 2, _ => Start.Month };
    public DateOnly End => Kind == "week" ? Start.AddDays(6) : new(Start.Year, LastMonth, DateTime.DaysInMonth(Start.Year, LastMonth));

    private static MarketingPeriod Containing(string kind, DateOnly day) => new(kind, kind switch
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

internal sealed class MarketingPlanService(AppDbContext db)
{
    // Do not fetch legacy monthly work or count goals for either personal details or the board.
    public static IQueryable<MarketingPlan> ForDisplay(IQueryable<MarketingPlan> plans, MarketingPeriod period) =>
        period.Kind == "week" ? plans : plans.Select(p => new MarketingPlan
        {
            Id = p.Id, UserId = p.UserId, Kind = p.Kind, Start = p.Start, Version = p.Version, OpportunityAmount = p.OpportunityAmount
        });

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
                p.Version, p.Kind == "week" ? p.OpportunityCount : 0, p.OpportunityAmount, null))
            .ToArrayAsync(token);
        var filled = entries.Where(e => e.Version != 0).ToArray();
        if (filled.Length == 0) return entries;

        // Join each full period independently: a week can extend beyond its parent month or year.
        var ids = filled.Select(e => e.Id).ToArray();
        var starts = filled.Select(e => BusinessDate.StartUtc(e.Start)).ToArray();
        var exclusiveEnds = filled.Select(e => BusinessDate.StartUtc(e.End.AddDays(1))).ToArray();
        var amounts = await db.Database.SqlQuery<EntryAmount>($"""
            SELECT ranges.id AS "Id", SUM(p."OpportunityAmount") AS "Amount"
            FROM unnest({ids}, {starts}, {exclusiveEnds}) AS ranges(id, start_utc, until_utc)
            JOIN "SalesProjects" p ON p."OwnerId" = {userId}
                AND p."CreatedAt" >= ranges.start_utc AND p."CreatedAt" < ranges.until_utc
            GROUP BY ranges.id
            """).ToDictionaryAsync(row => row.Id, row => row.Amount, token);
        return entries.Select(e => e.Version == 0 ? e : e with { CompletedAmount = amounts.GetValueOrDefault(e.Id) }).ToArray();
    }

    public async Task<bool> CanAccessChannels(Guid userId, CancellationToken token) =>
        (await db.Users.FindAsync([userId], token))?.Role == Role.Admin ||
        await PermissionCatalog.HasGrantAsync(db, userId, PermissionCatalog.ChannelsAccess, token);

    internal static string? SearchPattern(string? search) => search?.Trim() is { Length: > 0 } term
        ? $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%" : null;

    public async Task<MarketingOptions> Options(string type, string? search, int offset, CancellationToken token)
    {
        var pattern = SearchPattern(search);
        IQueryable<MarketingOption> query;
        if (type == "channel")
        {
            var channels = db.Channels.AsNoTracking();
            if (pattern != null) channels = channels.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\"));
            query = channels.OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
                .Select(c => new MarketingOption(c.Id, c.FullName, ""));
        }
        else
        {
            // As in the project list, projects.access grants team-wide read access.
            var projects = db.SalesProjects.AsNoTracking().Where(p => p.Stage != 6);
            if (pattern != null) projects = projects.Where(p => EF.Functions.ILike(p.Name, pattern, "\\") ||
                EF.Functions.ILike(p.Code, pattern, "\\"));
            query = projects.OrderByDescending(p => p.UpdatedAt).ThenBy(p => p.Id)
                .Select(p => new MarketingOption(p.Id, p.Name, p.Code));
        }
        var total = await query.CountAsync(token);
        return new(await query.Skip(offset).Take(30).ToArrayAsync(token), total);
    }

    // Only newly selected rows need to be valid and locked until the plan is saved.
    // Retaining a completed project or a deleted channel must not block unrelated edits.
    public async Task<string?> SetTargets(MarketingPlan plan, MarketingPlanInput input, bool canAccessChannels,
        CancellationToken token)
    {
        if (plan.Kind != "week")
        {
            // Historical monthly plans may still contain work and a count. Leave both columns untouched.
            plan.OpportunityAmount = input.OpportunityAmount;
            return null;
        }

        if (input.OpportunityCount is not int count || input.ProjectIds == null || input.ChannelIds == null || input.Tasks == null)
            return "请完整提交周计划的商机数量、项目、渠道和其他工作。";
        var previous = plan.Version == 0 ? new MarketingTargets([], [], []) : plan.Read();
        var projectIds = input.ProjectIds.Distinct().ToArray();
        var addedProjects = projectIds.Except(previous.Projects.Select(p => p.Id)).ToArray();
        if (addedProjects.Length > 0)
        {
            var selected = await db.SalesProjects.FromSql($"""
                SELECT * FROM "SalesProjects" WHERE "Id" = ANY({addedProjects}) AND "Stage" <> 6 FOR SHARE
                """).Select(p => p.Id).ToArrayAsync(token);
            if (selected.Length != addedProjects.Length) return "请选择有效的未完结项目。";
        }

        var channelTargets = previous.Channels;
        if (canAccessChannels)
        {
            var channelIds = input.ChannelIds.Distinct().ToArray();
            var channels = previous.Channels.ToDictionary(c => c.Id);
            var addedChannels = channelIds.Except(channels.Keys).ToArray();
            if (addedChannels.Length > 0)
            {
                var selected = await db.Channels.FromSql($"""
                    SELECT * FROM "Channels" WHERE "Id" = ANY({addedChannels}) FOR SHARE
                    """).Select(c => new ChannelTarget(c.Id, c.FullName)).ToArrayAsync(token);
                if (selected.Length != addedChannels.Length) return "请选择有效渠道。";
                foreach (var target in selected) channels.Add(target.Id, target);
            }
            channelTargets = channelIds.Select(id => channels[id]).ToArray();
        }

        plan.OpportunityCount = count;
        plan.OpportunityAmount = input.OpportunityAmount;
        plan.Write(new(projectIds.Select(id => new ProjectTarget(id)).ToArray(), channelTargets,
            input.Tasks.Select(t => t with { Title = t.Title.Trim() }).ToArray()));
        return null;
    }

    public async Task<MarketingPlanModel> Details(MarketingPlan plan, DateOnly end, bool canAccessChannels, CancellationToken token)
    {
        var from = BusinessDate.StartUtc(plan.Start);
        var until = BusinessDate.StartUtc(end.AddDays(1));
        var opportunities = await db.SalesProjects.AsNoTracking()
            .Where(p => p.OwnerId == plan.UserId && p.CreatedAt >= from && p.CreatedAt < until)
            .OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
            .Select(p => new MarketingOpportunity(p.Id, p.Name, p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt)))
            .ToArrayAsync(token);

        if (plan.Kind != "week")
            return new(plan.Id, plan.Kind, plan.Start, end, plan.Version, 0, plan.OpportunityAmount, opportunities, [], [], []);

        var targets = plan.Read();
        var projects = await Projects(targets.Projects, plan.Start, end, token);
        var channels = canAccessChannels ? await Channels(targets.Channels, plan.Start, end, token) : [];
        return new(plan.Id, plan.Kind, plan.Start, end, plan.Version, plan.OpportunityCount, plan.OpportunityAmount,
            opportunities, projects, channels, targets.Tasks);
    }

    internal static DateOnly? LatestFollowUp(SalesProject project, DateOnly start, DateOnly end) =>
        project.Read().FollowUps.Where(f => f.Date >= start && f.Date <= end).Max(f => (DateOnly?)f.Date);

    private async Task<MarketingProject[]> Projects(ProjectTarget[] targets, DateOnly start, DateOnly end, CancellationToken token)
    {
        if (targets.Length == 0) return [];
        var ids = targets.Select(p => p.Id).ToArray();
        var projects = await db.SalesProjects.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, token);
        return targets.Select(target =>
        {
            var project = projects.GetValueOrDefault(target.Id);
            var latest = project == null ? null : LatestFollowUp(project, start, end);
            return new MarketingProject(target.Id, project?.Name ?? "项目已失效", latest);
        }).ToArray();
    }

    private async Task<MarketingChannel[]> Channels(ChannelTarget[] targets, DateOnly start, DateOnly end, CancellationToken token)
    {
        var channels = await ChannelProgress(targets.Select(c => c.Id).ToArray(), start, end, token);
        return targets.Select(c => channels.GetValueOrDefault(c.Id) ?? new MarketingChannel(c.Id, c.Name, null, true)).ToArray();
    }

    internal async Task<Dictionary<Guid, MarketingChannel>> ChannelProgress(Guid[] ids, DateOnly start, DateOnly end,
        CancellationToken token)
    {
        if (ids.Length == 0) return [];
        return await WithChannelProgress(db.Channels.Where(c => ids.Contains(c.Id)), start, end)
            .ToDictionaryAsync(c => c.Id, token);
    }

    internal IQueryable<MarketingChannel> WithChannelProgress(IQueryable<Channel> channels, DateOnly start, DateOnly end) =>
        channels.Select(c => new MarketingChannel(c.Id, c.FullName, db.ChannelFollowUps
            .Where(f => f.ChannelId == c.Id && f.Date >= start && f.Date <= end).Max(f => (DateOnly?)f.Date), false));
}
