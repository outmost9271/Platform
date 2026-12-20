using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingBoardSelection(Guid? GroupId, Guid? MemberId)
{
    public static MarketingBoardSelection? ForDetails(string scope, Guid? groupId, Guid? memberId) => scope switch
    {
        "personal" when groupId == null && memberId == null => new(null, null),
        "team" when groupId is Guid group && group != Guid.Empty && memberId != Guid.Empty => new(group, memberId),
        _ => null
    };
}

internal sealed class MarketingBoardService(AppDbContext db, Guid actorId)
{
    private readonly MarketingPlanService planService = new(db);
    private IQueryable<UserInfo> ActiveUsers => MarketingAccess.ActiveUsers(db);

    private IQueryable<Department> Groups(MarketingAccess access) => db.Departments.AsNoTracking()
        .Where(d => access.IsAdmin || d.Id == access.PrimaryGroupId || d.LeaderId == actorId)
        .OrderBy(d => d.SortOrder).ThenBy(d => d.Name).ThenBy(d => d.Id);

    private sealed record BoardPerson(Guid Id, string Name);

    private static string DisplayName(string realName, string? userName)
    {
        var name = realName.Trim();
        var account = userName?.Trim() ?? "";
        if (name.Length == 0 || name == account) return account;
        return account.Length == 0 ? name : $"{name}（{account}）";
    }

    private sealed record BoardRange(BoardPerson[] People, bool CanUseChannels, IQueryable<MarketingPlan> Plans)
    {
        public IQueryable<MarketingPlan> At(MarketingPeriod period) => Plans.Where(p => p.Kind == period.Kind && p.Start == period.Start);
        public IQueryable<MarketingPlan> FilledPlans(MarketingPeriod period) => At(period).Where(p => p.Version != 0);
    }

    private async Task<BoardRange> LoadRange(IQueryable<UserInfo> users, MarketingAccess access, CancellationToken token)
    {
        var people = await users.OrderBy(u => u.RealName).ThenBy(u => u.UserName).ThenBy(u => u.Id)
            .Select(u => new BoardPerson(u.Id, DisplayName(u.RealName, u.UserName))).ToArrayAsync(token);
        var userIds = people.Select(u => u.Id).ToArray();
        return new(people, access.CanUseChannels, db.MarketingPlans.AsNoTracking().Where(p => userIds.Contains(p.UserId)));
    }

    private async Task<BoardRange?> Resolve(MarketingBoardSelection selection, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return null;
        if (selection.GroupId is not Guid groupId)
            return await LoadRange(ActiveUsers.Where(u => u.Id == actorId), access, token);

        if (!await Groups(access).AnyAsync(d => d.Id == groupId, token)) return null;
        var users = ActiveUsers.Where(u => u.PrimaryDepartmentId == groupId);
        if (selection.MemberId is Guid memberId) users = users.Where(u => u.Id == memberId);
        var range = await LoadRange(users, access, token);
        // Empty groups are valid, but a requested member must belong to this group even for admins.
        return selection.MemberId != null && range.People.Length == 0 ? null : range;
    }

    public async Task<MarketingBoardOverview?> Overview(MarketingPeriod week, Guid? groupId, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return null;
        var users = ActiveUsers;
        var groups = await Groups(access).Select(d => new
        {
            d.Id, d.Name,
            HasPeers = groupId == null && users.Any(u => u.PrimaryDepartmentId == d.Id && u.Id != actorId)
        }).ToArrayAsync(token);
        if (groupId != null && !groups.Any(g => g.Id == groupId)) return null;
        // Admins prefer a team with other people over a primary group containing only themselves.
        groupId ??= groups.OrderByDescending(g => access.IsAdmin && g.HasPeers)
            .ThenByDescending(g => g.Id == access.PrimaryGroupId).ThenByDescending(g => g.HasPeers).FirstOrDefault()?.Id;

        // Include the viewer once in each batch, even when the selected group does not contain them.
        var selected = users.Where(u => u.Id == actorId || (groupId != null && u.PrimaryDepartmentId == groupId));
        var range = await LoadRange(selected, access, token);
        var periods = week.Hierarchy().ToDictionary(p => p.Kind);
        var year = periods["year"];
        var quarter = periods["quarter"];
        var month = periods["month"];
        var plans = await range.At(year).Concat(range.At(quarter)).Concat(range.At(month)).Concat(range.At(week))
            .ToArrayAsync(token);
        var performance = await planService.PerformanceTotals(plans.Where(p => p.Version != 0)
            .Select(p => new PerformanceRange(p.Id, p.UserId, p.Start, periods[p.Kind].End)).ToArray(), token);
        var summaries = new Dictionary<(Guid UserId, string Kind), MarketingBoardSummary>();
        foreach (var batch in plans.GroupBy(p => p.Kind))
        {
            var filled = batch.Where(p => p.Version != 0).ToArray();
            var metrics = await Metrics(filled, periods[batch.Key], performance, range.CanUseChannels, token);
            foreach (var plan in batch)
                summaries[(plan.UserId, plan.Kind)] = plan.Version == 0 ? new("pending", null) : new("filled", metrics[plan.UserId]);
        }

        static MarketingBoardPeriod Describe(MarketingPeriod p) => new(p.Kind, p.Start, p.End);
        MarketingBoardSummary Summary(Guid id, string kind) => summaries.GetValueOrDefault((id, kind)) ?? new("missing", null);
        MarketingBoardMember Member(BoardPerson p) => new(p.Id, p.Name,
            Summary(p.Id, "year"), Summary(p.Id, "quarter"), Summary(p.Id, "month"), Summary(p.Id, "week"));
        var personal = Member(range.People.Single(p => p.Id == actorId));
        var isMember = groupId != null && groupId == access.PrimaryGroupId;
        var members = range.People.Where(p => isMember || p.Id != actorId).Select(Member).ToArray();
        return new(groups.Select(g => new MarketingBoardGroup(g.Id, g.Name)).ToArray(), groupId, access.CanUseChannels,
            new(Describe(year), Describe(quarter), Describe(month), Describe(week)), personal, members);
    }

    private IQueryable<SalesProject> Opportunities(Guid[] owners, MarketingPeriod period)
    {
        var from = BusinessDate.StartUtc(period.Start);
        var until = BusinessDate.StartUtc(period.End.AddDays(1));
        return db.SalesProjects.AsNoTracking().Where(p => owners.Contains(p.OwnerId) && p.CreatedAt >= from && p.CreatedAt < until);
    }

    private async Task<Dictionary<Guid, MarketingBoardMetrics>> Metrics(MarketingPlan[] plans, MarketingPeriod period,
        IReadOnlyDictionary<Guid, decimal> performance, bool canUseChannels, CancellationToken token)
    {
        if (plans.Length == 0) return [];
        MarketingBoardPerformance Performance(MarketingPlan plan) => new(performance[plan.Id], plan.PerformanceTarget);
        var query = Opportunities(plans.Select(p => p.UserId).ToArray(), period);
        if (period.Kind != "week")
        {
            var amounts = await query.GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Amount = g.Sum(p => p.OpportunityAmount) })
                .ToDictionaryAsync(g => g.OwnerId, g => g.Amount, token);
            // Keep the metrics shape and visibility contract without counting weekly work or opportunities.
            return plans.ToDictionary(p => p.UserId, p => new MarketingBoardMetrics(
                new(0, 0, amounts.GetValueOrDefault(p.UserId), p.OpportunityAmount), Performance(p),
                new(0, 0), canUseChannels ? new(0, 0) : null, new(0, 0)));
        }

        var targets = plans.ToDictionary(p => p.UserId, p => p.Read());
        var opportunities = await query
            .GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount) })
            .ToDictionaryAsync(g => g.OwnerId, token);

        // Look up each project once, but count its follow-up separately for each plan.
        var projectIds = targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray();
        var projects = await FollowedProjects(projectIds, period.Start, period.End, token);
        var channels = canUseChannels ? await SelectedChannels(targets.Values, period, token) : null;

        return plans.ToDictionary(plan => plan.UserId, plan =>
        {
            var actual = opportunities.GetValueOrDefault(plan.UserId);
            var target = targets[plan.UserId];
            return new MarketingBoardMetrics(
                new(actual?.Count ?? 0, plan.OpportunityCount, actual?.Amount ?? 0, plan.OpportunityAmount), Performance(plan),
                new(target.Projects.Count(p => projects.Contains(p.Id)), target.Projects.Length),
                channels == null ? null : new(target.Channels.Count(c => channels.GetValueOrDefault(c.Id)?.FollowUpDate != null),
                    target.Channels.Length),
                new(target.Tasks.Count(t => t.Completed), target.Tasks.Length));
        });
    }

    private async Task<HashSet<Guid>> FollowedProjects(Guid[] ids, DateOnly start, DateOnly end, CancellationToken token)
    {
        var followed = new HashSet<Guid>();
        if (ids.Length == 0) return followed;
        // Follow-ups are embedded in project content. Stream the batch instead of retaining all project histories.
        var projects = db.SalesProjects.AsNoTracking().Where(p => ids.Contains(p.Id)).AsAsyncEnumerable();
        await foreach (var project in projects.WithCancellation(token))
            if (MarketingPlanService.LatestFollowUp(project, start, end) != null) followed.Add(project.Id);
        return followed;
    }

    public async Task<MarketingBoardDetails?> Details(MarketingPeriod period, MarketingBoardSelection selection,
        string dimension, CancellationToken token)
    {
        var range = await Resolve(selection, token);
        if (range == null || (dimension == "channels" && !range.CanUseChannels)) return null;
        var items = dimension switch
        {
            "opportunities" => await OpportunityDetails(range, period, token),
            "performance" => await PerformanceDetails(range, period, token),
            _ => await WorkDetails(range, period, dimension, token)
        };
        return new(period.Kind, period.Start, period.End, dimension, items);
    }

    private async Task<MarketingBoardDetail[]> OpportunityDetails(BoardRange range, MarketingPeriod period, CancellationToken token)
    {
        var owners = await range.FilledPlans(period).Select(p => p.UserId).ToArrayAsync(token);
        if (owners.Length == 0) return [];
        var names = range.People.ToDictionary(u => u.Id, u => u.Name);
        var projects = from p in Opportunities(owners, period)
            join c in db.Customers on p.CustomerId equals c.Id
            orderby p.CreatedAt descending, p.Id
            select new { p.OwnerId, p.Id, p.Name, p.Code, c.FullName, p.OpportunityAmount, p.CreatedAt };
        var items = new List<MarketingBoardDetail>();
        await foreach (var p in projects.AsAsyncEnumerable().WithCancellation(token))
            items.Add(new("opportunities", p.OwnerId, names[p.OwnerId], p.Id, p.Name, p.Code, p.FullName,
                p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt), true));
        return items.ToArray();
    }

    private async Task<MarketingBoardDetail[]> PerformanceDetails(BoardRange range, MarketingPeriod period, CancellationToken token)
    {
        var ranges = await range.FilledPlans(period)
            .Select(p => new PerformanceRange(p.Id, p.UserId, p.Start, period.End)).ToArrayAsync(token);
        if (ranges.Length == 0) return [];
        var names = range.People.ToDictionary(u => u.Id, u => u.Name);
        var wins = from p in planService.Wins(ranges)
            join c in db.Customers on p.CustomerId equals c.Id
            orderby p.CompletedDate descending, p.Id
            select new { Project = p, c.FullName };
        var items = new List<MarketingBoardDetail>();
        await foreach (var row in wins.AsAsyncEnumerable().WithCancellation(token))
        {
            var p = row.Project;
            if (p.ApprovedAmount() is decimal amount)
                items.Add(new("performance", p.OwnerId, names[p.OwnerId], p.Id, p.Name, p.Code, row.FullName,
                    amount, p.CompletedDate, true));
        }
        return items.ToArray();
    }

    private sealed record ProjectProgress(string Name, string Code, string CustomerName, DateOnly? Date);

    private async Task<Dictionary<Guid, ProjectProgress>> SelectedProjects(Guid[] ids, MarketingPeriod period, CancellationToken token)
    {
        if (ids.Length == 0) return [];
        var selected = from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where ids.Contains(p.Id)
            select new { Project = p, c.FullName };
        return await selected.ToDictionaryAsync(row => row.Project.Id, row => new ProjectProgress(row.Project.Name,
            row.Project.Code, row.FullName, MarketingPlanService.LatestFollowUp(row.Project, period.Start, period.End)), token);
    }

    private Task<Dictionary<Guid, MarketingChannel>> SelectedChannels(IEnumerable<MarketingTargets> targets,
        MarketingPeriod period, CancellationToken token) =>
        planService.ChannelProgress(targets.SelectMany(t => t.Channels).Select(c => c.Id).Distinct().ToArray(),
            period.Start, period.End, token);

    private async Task<MarketingBoardDetail[]> WorkDetails(BoardRange range, MarketingPeriod period, string dimension,
        CancellationToken token)
    {
        var targets = await range.FilledPlans(period).ToDictionaryAsync(p => p.UserId, p => p.Read(), token);
        if (targets.Count == 0) return [];
        var projects = dimension is "projects" or "execution"
            ? await SelectedProjects(targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray(), period, token)
            : null;
        var channels = range.CanUseChannels && dimension is ("channels" or "execution")
            ? await SelectedChannels(targets.Values, period, token)
            : null;

        // Expand shared records once per plan, in board member order and then saved target order.
        var items = new List<MarketingBoardDetail>();
        foreach (var user in range.People)
        {
            if (!targets.TryGetValue(user.Id, out var target)) continue;
            if (projects != null)
                foreach (var p in target.Projects)
                {
                    var current = projects.GetValueOrDefault(p.Id);
                    items.Add(new("projects", user.Id, user.Name, p.Id, current?.Name ?? "项目已失效", current?.Code,
                        current?.CustomerName, null, current?.Date, current?.Date != null));
                }
            if (channels != null)
                foreach (var c in target.Channels)
                {
                    var current = channels.GetValueOrDefault(c.Id);
                    items.Add(new("channels", user.Id, user.Name, c.Id, current?.Name ?? c.Name, null, null, null,
                        current?.FollowUpDate, current?.FollowUpDate != null, current == null));
                }
            if (dimension is "tasks" or "execution")
                foreach (var task in target.Tasks)
                    items.Add(new("tasks", user.Id, user.Name, null, task.Title, null, null, null, null, task.Completed));
        }
        return items.ToArray();
    }
}
