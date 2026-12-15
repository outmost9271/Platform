using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Models.Request.MarketingPlans;

namespace Platform.Web.Services;

internal readonly record struct MarketingPeriod(string Kind, DateOnly Start)
{
    private int Days => Kind == "week" ? 7 : DateTime.DaysInMonth(Start.Year, Start.Month);
    public DateOnly End => Start.AddDays(Days - 1);

    public static MarketingPeriod? From(string kind, string date)
    {
        if (kind is not ("week" or "month") ||
            !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return null;

        var start = kind == "week" ? day.AddDays(-(((int)day.DayOfWeek + 6) % 7)) : day.AddDays(1 - day.Day);
        var period = new MarketingPeriod(kind, start);
        // Both midnight boundaries must be representable as UTC instants.
        if (start == DateOnly.MinValue || start.DayNumber + period.Days > DateOnly.MaxValue.DayNumber) return null;
        return period;
    }
}

internal sealed class MarketingPlanService(AppDbContext db)
{
    public Task<MarketingPlanEntry[]> Entries(Guid userId, CancellationToken token) =>
        db.MarketingPlans.AsNoTracking().Where(p => p.UserId == userId)
            .OrderByDescending(p => p.Start).ThenByDescending(p => p.Kind)
            .Select(p => new MarketingPlanEntry(p.Id, p.Kind, p.Start, new MarketingPeriod(p.Kind, p.Start).End,
                p.Version, p.OpportunityCount, p.OpportunityAmount))
            .ToArrayAsync(token);

    public async Task<bool> CanAccessChannels(Guid userId, CancellationToken token) =>
        (await db.Users.FindAsync([userId], token))?.Role == Role.Admin ||
        await PermissionCatalog.HasGrantAsync(db, userId, PermissionCatalog.ChannelsAccess, token);

    public async Task<MarketingOptions> Options(string type, string? search, int offset, CancellationToken token)
    {
        var term = search?.Trim() ?? "";
        var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
        IQueryable<MarketingOption> query;
        if (type == "channel")
        {
            var channels = db.Channels.AsNoTracking();
            if (term.Length > 0) channels = channels.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\"));
            query = channels.OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
                .Select(c => new MarketingOption(c.Id, c.FullName, 0, ""));
        }
        else
        {
            // As in the project list, projects.access grants team-wide read access.
            var projects = db.SalesProjects.AsNoTracking().Where(p => p.Stage != 6);
            if (term.Length > 0) projects = projects.Where(p => EF.Functions.ILike(p.Name, pattern, "\\") ||
                EF.Functions.ILike(p.Code, pattern, "\\"));
            query = projects.OrderByDescending(p => p.UpdatedAt).ThenBy(p => p.Id)
                .Select(p => new MarketingOption(p.Id, p.Name, p.OpportunityAmount, p.Code));
        }
        var total = await query.CountAsync(token);
        return new(await query.Skip(offset).Take(30).ToArrayAsync(token), total);
    }

    // Only newly selected rows need to be valid and locked until the plan is saved.
    // Retaining a completed project or a deleted channel must not block unrelated edits.
    public async Task<string?> SetTargets(MarketingPlan plan, MarketingPlanInput input, bool canAccessChannels,
        CancellationToken token)
    {
        var previous = plan.Version == 0 ? new MarketingTargets([], [], []) : plan.Read();
        var projectIds = input.ProjectIds.Distinct().ToArray();
        var projects = previous.Projects.ToDictionary(p => p.Id);
        var addedProjects = projectIds.Except(projects.Keys).ToArray();
        if (addedProjects.Length > 0)
        {
            var selected = await db.SalesProjects.FromSql($"""
                SELECT * FROM "SalesProjects" WHERE "Id" = ANY({addedProjects}) AND "Stage" <> 6 FOR SHARE
                """).Select(p => new ProjectTarget(p.Id, p.OpportunityAmount)).ToArrayAsync(token);
            if (selected.Length != addedProjects.Length) return "请选择有效的未完结项目。";
            foreach (var target in selected) projects.Add(target.Id, target);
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

        plan.OpportunityCount = input.OpportunityCount;
        plan.OpportunityAmount = input.OpportunityAmount;
        plan.Write(new(projectIds.Select(id => projects[id]).ToArray(), channelTargets,
            input.Tasks.Select(t => t with { Title = t.Title.Trim() }).ToArray()));
        return null;
    }

    public async Task<MarketingPlanModel> Details(MarketingPlan plan, DateOnly end, bool canAccessChannels, CancellationToken token)
    {
        var targets = plan.Read();
        var from = BusinessDate.StartUtc(plan.Start);
        var until = BusinessDate.StartUtc(end.AddDays(1));
        var opportunities = await db.SalesProjects.AsNoTracking()
            .Where(p => p.OwnerId == plan.UserId && p.CreatedAt >= from && p.CreatedAt < until)
            .OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
            .Select(p => new MarketingOpportunity(p.Id, p.Name, p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt)))
            .ToArrayAsync(token);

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
            return new MarketingProject(target.Id, project?.Name ?? "项目已失效", target.Amount, latest);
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
        return await db.Channels.Where(c => ids.Contains(c.Id))
            .Select(c => new MarketingChannel(c.Id, c.FullName, db.ChannelFollowUps
                .Where(f => f.ChannelId == c.Id && f.Date >= start && f.Date <= end).Max(f => (DateOnly?)f.Date), false))
            .ToDictionaryAsync(c => c.Id, token);
    }
}
