using Microsoft.EntityFrameworkCore;
using Platform.Web.Models.Request.MarketingPlans;

namespace Platform.Web.Services;

internal sealed record MarketingBoardSelection(Guid? GroupId, Guid[] UserIds)
{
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
    private sealed record Access(IQueryable<Department> Groups, IQueryable<UserInfo> People, bool CanUseChannels);

    // Resolve authorization inside the same snapshot as membership and performance, not from a previous scope response.
    private async Task<Access?> CurrentAccess(CancellationToken token)
    {
        var people = db.Users.AsNoTracking().Where(u => u.EmailConfirmed && !u.IsDisabled);
        var groups = db.Departments.AsNoTracking();
        var role = await people.Where(u => u.Id == actorId).Select(u => (Role?)u.Role).SingleOrDefaultAsync(token);
        if (role == Role.Admin) return new(groups, people, true);
        if (role != Role.User) return null;

        var grants = await PermissionCatalog.GrantedCodes(db, actorId).Distinct().ToArrayAsync(token);
        if (!grants.Contains(PermissionCatalog.ProjectsAccess)) return null;
        groups = groups.Where(d => d.LeaderId == actorId);
        people = people.Where(u => u.Id == actorId || groups.Any(d => d.Id == u.PrimaryDepartmentId));
        return new(groups, people, grants.Contains(PermissionCatalog.ChannelsAccess));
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
        var groups = await access.Groups.OrderBy(d => d.SortOrder).ThenBy(d => d.Name).ThenBy(d => d.Id)
            .Select(d => new MarketingBoardGroup(d.Id, d.Name)).ToArrayAsync(token);
        return new(groups, await People(access.People, token));
    }

    public async Task<MarketingBoard?> Board(MarketingPeriod period, MarketingBoardSelection selection, CancellationToken token)
    {
        var access = await CurrentAccess(token);
        if (access == null) return null;
        MarketingBoardPerson[] people;
        if (selection.GroupId is Guid groupId)
        {
            // An authorized empty team is distinct from a group the viewer cannot access.
            if (!await access.Groups.AnyAsync(d => d.Id == groupId, token)) return null;
            people = await People(access.People.Where(u => u.PrimaryDepartmentId == groupId), token);
        }
        else
        {
            people = await People(access.People.Where(u => selection.UserIds.Contains(u.Id)), token);
            if (people.Length != selection.UserIds.Length) return null;
        }

        var userIds = people.Select(u => u.Id).ToArray();
        var plans = await db.MarketingPlans.AsNoTracking().Where(p => userIds.Contains(p.UserId) &&
            p.Kind == period.Kind && p.Start == period.Start).ToDictionaryAsync(p => p.UserId, token);
        var filled = plans.Values.Where(p => p.Version != 0).ToArray();
        var metrics = await Metrics(filled, period, access.CanUseChannels, token);
        var items = people.Select(person =>
        {
            var totals = metrics.GetValueOrDefault(person.Id);
            var status = totals != null ? "filled" : plans.ContainsKey(person.Id) ? "pending" : "missing";
            return new MarketingBoardItem(person.Id, person.Name, status, totals);
        }).ToArray();
        return new(period.Kind, period.Start, period.End, access.CanUseChannels, items);
    }

    private async Task<Dictionary<Guid, MarketingBoardMetrics>> Metrics(MarketingPlan[] plans, MarketingPeriod period,
        bool canUseChannels, CancellationToken token)
    {
        if (plans.Length == 0) return [];
        var targets = plans.ToDictionary(p => p.UserId, p => p.Read());
        var owners = targets.Keys.ToArray();
        var from = BusinessDate.StartUtc(period.Start);
        var until = BusinessDate.StartUtc(period.End.AddDays(1));
        var opportunities = await db.SalesProjects.Where(p => owners.Contains(p.OwnerId) && p.CreatedAt >= from && p.CreatedAt < until)
            .GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount) })
            .ToDictionaryAsync(g => g.OwnerId, token);

        // Only the follow-up is shared: two plans can hold different amounts for the same project.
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
            var completed = target.Projects.Where(p => projects.Contains(p.Id)).ToArray();
            return new MarketingBoardMetrics(
                new(actual?.Count ?? 0, plan.OpportunityCount, actual?.Amount ?? 0, plan.OpportunityAmount),
                new(completed.Length, target.Projects.Length, completed.Sum(p => p.Amount), target.Projects.Sum(p => p.Amount)),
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
            if (project.Read().FollowUps.Any(f => f.Date >= start && f.Date <= end)) followed.Add(project.Id);
        return followed;
    }
}
