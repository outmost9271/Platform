using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingBoardSelection(Guid? GroupId, Guid[] UserIds)
{
    public static MarketingBoardSelection? ForDetails(Guid actorId, string scope, Guid? groupId, Guid? memberId)
    {
        if (scope is not ("personal" or "team") || From(actorId, scope, groupId, null) is not { } selection) return null;
        if (memberId is not Guid member) return selection;
        return scope == "team" && member != Guid.Empty ? new(groupId, [member]) : null;
    }

    public static MarketingBoardSelection? From(Guid actorId, string scope, Guid? groupId, string? ids)
    {
        if (scope == "personal" && groupId == null && ids == null) return new(null, [actorId]);
        if (scope == "team" && groupId is Guid group && group != Guid.Empty && ids == null) return new(group, []);
        if (scope != "custom" || groupId != null || ids == null) return null;

        var parts = ids.Split(',');
        if (parts.Length > 100) return null;
        var users = new HashSet<Guid>();
        foreach (var part in parts)
        {
            if (!Guid.TryParse(part, out var id) || id == Guid.Empty) return null;
            users.Add(id);
        }
        return new(null, users.ToArray());
    }
}

internal sealed class MarketingBoardService(AppDbContext db, Guid actorId)
{
    private sealed record Access(Guid? PrimaryGroupId, bool IsAdmin, bool CanUseChannels);
    private IQueryable<UserInfo> ActiveUsers => db.Users.AsNoTracking().Where(u => u.EmailConfirmed && !u.IsDisabled);

    private IQueryable<Department> Groups(Access access) => db.Departments.AsNoTracking()
        .Where(d => access.IsAdmin || d.Id == access.PrimaryGroupId || d.LeaderId == actorId)
        .OrderBy(d => d.SortOrder).ThenBy(d => d.Name).ThenBy(d => d.Id);

    // Peer visibility only applies to a specific team, never to arbitrary custom selections.
    private IQueryable<UserInfo> CustomPeople(Access access) => access.IsAdmin ? ActiveUsers :
        ActiveUsers.Where(u => u.Id == actorId || (u.PrimaryDepartment != null && u.PrimaryDepartment.LeaderId == actorId));

    // Resolve authorization inside the same snapshot as membership and performance, not from a previous scope response.
    private async Task<Access?> CurrentAccess(CancellationToken token)
    {
        var actor = await ActiveUsers.Where(u => u.Id == actorId)
            .Select(u => new { u.Role, u.PrimaryDepartmentId }).SingleOrDefaultAsync(token);
        if (actor == null) return null;
        if (actor.Role == Role.Admin) return new(actor.PrimaryDepartmentId, true, true);
        if (actor.Role != Role.User) return null;

        var grants = await PermissionCatalog.GrantedCodes(db, actorId).Distinct().ToArrayAsync(token);
        if (!grants.Contains(PermissionCatalog.ProjectsAccess)) return null;
        return new(actor.PrimaryDepartmentId, false, grants.Contains(PermissionCatalog.ChannelsAccess));
    }

    private static string DisplayName(string realName, string? userName)
    {
        var name = realName.Trim();
        var account = userName?.Trim() ?? "";
        if (name.Length == 0 || name == account) return account;
        return account.Length == 0 ? name : $"{name}（{account}）";
    }

    private static Task<MarketingBoardPerson[]> People(IQueryable<UserInfo> users, CancellationToken token) =>
        users.OrderBy(u => u.RealName).ThenBy(u => u.UserName).ThenBy(u => u.Id)
            .Select(u => new MarketingBoardPerson(u.Id, DisplayName(u.RealName, u.UserName),
                u.PrimaryDepartment == null ? null : u.PrimaryDepartment.Name)).ToArrayAsync(token);

    public async Task<MarketingBoardScope?> Scope(CancellationToken token)
    {
        var access = await CurrentAccess(token);
        if (access == null) return null;
        var groups = await Groups(access).Select(d => new MarketingBoardGroup(d.Id, d.Name)).ToArrayAsync(token);
        return new(groups, await People(CustomPeople(access), token));
    }

    private sealed record BoardRange(MarketingBoardPerson[] People, bool CanUseChannels, IQueryable<MarketingPlan> Plans)
    {
        public IQueryable<MarketingPlan> At(MarketingPeriod period) => Plans.Where(p => p.Kind == period.Kind && p.Start == period.Start);
        public IQueryable<MarketingPlan> FilledPlans(MarketingPeriod period) => At(period).Where(p => p.Version != 0);
    }

    private async Task<BoardRange> LoadRange(IQueryable<UserInfo> users, Access access, CancellationToken token)
    {
        var people = await People(users, token);
        var userIds = people.Select(u => u.Id).ToArray();
        return new(people, access.CanUseChannels, db.MarketingPlans.AsNoTracking().Where(p => userIds.Contains(p.UserId)));
    }

    private async Task<BoardRange?> Resolve(MarketingBoardSelection selection, CancellationToken token)
    {
        var access = await CurrentAccess(token);
        if (access == null) return null;
        IQueryable<UserInfo> users;
        if (selection.GroupId is Guid groupId)
        {
            // An authorized empty team is distinct from a group the viewer cannot access.
            if (!await Groups(access).AnyAsync(d => d.Id == groupId, token)) return null;
            users = ActiveUsers.Where(u => u.PrimaryDepartmentId == groupId);
        }
        else users = CustomPeople(access);
        // A member filter narrows the selected team even for administrators and leaders of multiple groups.
        var filterUsers = selection.GroupId == null || selection.UserIds.Length > 0;
        if (filterUsers) users = users.Where(u => selection.UserIds.Contains(u.Id));
        var range = await LoadRange(users, access, token);
        return filterUsers && range.People.Length != selection.UserIds.Length ? null : range;
    }

    public async Task<MarketingBoardOverview?> Overview(MarketingPeriod week, Guid? groupId, CancellationToken token)
    {
        var access = await CurrentAccess(token);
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
        var month = week.Parent!.Value;
        var quarter = month.Parent!.Value;
        var year = quarter.Parent!.Value;
        var years = await Summaries(range, year, token);
        var quarters = await Summaries(range, quarter, token);
        var months = await Summaries(range, month, token);
        var weeks = await Summaries(range, week, token);

        static MarketingBoardPeriod Describe(MarketingPeriod p) => new(p.Kind, p.Start, p.End);
        MarketingBoardMember Member(MarketingBoardPerson p) =>
            new(p.Id, p.Name, years[p.Id], quarters[p.Id], months[p.Id], weeks[p.Id]);
        var personal = Member(range.People.Single(p => p.Id == actorId));
        var isMember = groupId != null && groupId == access.PrimaryGroupId;
        var members = range.People.Where(p => isMember || p.Id != actorId).Select(Member).ToArray();
        return new(groups.Select(g => new MarketingBoardGroup(g.Id, g.Name)).ToArray(), groupId, access.CanUseChannels,
            new(Describe(year), Describe(quarter), Describe(month), Describe(week)), personal, members);
    }

    private async Task<Dictionary<Guid, MarketingBoardSummary>> Summaries(BoardRange range, MarketingPeriod period, CancellationToken token)
    {
        var plans = await MarketingPlanService.ForDisplay(range.At(period), period).ToDictionaryAsync(p => p.UserId, token);
        var filled = plans.Values.Where(p => p.Version != 0).ToArray();
        var metrics = await Metrics(filled, period, range.CanUseChannels, token);
        return range.People.ToDictionary(person => person.Id, person =>
        {
            var totals = metrics.GetValueOrDefault(person.Id);
            var status = totals != null ? "filled" : plans.ContainsKey(person.Id) ? "pending" : "missing";
            return new MarketingBoardSummary(status, totals);
        });
    }

    public async Task<MarketingBoard?> Board(MarketingPeriod period, MarketingBoardSelection selection, CancellationToken token)
    {
        var range = await Resolve(selection, token);
        if (range == null) return null;
        var summaries = await Summaries(range, period, token);
        var items = range.People.Select(p => new MarketingBoardItem(p.Id, p.Name,
            summaries[p.Id].Status, summaries[p.Id].Metrics)).ToArray();
        return new(period.Kind, period.Start, period.End, range.CanUseChannels, items);
    }

    private IQueryable<SalesProject> Opportunities(Guid[] owners, MarketingPeriod period)
    {
        var from = BusinessDate.StartUtc(period.Start);
        var until = BusinessDate.StartUtc(period.End.AddDays(1));
        return db.SalesProjects.AsNoTracking().Where(p => owners.Contains(p.OwnerId) && p.CreatedAt >= from && p.CreatedAt < until);
    }

    private async Task<Dictionary<Guid, MarketingBoardMetrics>> Metrics(MarketingPlan[] plans, MarketingPeriod period,
        bool canUseChannels, CancellationToken token)
    {
        if (plans.Length == 0) return [];
        var query = Opportunities(plans.Select(p => p.UserId).ToArray(), period);
        if (period.Kind != "week")
        {
            var amounts = await query.GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Amount = g.Sum(p => p.OpportunityAmount) })
                .ToDictionaryAsync(g => g.OwnerId, g => g.Amount, token);
            // Keep the metrics shape and visibility contract without counting weekly work or opportunities.
            return plans.ToDictionary(p => p.UserId, p => new MarketingBoardMetrics(
                new(0, 0, amounts.GetValueOrDefault(p.UserId), p.OpportunityAmount),
                new(0, 0), canUseChannels ? new(0, 0) : null, new(0, 0)));
        }

        var targets = plans.ToDictionary(p => p.UserId, p => p.Read());
        var opportunities = await query
            .GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount) })
            .ToDictionaryAsync(g => g.OwnerId, token);

        // Look up each project once, but count its follow-up separately for each plan.
        var projectIds = targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray();
        var projects = await FollowedProjects(projectIds, period.Start, period.End, token);
        var channels = new HashSet<Guid>();
        if (canUseChannels)
        {
            var channelIds = targets.Values.SelectMany(t => t.Channels).Select(c => c.Id).Distinct().ToArray();
            if (channelIds.Length > 0)
                channels = await db.ChannelFollowUps.Where(f => channelIds.Contains(f.ChannelId) &&
                    f.Date >= period.Start && f.Date <= period.End).Select(f => f.ChannelId).Distinct().ToHashSetAsync(token);
        }

        return plans.ToDictionary(plan => plan.UserId, plan =>
        {
            var actual = opportunities.GetValueOrDefault(plan.UserId);
            var target = targets[plan.UserId];
            return new MarketingBoardMetrics(
                new(actual?.Count ?? 0, plan.OpportunityCount, actual?.Amount ?? 0, plan.OpportunityAmount),
                new(target.Projects.Count(p => projects.Contains(p.Id)), target.Projects.Length),
                canUseChannels ? new(target.Channels.Count(c => channels.Contains(c.Id)), target.Channels.Length) : null,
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
        var items = dimension == "opportunities"
            ? await OpportunityDetails(range, period, token)
            : await WorkDetails(range, period, dimension, token);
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

    private async Task<MarketingBoardDetail[]> WorkDetails(BoardRange range, MarketingPeriod period, string dimension,
        CancellationToken token)
    {
        var targets = await range.FilledPlans(period).ToDictionaryAsync(p => p.UserId, p => p.Read(), token);
        if (targets.Count == 0) return [];
        var projects = dimension is "projects" or "execution"
            ? await SelectedProjects(targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray(), period, token)
            : null;
        var channels = range.CanUseChannels && dimension is ("channels" or "execution")
            ? await new MarketingPlanService(db).ChannelProgress(targets.Values.SelectMany(t => t.Channels)
                .Select(c => c.Id).Distinct().ToArray(), period.Start, period.End, token)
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
